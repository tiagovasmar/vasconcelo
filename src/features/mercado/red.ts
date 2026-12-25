import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { SaleError } from "@/features/sales/errors";
import { manualOnly, nextPage, readOffers, robotsRules, type Offer } from "./lectura";

/** Identificación honesta y genérica: no lleva datos de la tienda ni del dueño. */
export const AGENT = "ComparadorDePrecios/1.0";
const MAX_BYTES = 3_000_000, MAX_PAGES = 4, BUDGET = 20_000;
const fail = (message: string): never => { throw new SaleError(422, "invalid_input", message); };
export type Net = { fetch: typeof fetch; resolve: (host: string) => Promise<string[]>; wait: (ms: number) => Promise<void> };
const real: Net = { fetch: (...a) => fetch(...a), resolve: async (host) => (await lookup(host, { all: true })).map((r) => r.address), wait: (ms) => new Promise((r) => setTimeout(r, ms)) };

/** Direcciones de la propia red o reservadas: el servidor nunca las consulta, aunque un dominio público apunte ahí. */
export function privateAddress(ip: string): boolean {
  const v4 = ip.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (isIP(v4) === 4) {
    const [a, b] = v4.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
  }
  return !/^[23][0-9a-f]{3}:/.test(ip.toLowerCase());
}

/** Enlace que se puede leer: https, dominio público y sin restricciones conocidas. */
export function storeUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return fail("Pegá el enlace completo de la página, empezando con https://."); }
  const manual = manualOnly(url.hostname.toLowerCase());
  if (manual) return fail(`${manual.name} no permite que un sistema lea sus precios sin autorización. Miralo vos y cargá el precio en «Cargar un precio a mano».`);
  if (url.protocol !== "https:" || url.port || url.username || url.password || isIP(url.hostname.replace(/^\[|\]$/g, "")) || !url.hostname.includes(".") || /\.(local|internal|localhost|test)$/i.test(url.hostname)) return fail("El enlace tiene que ser de una tienda pública y empezar con https://.");
  url.hash = "";
  return url;
}

async function download(start: URL, net: Net, deadline: number, robots?: (url: string) => Promise<void>): Promise<{ status: number; text: string; url: string }> {
  let url = start;
  for (let hop = 0; hop < 4; hop++) {
    let addresses = await net.resolve(url.hostname).catch(() => [] as string[]);
    if (!addresses.length) { await net.wait(1_000); addresses = await net.resolve(url.hostname).catch(() => [] as string[]); }
    if (!addresses.length) return fail("No pudimos encontrar esa tienda ahora. Probá de nuevo en un rato o revisá el enlace.");
    if (addresses.some(privateAddress)) return fail("Ese enlace no es de una tienda pública.");
    await robots?.(url.href);
    const response = await net.fetch(url, { redirect: "manual", cache: "no-store", headers: { "User-Agent": AGENT, Accept: "text/html,text/plain;q=0.8" }, signal: AbortSignal.timeout(Math.max(1_000, Math.min(9_000, deadline - Date.now()))) });
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (next) { await response.body?.cancel(); url = storeUrl(new URL(next, url).href); continue; }
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); return fail("La página es demasiado grande. Probá con el enlace de una categoría."); }
      chunks.push(value);
    }
    return { status: response.status, text: Buffer.concat(chunks).toString("utf8"), url: url.href };
  }
  return fail("La página redirige demasiadas veces.");
}

/** Lee una página de productos y las siguientes que la tienda declare (hasta 4). */
export async function readStore(raw: string, net: Net = real): Promise<Offer[]> {
  const deadline = Date.now() + BUDGET, start = storeUrl(raw);
  try {
    const rules = new Map<string, ReturnType<typeof robotsRules>>();
    const allowed = async (url: URL) => {
      if (!rules.has(url.origin)) {
        const file = await download(new URL("/robots.txt", url), net, deadline);
        if (file.status >= 500 || file.status === 429) return fail("La tienda no responde bien ahora. Se vuelve a probar más tarde.");
        rules.set(url.origin, robotsRules(file.status === 200 ? file.text : "", AGENT));
      }
      return rules.get(url.origin)!;
    };
    const own = await allowed(start);
    const site = (host: string) => host.replace(/^www\./, "");
    const check = async (url: string) => {
      // «www.tienda» y «tienda» son el mismo sitio: se revisa también el robots.txt de la otra forma.
      if (site(new URL(url).host) === site(start.host)) await allowed(new URL(url));
      const rule = rules.get(new URL(url).origin);
      // Una redirección a otro sitio todavía no revisado se rechaza: el dueño pega el enlace definitivo.
      if (!rule) fail(`La página redirige a otro sitio (${new URL(url).hostname}). Pegá ese enlace.`);
      else if (!rule.allows(url)) fail("La tienda pide que no se lea esa página de forma automática. Cargá sus precios a mano.");
    };
    const offers = new Map<string, Offer>();
    let next: string | null = start.href;
    for (let page = 0; next && page < MAX_PAGES && deadline - Date.now() > 3_000; page++) {
      if (page) {
        const pause = Math.max(1, own.delay) * 1_000;
        if (deadline - Date.now() < pause + 3_000 || !own.allows(next)) break;
        await net.wait(pause);
      }
      const got = await download(new URL(next), net, deadline, check);
      if (got.status !== 200) {
        if (page) break;
        return fail(got.status === 403 || got.status === 429 || got.status === 503 ? "La tienda no permite la lectura automática. Cargá sus precios a mano." : got.status === 404 ? "Esa página ya no existe. Revisá el enlace." : `La tienda respondió con un error (${got.status}).`);
      }
      const read = readOffers(got.text, got.url), before = offers.size;
      for (const o of read) offers.set(`${o.url}|${o.name}`, o);
      if (offers.size === before) break;
      next = nextPage(got.text, got.url);
    }
    if (!offers.size) return fail("No encontramos precios en esa página. Probá con el enlace de la categoría o del producto, o cargalos a mano.");
    return [...offers.values()].slice(0, 400);
  } catch (e) {
    if (e instanceof SaleError) throw e;
    return fail("La tienda no respondió a tiempo. Probá de nuevo más tarde.");
  }
}
