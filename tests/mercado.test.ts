import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { kindOf, suggestMatch } from "@/features/mercado/coincidencias";
import { nextPage, readOffers, robotsRules, structuredPrice, type Offer } from "@/features/mercado/lectura";
import { privateAddress, readStore, storeUrl, type Net } from "@/features/mercado/red";
import { addManualPrice, addSource, compareMarket, FRESH_DAYS, IGNORED, loadMarket, refreshDue, refreshSource, removeManualPrice, removeSource, saveMatches } from "@/features/mercado/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Precios de otras tiendas. Tiendas, páginas y precios ficticios: ninguna prueba sale a internet. */
const ld = (...nodes: unknown[]) => nodes.map((n) => `<script type="application/ld+json">${JSON.stringify(n)}</script>`).join("");
const item = (name: string, price: string, availability = "InStock", currency = "ARS") => ({ "@type": "Product", name, mainEntityOfPage: { "@id": `https://tienda.example/p/${encodeURIComponent(name)}` }, offers: { "@type": "Offer", price, priceCurrency: currency, availability: `http://schema.org/${availability}` } });
const PAGE = "https://tienda.example/pokemon";
function net(pages: Record<string, string | { status: number; body?: string; location?: string }>, addresses: Record<string, string[]> = {}): Net & { visited: string[] } {
  const visited: string[] = [];
  return { visited, wait: async () => undefined, resolve: async (h) => addresses[h] ?? ["93.184.216.34"], fetch: (async (url: URL) => {
    visited.push(url.href);
    const p = pages[url.href] ?? { status: 404 };
    return typeof p === "string" ? new Response(p) : new Response(p.status >= 300 && p.status < 400 ? null : p.body ?? "", { status: p.status, headers: p.location ? { location: p.location } : {} });
  }) as unknown as typeof fetch };
}

describe("lectura de una página", () => {
  it("interpreta los precios publicados sin confundir miles con decimales", () => {
    expect([structuredPrice("45000.00"), structuredPrice(45000), structuredPrice("45.000"), structuredPrice("45.000,50"), structuredPrice("45000,5")]).toEqual([4_500_000, 4_500_000, 4_500_000, 4_500_050, 4_500_050]);
    expect([structuredPrice("0"), structuredPrice("consultar"), structuredPrice(null), structuredPrice("-5")]).toEqual([null, null, null, null]);
  });
  it("lee productos sueltos, en listas y con variantes; ignora bloques rotos y otras monedas", () => {
    const html = ld(item("Caja A &amp; B", "1000"), { "@graph": [{ "@type": "ItemList", itemListElement: [{ item: item("Caja C", "2000", "OutOfStock") }] }] },
      { "@type": "Product", name: "Con variantes", url: "/v", offers: { "@type": "AggregateOffer", offers: [{ price: "500", priceCurrency: "ARS", availability: "OutOfStock" }, { price: "900", priceCurrency: "ARS", availability: "InStock" }] } }, item("En euros", "10", "InStock", "EUR"))
      + '<script type="application/ld+json">{roto</script>';
    const offers = readOffers(html, PAGE);
    expect(offers.map((o) => [o.name, o.amountMinor, o.available])).toEqual([["Caja A & B", 100_000, true], ["Caja C", 200_000, false], ["Con variantes", 90_000, true]]);
    expect(offers[2].url).toBe("https://tienda.example/v");
  });
  it("respeta robots.txt: gana la regla más larga y el grupo propio", () => {
    const r = robotsRules("User-agent: *\nDisallow: /cuenta\nDisallow: /*?orden=\nAllow: /cuenta/publica\nCrawl-delay: 10\n\nUser-agent: OtroBot\nDisallow: /", "ComparadorDePrecios/1.0");
    expect([r.allows(PAGE), r.allows("https://t.example/cuenta/1"), r.allows("https://t.example/cuenta/publica"), r.allows("https://t.example/x?orden=1"), r.delay]).toEqual([true, false, true, false, 10]);
    expect(robotsRules("User-agent: *\nDisallow: /", "x").allows(PAGE)).toBe(false);
    expect(robotsRules("User-agent: *\nDisallow:", "x").allows(PAGE)).toBe(true);
  });
  it("solo sigue la página siguiente del mismo sitio", () => {
    expect(nextPage('<link rel="next" href="/pokemon/page/2/">', PAGE)).toBe("https://tienda.example/pokemon/page/2/");
    expect(nextPage('<link rel="next" href="https://otra.example/2">', PAGE)).toBeNull();
  });
});

describe("conexión segura y respetuosa", () => {
  it("rechaza direcciones internas, http y sitios que no permiten la lectura", async () => {
    expect(["127.0.0.1", "10.1.1.1", "169.254.169.254", "172.20.0.1", "192.168.0.1", "::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::a00:1"].every(privateAddress)).toBe(true);
    expect(["93.184.216.34", "2606:4700::1"].some(privateAddress)).toBe(false);
    for (const url of ["http://tienda.example/a", "https://localhost/a", "https://127.0.0.1/", "https://[::1]/", "https://tienda.example:8443/", "https://u:p@tienda.example/", "file:///etc/passwd"]) expect(() => storeUrl(url)).toThrow();
    for (const url of ["https://tcg.fans/x", "https://www.tcg.fans/x", "https://articulo.mercadolibre.com.ar/x"]) expect(() => storeUrl(url)).toThrow(/a mano/);
    const n = net({}, { "tienda.example": ["10.0.0.5"] });
    await expect(readStore(PAGE, n)).rejects.toThrow("tienda pública");
    expect(n.visited).toEqual([]);
  });
  it("no lee lo que robots.txt excluye, ni sigue una redirección a otro sitio, ni insiste ante un bloqueo", async () => {
    const closed = net({ "https://tienda.example/robots.txt": "User-agent: *\nDisallow: /", [PAGE]: ld(item("Caja", "1000")) });
    await expect(readStore(PAGE, closed)).rejects.toThrow("a mano");
    expect(closed.visited).toEqual(["https://tienda.example/robots.txt"]);
    await expect(readStore(PAGE, net({ [PAGE]: { status: 302, location: "https://otra.example/x" } }))).rejects.toThrow("otra.example");
    const blocked = net({ [PAGE]: { status: 403 } });
    await expect(readStore(PAGE, blocked)).rejects.toThrow("no permite la lectura");
    expect(blocked.visited).toHaveLength(2);
  });
  it("acepta el salto entre www y sin www, y respeta el robots.txt del destino", async () => {
    const jump = { status: 301, location: "https://www.tienda.example/pokemon" };
    expect(await readStore(PAGE, net({ [PAGE]: jump, "https://www.tienda.example/pokemon": ld(item("Caja", "1000")) }))).toHaveLength(1);
    await expect(readStore(PAGE, net({ [PAGE]: jump, "https://www.tienda.example/robots.txt": "User-agent: *\nDisallow: /", "https://www.tienda.example/pokemon": ld(item("Caja", "1000")) }))).rejects.toThrow("a mano");
  });
  it("junta las páginas siguientes", async () => {
    const n = net({ [PAGE]: '<link rel="next" href="/pokemon/2">' + ld(item("Uno", "1000")), "https://tienda.example/pokemon/2": ld(item("Dos", "2000")) });
    expect((await readStore(PAGE, n)).map((o) => o.name)).toEqual(["Uno", "Dos"]);
  });
});

describe("qué producto es", () => {
  it("sugiere por colección, idioma y formato; ante la duda no sugiere", () => {
    const kind = (id: string | null) => catalog.products.find((p) => p.id === id);
    const box = kind(suggestMatch("Pokémon TCG Japanese Storm Emeralda Booster Box"));
    expect(box).toMatchObject({ id: "storm-caja" });
    expect(suggestMatch("Storm Emeralda sobre japonés")).toBe("storm-sobre");
    expect(suggestMatch("Storm Emeralda Booster Box inglés")).toBeNull();
    expect(suggestMatch("Folio Storm Emeralda")).toBeNull();
    expect(suggestMatch("Remera negra")).toBeNull();
    expect([kindOf(" booster box "), kindOf(" sobre "), kindOf(" elite trainer box "), kindOf(" case booster box ")]).toEqual(["box", "booster", "especial", "otro"]);
  });
});

describe("guardado y comparación", () => {
  let db: TestDb;
  const email = "admin@example.test", T = 1_800_000_000_000, DAY = 86_400_000;
  const offer = (name: string, amountMinor: number, over: Partial<Offer> = {}): Offer => ({ name, url: `https://tienda.example/p/${name.length}`, amountMinor, currency: "ARS", available: true, ...over });
  const key = (n: number) => `mercado-prueba-${String(n).padStart(6, "0")}`;
  beforeEach(async () => { db = await openTestDb({ max: 3 }); });

  it("agrega, no repite, conserva la última lectura si falla y se puede quitar", async () => {
    const { id } = await addSource(db, { name: "Tienda", url: PAGE }, email, async () => [offer("Caja", 100)], T);
    await expect(addSource(db, { name: "Tienda", url: PAGE }, email, async () => [], T)).rejects.toThrow("ya está");
    await expect(refreshSource(db, id, email, async () => [], T + 1_000)).rejects.toThrow("10 minutos");
    expect(await refreshDue(db, 1, async () => { throw new Error("sin red"); }, T + DAY)).toMatchObject([{ ok: false }]);
    expect((await loadMarket(db)).sources[0]).toMatchObject({ readAt: T, triedAt: T + DAY, offers: [{ name: "Caja" }], error: "No se pudo leer la tienda." });
    expect(await refreshDue(db, 1, async () => [offer("Caja", 120)], T + DAY + 1)).toEqual([]);
    await removeSource(db, id);
    expect((await loadMarket(db)).sources).toEqual([]);
  });

  it("solo compara lo confirmado, con stock y reciente; una tienda cuenta una vez", async () => {
    const list = [offer("Storm Emeralda Caja japonesa", 10_000), offer("Storm Emeralda Caja japonesa oferta", 9_000), offer("Otra cosa", 5), offer("Agotada storm", 1_000, { available: false })];
    await addSource(db, { name: "Tienda", url: PAGE }, email, async () => list, T);
    let view = compareMarket(await loadMarket(db), 15_000_000, T);
    expect(view.rows).toEqual([]);
    expect(view.pending).toHaveLength(4);
    const k = (name: string) => view.pending.find((p) => p.name === name)!.key;
    await saveMatches(db, { matches: [{ offer: k(list[0].name), productId: "storm-caja" }, { offer: k(list[1].name), productId: "storm-caja" }, { offer: k(list[3].name), productId: "storm-caja" }, { offer: k("Otra cosa"), productId: IGNORED }] }, email, T);
    const body = { productId: "storm-caja", store: "TCG Fans", amountMinor: 1_000, currency: "USD", idempotencyKey: key(1) };
    const { id } = await addManualPrice(db, body, email, T);
    expect(await addManualPrice(db, body, email, T)).toMatchObject({ id, replayed: true });
    view = compareMarket(await loadMarket(db), 15_000_000, T);
    expect(view).toMatchObject({ pending: [], ignored: 1 });
    // USD 10 × $1.500 = $15.000 (centavos: 1.500.000).
    expect(view.rows[0]).toMatchObject({ productId: "storm-caja", stores: 2, min: 9_000, max: 1_500_000, median: 754_500 });
    expect(view.rows[0].prices).toHaveLength(4);
    expect(compareMarket(await loadMarket(db), 15_000_000, T + (FRESH_DAYS + 1) * DAY).rows[0]).toMatchObject({ stores: 0, median: null });
    // Sin cotización, un precio en dólares no se inventa en pesos.
    expect(compareMarket(await loadMarket(db), null, T).rows[0]).toMatchObject({ stores: 1, median: 9_000 });
    await removeManualPrice(db, id);
    expect((await loadMarket(db)).manual).toEqual([]);
  });

  it("valida producto, precio y enlace", async () => {
    const base = { productId: "storm-caja", store: "TCG Fans", amountMinor: 1_000, currency: "ARS", idempotencyKey: key(2) };
    await expect(addManualPrice(db, { ...base, productId: "no-existe" }, email)).rejects.toThrow("producto");
    await expect(addManualPrice(db, { ...base, amountMinor: 0 }, email)).rejects.toThrow("mayor que cero");
    await expect(addManualPrice(db, { ...base, url: "javascript:alert(1)" }, email)).rejects.toThrow("https");
  });
});
