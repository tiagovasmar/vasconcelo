import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "@/content/catalog";
import { marketingCampaigns, marketingExports } from "@/db/schema";
import { usdToArsMinor } from "@/features/fx/convert";
import { storyFileNames, fileSlug } from "@/features/marketing/archivos";
import { duplicateCampaign, getCampaign, getStoryInstagram, listCampaigns, recordExport, saveCampaign, setCampaignStatus, setStoryInstagram } from "@/features/marketing/campanas";
import { isDraftStory, finalExportBlock } from "@/features/marketing/exportacion";
import { dominantFromPixels, characterPalette, resolvePalette, BRAND_PALETTE } from "@/features/marketing/paleta";
import { coveredKeys, planCampaign, sortItems, storiesForTemplate } from "@/features/marketing/plan";
import { balancedChunks, catalogChunks } from "@/features/marketing/plantillas";
import { arsFromUsd, detectChanges, fromPriceText, minAvailablePrice, priceLines, snapshotOf, visualPriceEdits } from "@/features/marketing/precios";
import { publicStoryItem, STORY_ITEM_KEYS, storyItemFromProduct, storyItemFromSingle } from "@/features/marketing/privacidad";
import type { StoryDesign, StoryItem, StorySingle } from "@/features/marketing/tipos";
import { crc32, createZip } from "@/features/marketing/zip";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Generador de historias de Instagram: plan de campaña, precios, privacidad, archivos, ZIP, bloqueo por foto, campañas y permisos. */

const RATE = 16_700_000; // 1.670 pesos por dólar (escalado × 10.000), solo para las pruebas

function item(n: number, extra: Partial<StoryItem> = {}): StoryItem {
  const usd = extra.priceUsdMinor === undefined ? 1000 + n * 500 : extra.priceUsdMinor;
  return {
    key: `single:s${n}`, source: "single", id: `s${n}`, title: `Carta ${n}`, characterName: `Carta ${n}`, cardNumber: null, setName: "Set", setCode: null, rarity: "AR",
    language: "Japonés", franchise: "pokemon", gradeLabel: "PCG 10", grader: "PCG", grade: "10", kindLabel: "Carta gradeada", status: "disponible",
    priceUsdMinor: usd, priceArsMinor: arsFromUsd(usd, RATE), imageSrc: "/images/uploads/x.webp", imageIsSupplierReference: false, imageAuthorized: true, createdAt: n * 1000, href: null, ...extra,
  };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => item(i + 1));

describe("plan de campaña", () => {
  it("con 1 a 20 productos y «no repetir»: cada producto aparece una sola vez fuera de la presentación y el cierre, sin catálogos vacíos", () => {
    for (let n = 1; n <= 20; n++) {
      const items = many(n);
      const plan = planCampaign(items, { order: "personalizado", noRepeat: true });
      const covered = coveredKeys(plan);
      expect(new Set(covered).size, `n=${n}`).toBe(covered.length);
      expect([...covered].sort(), `n=${n}`).toEqual(items.map((i) => i.key).sort());
      for (const s of plan.filter((x) => x.template === "catalogo")) { expect(s.itemKeys.length).toBeGreaterThanOrEqual(1); expect(s.itemKeys.length).toBeLessThanOrEqual(4); }
      expect(plan.at(-1)!.template).toBe("cierre");
      if (n >= 3) expect(plan[0].template).toBe("nuevos");
      expect(plan.filter((s) => s.template === "nuevos").every((s) => s.itemKeys.length >= 3 && s.itemKeys.length <= 7)).toBe(true);
    }
  });
  it("sin «no repetir» todos aparecen al menos una vez; 12 cartas siguen el ejemplo del dueño", () => {
    for (let n = 1; n <= 20; n++) {
      const items = many(n);
      const covered = new Set(coveredKeys(planCampaign(items, { order: "personalizado", noRepeat: false })));
      expect(covered.size, `n=${n}`).toBe(n);
    }
    const plan = planCampaign(many(12), { order: "personalizado", noRepeat: false });
    expect(plan.map((s) => s.template)).toEqual(["nuevos", "premium", "catalogo", "personaje", "catalogo", "catalogo", "cierre"]);
    expect(plan.filter((s) => s.template === "catalogo").map((s) => s.itemKeys.length)).toEqual([4, 4, 4]);
  });
  it("catálogo 2×2: 12 cartas → 3 historias; lo que sobra va en la última (1, 2 o 3) sin huecos", () => {
    expect(storiesForTemplate("catalogo", many(12)).map((s) => s.itemKeys.length)).toEqual([4, 4, 4]);
    expect(storiesForTemplate("catalogo", many(13)).map((s) => s.itemKeys.length)).toEqual([4, 4, 4, 1]);
    expect(storiesForTemplate("catalogo", many(14)).map((s) => s.itemKeys.length)).toEqual([4, 4, 4, 2]);
    expect(storiesForTemplate("catalogo", many(7)).map((s) => s.itemKeys.length)).toEqual([4, 3]);
    expect(catalogChunks([1, 2, 3, 4, 5])).toEqual([[1, 2, 3, 4], [5]]);
    expect(balancedChunks([1, 2, 3, 4, 5, 6, 7, 8], 7, 3).map((g) => g.length)).toEqual([4, 4]);
  });
  it("«¿Cuánto vale?» suma sola la historia con la respuesta; lo vendido va con sello y fuera de los catálogos", () => {
    expect(storiesForTemplate("adivina", many(2)).map((s) => s.template)).toEqual(["adivina", "revela", "adivina", "revela"]);
    const items = [...many(5), item(6, { status: "vendido" })];
    const plan = planCampaign(items, { order: "personalizado", noRepeat: true });
    expect(plan.filter((s) => s.template === "catalogo").flatMap((s) => s.itemKeys)).not.toContain("single:s6");
    expect(plan.find((s) => s.template === "estado")).toMatchObject({ itemKeys: ["single:s6"], overrides: { stamp: "vendido" } });
  });
  it("todo «próximamente» → presentación en variante PRÓXIMAMENTE", () => {
    const plan = planCampaign(many(4).map((i) => ({ ...i, status: "proximamente" as const })), { order: "personalizado", noRepeat: true });
    expect(plan[0]).toMatchObject({ template: "nuevos", overrides: { variant: "proximamente" } });
  });
  it("orden por precio (sin precio al final), recientes y destacados manuales", () => {
    const items = [item(1, { priceUsdMinor: 5000 }), item(2, { priceUsdMinor: null }), item(3, { priceUsdMinor: 2000 })];
    expect(sortItems(items, "precio-asc").map((i) => i.id)).toEqual(["s3", "s1", "s2"]);
    expect(sortItems(items, "precio-desc").map((i) => i.id)).toEqual(["s1", "s3", "s2"]);
    expect(sortItems(items, "recientes").map((i) => i.id)).toEqual(["s3", "s2", "s1"]);
    expect(sortItems(items, "destacados", ["single:s2"]).map((i) => i.id)).toEqual(["s2", "s1", "s3"]);
    const plan = planCampaign(many(8), { order: "personalizado", noRepeat: true, featuredKeys: ["single:s1"] });
    expect(plan[1]).toMatchObject({ template: "premium", itemKeys: ["single:s1"] });
  });
});

describe("precios", () => {
  it("convierte con la cotización del panel y el mismo redondeo a $100 de la tienda", () => {
    expect(arsFromUsd(5000, RATE)).toBe(usdToArsMinor(5000, RATE));
    expect(arsFromUsd(5000, RATE)).toBe(8_350_000);
    expect(arsFromUsd(5000, null)).toBeNull();
    expect(priceLines(item(0, { priceUsdMinor: 5000, priceArsMinor: arsFromUsd(5000, RATE) }), "ambas")).toEqual({ main: "US$50", secondary: "$83.500 ARS", edited: false });
    expect(priceLines(item(0, { priceUsdMinor: 5000, priceArsMinor: 8_350_000 }), "ars").main).toBe("$83.500");
    expect(priceLines(item(0, { priceUsdMinor: 5000, priceArsMinor: null }), "ars").main).toBeNull(); // sin cotización: no se inventa
    expect(priceLines(item(0), "ninguno").main).toBeNull();
  });
  it("el mínimo anunciado sale SOLO de los seleccionados disponibles", () => {
    const items = [item(1, { priceUsdMinor: 2000 }), item(2, { priceUsdMinor: 400, status: "vendido" }), item(3, { priceUsdMinor: 900, status: "reservado" }), item(4, { priceUsdMinor: 6500 })];
    expect(minAvailablePrice(items, "usd")?.usdMinor).toBe(2000);
    expect(fromPriceText(items, "usd")).toBe("US$20");
    expect(fromPriceText([item(1, { status: "vendido" })], "usd")).toBeNull();
    expect(fromPriceText(items, "ninguno")).toBeNull();
  });
  it("detecta cambios de precio y de cotización respecto de lo guardado", () => {
    const items = [item(1), item(2)];
    const saved = { fx: { rate10k: RATE, asOf: 1, source: "x", mode: "auto" as const }, prices: snapshotOf(items) };
    expect(detectChanges(saved, { fx: saved.fx, items }).stale).toBe(false);
    const changed = detectChanges(saved, { fx: { ...saved.fx, rate10k: RATE + 10_000 }, items: [item(1, { priceUsdMinor: 9900 }), items[1]] });
    expect(changed.fxChanged).toBe(true);
    expect(changed.changes.map((c) => c.key)).toEqual(["single:s1"]);
  });
  it("un precio escrito a mano distinto del catálogo se marca como modificación visual", () => {
    const items = new Map([["single:s1", item(1, { priceUsdMinor: 5000 })]]);
    const stories: StoryDesign[] = [
      { uid: "a", template: "premium", itemKeys: ["single:s1"], overrides: { priceText: "US$45" } },
      { uid: "b", template: "premium", itemKeys: ["single:s1"], overrides: { priceText: "US$50" } },
      { uid: "c", template: "premium", itemKeys: ["single:s1"], overrides: {} },
    ];
    expect(visualPriceEdits(stories, items, "usd")).toEqual(["a"]);
  });
});

describe("privacidad: al navegador solo llegan datos públicos", () => {
  const PRIVATE = /cost|costo|margin|margen|supplier|proveedor|comision|commission|tax|impuesto|customer|cliente|sku|purchase|compra|taobao/i;
  it("un single con campos privados se reduce a las claves permitidas", () => {
    const single = {
      id: "u1", productId: "single-u1", slug: "single-u1", title: "Gengar ex", characterName: "Gengar", cardName: "Gengar ex", cardNumber: "131/103", setName: "30th Celebration", setCode: "M6a",
      rarity: "SAR", language: "zh", franchise: "pokemon", grader: "PCG", grade: "10", gradeLabel: "PCG 10", status: "publicado", priceUsdMinor: 5000,
      imageSrc: "/images/uploads/abc.webp", imageIsSupplierReference: false, imageAuthorized: true, createdAt: "2026-12-10T10:00:00Z",
      finalUnitCostMinor: 123_456, marginMinor: 999, supplier: "Proveedor X", taobaoFeeBps: 300, customerName: "Ana", purchaseId: "comp-1", internalNote: "nota",
    } as StorySingle & Record<string, unknown>;
    const out = storyItemFromSingle(single, RATE)!;
    expect(Object.keys(out).sort()).toEqual([...STORY_ITEM_KEYS].sort());
    const text = JSON.stringify(out);
    expect(text).not.toMatch(/123456|Proveedor X|Ana|comp-1|nota|300/);
    expect(typeof out.imageIsSupplierReference).toBe("boolean");
    expect(Object.keys(out).filter((k) => k !== "imageIsSupplierReference" && PRIVATE.test(k))).toEqual([]);
    expect(out).toMatchObject({ language: "Chino simplificado", priceArsMinor: 8_350_000, status: "disponible", href: "/singles/single-u1" });
  });
  it("las referencias de proveedor nunca cuentan como autorizadas; los excluidos no se usan; las URLs privadas se descartan", () => {
    const base = { id: "u2", productId: "p", slug: "s", title: "X", characterName: null, cardName: null, cardNumber: null, setName: null, setCode: null, rarity: null, language: null, franchise: null, grader: null, grade: null, gradeLabel: null, priceUsdMinor: null, createdAt: null } as const;
    expect(storyItemFromSingle({ ...base, status: "publicado", imageSrc: "/images/uploads/a.webp", imageIsSupplierReference: true, imageAuthorized: true }, RATE)!.imageAuthorized).toBe(false);
    expect(storyItemFromSingle({ ...base, status: "excluido", imageSrc: null, imageIsSupplierReference: false, imageAuthorized: false }, RATE)).toBeNull();
    expect(storyItemFromSingle({ ...base, status: "publicado", imageSrc: "/api/admin/compras/fotos/12", imageIsSupplierReference: false, imageAuthorized: true }, RATE)!.imageSrc).toBeNull();
    expect(storyItemFromSingle({ ...base, status: "publicado", imageSrc: "https://proveedor.example/x.jpg", imageIsSupplierReference: false, imageAuthorized: true }, RATE)!.imageSrc).toBeNull();
  });
  it("un producto del catálogo no expone SKU ni datos internos", () => {
    for (const p of catalog.products.slice(0, 20)) {
      // En la demo la ruta pública ya contiene el SKU. Cambiar solo el dato interno no debe cambiar la salida.
      const out = publicStoryItem(storyItemFromProduct({ ...p, sku: "SKU-INTERNO-PRIVADO" }));
      expect(out).toEqual(publicStoryItem(storyItemFromProduct(p)));
      expect(Object.keys(out).sort()).toEqual([...STORY_ITEM_KEYS].sort());
      expect(JSON.stringify(out)).not.toContain("SKU-INTERNO-PRIVADO");
    }
  });
});

describe("archivos, ZIP y exportación", () => {
  it("nombres claros, numerados y sin repetir", () => {
    const items = new Map<string, StoryItem>([
      ["single:g", item(1, { key: "single:g", characterName: "Gengar", gradeLabel: "PCG 10" })],
      ["single:m", item(2, { key: "single:m", characterName: "Mewtwo", gradeLabel: "PCG 10" })],
      ["single:r", item(3, { key: "single:r", characterName: "N's Reshiram", gradeLabel: "PCG 9" })],
    ]);
    const s = (template: StoryDesign["template"], keys: string[], overrides = {}): StoryDesign => ({ uid: Math.random().toString(36).slice(2), template, itemKeys: keys, overrides });
    expect(storyFileNames([s("nuevos", ["single:g", "single:m", "single:r"]), s("premium", ["single:g"]), s("catalogo", ["single:g", "single:m"]), s("personaje", ["single:r"]), s("encuesta", ["single:g", "single:m"]), s("cierre", [])], items))
      .toEqual(["01-Nuevos-Ingresos.png", "02-Gengar-PCG10.png", "03-Singles-Disponibles.png", "04-Ns-Reshiram-PCG9.png", "05-Encuesta-Gengar-PCG10-vs-Mewtwo-PCG10.png", "06-Cierre-Vasconcelo.png"]);
    expect(storyFileNames([s("premium", ["single:g"]), s("premium", ["single:g"])], items)).toEqual(["01-Gengar-PCG10.png", "02-Gengar-PCG10.png"]);
    expect(storyFileNames([s("estado", ["single:g"], { stamp: "vendido" })], items)).toEqual(["01-Gengar-PCG10-Vendido.png"]);
    expect(fileSlug("Ñandú ¿qué?")).toBe("Nandu-que");
  });
  it("el ZIP «store» es válido: firmas, CRC y nombres", () => {
    const a = new TextEncoder().encode("hola historias");
    const b = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const zip = createZip([{ name: "01-Nuevos-Ingresos.png", data: a, date: new Date(2026, 11, 16, 10, 0, 0) }, { name: "02-Gengar.png", data: b }]);
    const v = new DataView(zip.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    const end = zip.length - 22;
    expect(v.getUint32(end, true)).toBe(0x06054b50);
    expect(v.getUint16(end + 10, true)).toBe(2);
    const cdOffset = v.getUint32(end + 16, true);
    expect(v.getUint32(cdOffset, true)).toBe(0x02014b50);
    // Recorre las entradas locales y verifica CRC y contenido.
    let p = 0;
    const found: string[] = [];
    for (let k = 0; k < 2; k++) {
      expect(v.getUint32(p, true)).toBe(0x04034b50);
      const crc = v.getUint32(p + 14, true), size = v.getUint32(p + 18, true), nameLen = v.getUint16(p + 26, true);
      const name = new TextDecoder().decode(zip.subarray(p + 30, p + 30 + nameLen));
      const data = zip.subarray(p + 30 + nameLen, p + 30 + nameLen + size);
      expect(crc32(data)).toBe(crc);
      found.push(name);
      p += 30 + nameLen + size;
    }
    expect(found).toEqual(["01-Nuevos-Ingresos.png", "02-Gengar.png"]);
    expect(p).toBe(cdOffset);
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926); // vector estándar
  });
  it("con una foto no autorizada la exportación definitiva se bloquea (borrador con marca de agua)", () => {
    const ok = item(1);
    const ref = item(2, { imageAuthorized: false, imageIsSupplierReference: true });
    const items = new Map([[ok.key, ok], [ref.key, ref]]);
    const a: StoryDesign = { uid: "a", template: "premium", itemKeys: [ok.key], overrides: {} };
    const b: StoryDesign = { uid: "b", template: "catalogo", itemKeys: [ok.key, ref.key], overrides: {} };
    expect(isDraftStory(a, items)).toBe(false);
    expect(isDraftStory(b, items)).toBe(true);
    expect(finalExportBlock([a, b], items)).toMatch(/1 historia usa fotos sin permiso/);
    expect(finalExportBlock([a], items)).toBeNull();
    // Reemplazo manual: sin confirmar el permiso sigue siendo borrador; confirmado, deja exportar.
    expect(isDraftStory(a, items, { [ok.key]: { authorized: false } })).toBe(true);
    expect(isDraftStory(b, items, { [ref.key]: { authorized: true } })).toBe(false);
  });
  it("lee el tamaño de un PNG 1080×1920 (misma verificación que hace el exportador)", async () => {
    const png = await sharp({ create: { width: 1080, height: 1920, channels: 4, background: { r: 11, g: 64, b: 50, alpha: 1 } } }).png().toBuffer();
    const { pngSize } = await import("@/features/marketing/png");
    expect(await pngSize(new Blob([new Uint8Array(png)]))).toEqual({ width: 1080, height: 1920 });
  });
});

describe("paleta automática", () => {
  it("toma el color predominante de la foto (violeta para Gengar) y tiene respaldo por personaje", () => {
    const px: number[] = [];
    for (let i = 0; i < 400; i++) px.push(110, 40, 180, 255); // violeta
    for (let i = 0; i < 200; i++) px.push(230, 230, 230, 255); // etiqueta gris clara (se ignora)
    for (let i = 0; i < 100; i++) px.push(0, 0, 0, 0); // transparente (se ignora)
    const d = dominantFromPixels(px, 1)!;
    expect(d.hue).toBeGreaterThan(260);
    expect(d.hue).toBeLessThan(290);
    expect(characterPalette("Gengar ex")).not.toBeNull();
    expect(characterPalette("Carta desconocida")).toBeNull();
    expect(resolvePalette({ mode: "marca", dominant: d })).toEqual(BRAND_PALETTE);
    expect(resolvePalette({ mode: "manual", color: "#1f4fa0" }).b2).not.toEqual(BRAND_PALETTE.b2);
  });
});

/* --------------------------------------------------------------- base de datos y permisos --------------------------------------------------------------- */

let current: { id: string; name: string; email: string; emailVerified: boolean } | null = null;
vi.mock("@/server/session", () => ({ getUser: async () => current, userFromRequest: async () => current }));

let db: TestDb;
const saved = { ...process.env };
beforeEach(async () => {
  db = await openTestDb();
  Object.assign(process.env, { DATABASE_URL: db.testUrl, ADMIN_EMAIL: "dueno@example.com" });
  (globalThis as Record<string, unknown>).__tiendaDb = undefined;
  current = null;
});
afterEach(async () => {
  const g = globalThis as { __tiendaDb?: { $client: { end: (o?: object) => Promise<void> } } };
  await g.__tiendaDb?.$client.end({ timeout: 2 }).catch(() => undefined);
  g.__tiendaDb = undefined;
  process.env = { ...saved };
});

const input = () => {
  const items = many(5);
  return {
    name: "Nuevos ingresos diciembre", template: "campana", items: items.map((i) => ({ source: i.source, id: i.id })), stories: planCampaign(items, { order: "personalizado", noRepeat: true }),
    settings: { priceMode: "ambas", order: "personalizado", noRepeat: true, featuredKeys: [], instagram: "", web: "vasconcelo.shop" },
    fx: { rate10k: RATE, asOf: 1_700_000_000_000 }, prices: snapshotOf(items),
  };
};

describe("campañas guardadas", () => {
  it("guarda, lee, actualiza, duplica y archiva; nunca guarda imágenes", async () => {
    const actor = { email: "dueno@example.com" };
    const c = await saveCampaign(db, input(), actor);
    expect(c.id).toMatch(/^camp-[a-f0-9]{12}$/);
    const read = await getCampaign(db, c.id);
    expect(read).toMatchObject({ name: "Nuevos ingresos diciembre", status: "borrador", fx: { rate10k: RATE }, items: input().items });
    const [raw] = await db.select().from(marketingCampaigns);
    expect(JSON.stringify(raw)).not.toMatch(/data:image|base64|\.webp/); // ni fotos ni rutas de imágenes
    const updated = await saveCampaign(db, { ...input(), name: "Renombrada" }, actor, c.id);
    expect(updated.name).toBe("Renombrada");
    const copy = await duplicateCampaign(db, c.id, actor);
    expect(copy).toMatchObject({ name: "Renombrada (copia)", duplicatedFrom: c.id, stories: updated.stories });
    expect(copy.id).not.toBe(c.id);
    await setCampaignStatus(db, c.id, "archivada", actor);
    expect((await listCampaigns(db)).map((x) => [x.id, x.status])).toEqual(expect.arrayContaining([[c.id, "archivada"], [copy.id, "borrador"]]));
  });
  it("rechaza historias con productos que no están en la campaña y datos con forma inválida", async () => {
    const bad = input();
    bad.stories[0] = { ...bad.stories[0], itemKeys: ["single:otro"] };
    await expect(saveCampaign(db, bad, { email: "dueno@example.com" })).rejects.toThrow(/no está en la campaña/);
    await expect(saveCampaign(db, { ...input(), stories: [{ uid: "x", template: "inventada", itemKeys: [], overrides: {} }] }, { email: "dueno@example.com" })).rejects.toThrow();
    await expect(saveCampaign(db, { ...input(), costMinor: 5 }, { email: "dueno@example.com" })).rejects.toThrow();
  });
  it("historial de diseños y usuario de Instagram (sin inventarlo)", async () => {
    const c = await saveCampaign(db, input(), { email: "dueno@example.com" });
    await recordExport(db, { campaignId: c.id, kind: "zip", fileNames: ["01-Nuevos-Ingresos.png"], itemKeys: ["single:s1"], templates: ["nuevos"], final: false, visualPriceEdits: true }, { email: "dueno@example.com" });
    const [row] = await db.select().from(marketingExports);
    expect(row).toMatchObject({ campaignId: c.id, kind: "zip", final: 0, visualPriceEdits: 1 });
    await expect(recordExport(db, { campaignId: null, kind: "png", fileNames: ["../x.png"], itemKeys: [], templates: [], final: true, visualPriceEdits: false }, { email: "x" })).rejects.toThrow();
    expect(await getStoryInstagram(db, "")).toBe("");
    expect(await getStoryInstagram(db, "vasconcelo.tcg")).toBe("vasconcelo.tcg");
    await setStoryInstagram(db, "@otra.cuenta", { email: "dueno@example.com" });
    expect(await getStoryInstagram(db, "vasconcelo.tcg")).toBe("otra.cuenta");
    await expect(setStoryInstagram(db, "no válido!", { email: "dueno@example.com" })).rejects.toThrow();
  });
});

describe("permisos de las rutas de marketing", () => {
  const req = (url: string, init: RequestInit = {}, headers: Record<string, string> = {}) => new Request(`http://localhost:3000${url}`, { ...init, headers: { host: "localhost:3000", "content-type": "application/json", ...headers } });
  it("solo el dueño configurado: 401 sin sesión, 403 otra cuenta, 403 otro origen; el dueño guarda y lee", async () => {
    const { GET, POST } = await import("@/app/api/admin/marketing/campanas/route");
    const body = JSON.stringify(input());
    expect((await POST(req("/api/admin/marketing/campanas", { method: "POST", body }))).status).toBe(401);
    current = { id: "c", name: "Cliente", email: "cliente@example.com", emailVerified: true };
    expect((await POST(req("/api/admin/marketing/campanas", { method: "POST", body }))).status).toBe(403);
    expect((await GET(req("/api/admin/marketing/campanas"))).status).toBe(403);
    current = { id: "d", name: "Dueño", email: "dueno@example.com", emailVerified: true };
    expect((await POST(req("/api/admin/marketing/campanas", { method: "POST", body }, { origin: "https://otro.example" }))).status).toBe(403);
    const ok = await POST(req("/api/admin/marketing/campanas", { method: "POST", body }, { origin: "http://localhost:3000" }));
    expect(ok.status).toBe(201);
    const { campaign } = await ok.json();
    const list = await (await GET(req("/api/admin/marketing/campanas"))).json();
    expect(list.campaigns.map((c: { id: string }) => c.id)).toContain(campaign.id);
    const one = await import("@/app/api/admin/marketing/campanas/[id]/route");
    const dup = await one.POST(req(`/api/admin/marketing/campanas/${campaign.id}`, { method: "POST", body: JSON.stringify({ action: "duplicar" }) }), { params: Promise.resolve({ id: campaign.id }) });
    expect(dup.status).toBe(201);
    current = { id: "c", name: "Cliente", email: "cliente@example.com", emailVerified: true };
    expect((await one.GET(req(`/api/admin/marketing/campanas/${campaign.id}`), { params: Promise.resolve({ id: campaign.id }) })).status).toBe(403);
  });
  it("precios vigentes: solo datos públicos y solo para el dueño", async () => {
    const { GET } = await import("@/app/api/admin/marketing/precios/route");
    const p = catalog.products.find((x) => x.active)!;
    expect((await GET(req(`/api/admin/marketing/precios?items=producto:${p.id}`))).status).toBe(401);
    current = { id: "d", name: "Dueño", email: "dueno@example.com", emailVerified: true };
    const res = await GET(req(`/api/admin/marketing/precios?items=producto:${p.id}`));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.items).toHaveLength(1);
    expect(Object.keys(data.items[0]).sort()).toEqual([...STORY_ITEM_KEYS].sort());
    expect(data.items[0].imageSrc).toBe(p.images[0].src);
    expect(JSON.stringify({ ...data, items: [{ ...data.items[0], imageSrc: null }] })).not.toContain(p.sku);
  });
  it("exportaciones y ajustes también exigen al dueño", async () => {
    const exp = await import("@/app/api/admin/marketing/exportaciones/route");
    const aj = await import("@/app/api/admin/marketing/ajustes/route");
    const e = JSON.stringify({ campaignId: null, kind: "png", fileNames: ["01-Cierre-Vasconcelo.png"], itemKeys: [], templates: ["cierre"], final: true, visualPriceEdits: false });
    expect((await exp.POST(req("/api/admin/marketing/exportaciones", { method: "POST", body: e }))).status).toBe(401);
    expect((await aj.PATCH(req("/api/admin/marketing/ajustes", { method: "PATCH", body: JSON.stringify({ instagram: "x" }) }))).status).toBe(401);
    current = { id: "d", name: "Dueño", email: "dueno@example.com", emailVerified: true };
    expect((await exp.POST(req("/api/admin/marketing/exportaciones", { method: "POST", body: e }))).status).toBe(201);
    expect(await (await aj.PATCH(req("/api/admin/marketing/ajustes", { method: "PATCH", body: JSON.stringify({ instagram: "@vasconcelo.tcg" }) }))).json()).toMatchObject({ ok: true, instagram: "vasconcelo.tcg" });
  });
});
