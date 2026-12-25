/**
 * Lectura de una página de una tienda (25/12/2026). Solo páginas públicas que el dueño agrega, respetando el robots.txt de cada sitio, pocas veces por día y sin
 * esquivar verificaciones ni bloqueos: si una tienda no permite la lectura automática, sus precios se cargan a mano.
 * Funciones puras, sin red ni base.
 */
export type Offer = { name: string; url: string; amountMinor: number; currency: "ARS" | "USD"; available: boolean | null };

/** Sitios cuyos términos no permiten extraer datos sin autorización escrita (TCG Fans, punto 23) o que piden usar su propia integración. */
export const MANUAL_ONLY: Array<{ host: string; name: string }> = [
  { host: "tcg.fans", name: "TCG Fans" }, { host: "mercadolibre.com.ar", name: "Mercado Libre" }, { host: "mercadolibre.com", name: "Mercado Libre" },
  { host: "instagram.com", name: "Instagram" }, { host: "facebook.com", name: "Facebook" },
];
export const manualOnly = (host: string) => MANUAL_ONLY.find((m) => host === m.host || host.endsWith(`.${m.host}`)) ?? null;

const entities: Record<string, string> = { amp: "&", quot: "\"", apos: "'", lt: "<", gt: ">", nbsp: " " };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
  if (e[0] !== "#") return entities[e.toLowerCase()] ?? all;
  const code = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
});
const clean = (s: string) => decode(s).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

/** Precio de los datos estructurados: «45000.00», 45000 o «45.000,00» → centavos. */
export function structuredPrice(raw: unknown): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  const plain = /^\d+(\.\d+)?$/.test(text) && !/^\d{1,3}\.\d{3}$/.test(text) ? text : /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text) ? text.replace(/\./g, "").replace(",", ".") : /^\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : null;
  const minor = plain ? Math.round(Number(plain) * 100) : NaN;
  return Number.isSafeInteger(minor) && minor > 0 && minor < 1e13 ? minor : null;
}

type Node = Record<string, unknown>;
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
const isType = (n: Node, ...types: string[]) => list(n["@type"]).some((t) => types.includes(String(t)));

/** Productos con precio que la tienda publica en sus datos estructurados (JSON-LD), el mismo dato que usan los buscadores. */
export function readOffers(html: string, pageUrl: string): Offer[] {
  const out = new Map<string, Offer>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 8 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) { for (const v of value) visit(v, depth + 1); return; }
    const node = value as Node;
    if (isType(node, "Product", "ProductGroup") && typeof node.name === "string") {
      const offers = list(node.offers).flatMap((o) => o && typeof o === "object" ? isType(o as Node, "AggregateOffer") && list((o as Node).offers).length ? list((o as Node).offers) as Node[] : [o as Node] : []);
      const page = node.mainEntityOfPage;
      const read = offers.flatMap((o) => {
        const amountMinor = structuredPrice(o.price ?? o.lowPrice), currency = String(o.priceCurrency ?? "");
        if (!amountMinor || (currency !== "ARS" && currency !== "USD")) return [];
        const state = String(o.availability ?? "");
        return [{ amountMinor, currency: currency as Offer["currency"], url: o.url, available: /InStock|LimitedAvailability|OnlineOnly/i.test(state) ? true : /OutOfStock|SoldOut|Discontinued|PreOrder|BackOrder/i.test(state) ? false : null }];
      });
      // Con varias opciones, la más barata que se pueda comprar.
      const best = read.sort((a, b) => Number(b.available !== false) - Number(a.available !== false) || a.amountMinor - b.amountMinor)[0];
      if (best) {
        const link = [best.url, node.url, typeof page === "string" ? page : (page as Node | undefined)?.["@id"], pageUrl].find((u) => typeof u === "string" && u);
        let url: string | null = null;
        try { const parsed = new URL(String(link), pageUrl); parsed.hash = ""; url = parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null; } catch { /* enlace roto: se omite */ }
        const name = clean(node.name);
        if (url && name) out.set(`${url}|${name}`, { name, url, amountMinor: best.amountMinor, currency: best.currency, available: best.available });
      }
    }
    for (const [key, child] of Object.entries(node)) if (["@graph", "itemListElement", "item", "mainEntity", "hasVariant"].includes(key)) visit(child, depth + 1);
  };
  for (const [, json] of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { visit(JSON.parse(json.trim()), 0); } catch { /* un bloque mal formado no invalida la página */ }
  }
  return [...out.values()].slice(0, 400);
}

/** Página siguiente declarada por la tienda (`rel="next"`), solo dentro del mismo sitio. */
export function nextPage(html: string, pageUrl: string): string | null {
  const tag = html.match(/<(?:link|a)\b[^>]*\brel=["']?next["']?[^>]*>/i)?.[0];
  const href = tag?.match(/\bhref=["']([^"']+)["']/i)?.[1];
  if (!href) return null;
  try { const url = new URL(decode(href), pageUrl); return url.host === new URL(pageUrl).host && url.href !== pageUrl ? url.href : null; } catch { return null; }
}

/** robots.txt: gana la regla más larga; ante empate, permitir. Usa el grupo propio si existe y, si no, el general. */
export function robotsRules(text: string, agent: string) {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }>; delay: number }> = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const m = line.replace(/#.*$/, "").match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const field = m[1].toLowerCase(), value = m[2];
    if (field === "user-agent") { if (!open) groups.push({ agents: [], rules: [], delay: 0 }); groups.at(-1)!.agents.push(value.toLowerCase()); open = true; continue; }
    if (field !== "allow" && field !== "disallow" && field !== "crawl-delay") continue;
    open = false;
    const group = groups.at(-1);
    if (!group) continue;
    if (field === "crawl-delay") group.delay = Number(value) || 0;
    else if (value) group.rules.push({ allow: field === "allow", path: value });
  }
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const used = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  const rules = used.flatMap((g) => g.rules);
  return {
    delay: Math.max(0, ...used.map((g) => g.delay)),
    allows(url: string) {
      const u = new URL(url), path = u.pathname + u.search;
      const hits = rules.filter((r) => new RegExp(`^${r.path.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$")}`).test(path));
      const best = hits.sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow))[0];
      return !best || best.allow;
    },
  };
}
