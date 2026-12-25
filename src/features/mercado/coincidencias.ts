import { catalog } from "@/content/catalog";
import { collectionCode } from "@/content/real/codigos";

/**
 * Qué producto del catálogo podría ser el de otra tienda. Es una sugerencia: solo cuenta cuando el dueño la confirma. Ante dudas (otro idioma, otro formato,
 * más de un candidato) no sugiere nada.
 */
const normal = (s: string) => ` ${s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim()} `;
const LANGUAGES: Array<[string, RegExp]> = [
  ["ja", /\b(japones(a|as|es)?|japanese|japon|jp|jpn|jap)\b/], ["zh", /\b(chin[oa]s?|chinese|china|simplified|cn)\b/], ["en", /\b(ingles(a|as|es)?|english|ingl|eng|en ingles)\b/],
  ["es", /\b(espanol(a|as|es)?|castellano|spanish)\b/], ["ko", /\b(corean[oa]s?|korean|kr)\b/],
];
const languageOf = (text: string) => { const found = LANGUAGES.filter(([, re]) => re.test(text)).map(([l]) => l); return found.length === 1 ? found[0] : null; };
export function kindOf(text: string): string | null {
  if (/\b(case|carton|sleeves?|folios?|carpeta|binder|toploaders?|playmat|deck box|single|carta suelta|psa|cgc)\b/.test(text)) return "otro";
  if (/\b(elite trainer|etb|bundle|gift|kit|premium collection|coleccion premium|collection box|blister|tin|lata|mazo|deck)\b/.test(text)) return "especial";
  if (/\b(booster box|box|caja|display|slim|jumbo)\b/.test(text)) return "box";
  if (/\b(booster|sobres?|pack)\b/.test(text)) return "booster";
  return null;
}
const FORMAT = ["slim", "jumbo", "fat"];
const GENERIC = new Set(["box", "caja", "pokemon"]);

const expansions = new Map(catalog.expansions.map((e) => [e.id, e]));
const targets = catalog.products.filter((p) => !p.retired && p.kind !== "single" && p.kind !== "accessory").map((p) => {
  const own = p.expansionIds.flatMap((id) => expansions.get(id) ?? []);
  return { id: p.id, kind: p.kind === "box" || p.kind === "booster" ? p.kind : "especial", language: p.language, title: normal(p.title), code: normal(collectionCode(p, expansions) ?? "").trim(),
    names: [...new Set(own.flatMap((e) => [e.name, ...(e.aliases ?? [])]).flatMap((n) => { const name = normal(n).trim(); return [name, name.replace(/ ex$/, "")]; }).filter((n) => n.length >= 5 && !GENERIC.has(n)))] };
});

export function suggestMatch(name: string, pageUrl = ""): string | null {
  const text = normal(name), kind = kindOf(text);
  if (!kind || kind === "otro") return null;
  const language = languageOf(text) ?? languageOf(normal(decodeURI(pageUrl).split("/").slice(3).join(" ")));
  const scored = targets.flatMap((t) => {
    if (t.kind !== kind || (language && t.language !== language)) return [];
    if (FORMAT.some((f) => text.includes(` ${f} `) !== t.title.includes(` ${f} `))) return [];
    const byName = Math.max(0, ...t.names.filter((n) => text.includes(` ${n} `)).map((n) => n.length));
    const byCode = t.code && text.includes(` ${t.code} `) ? 20 : 0;
    return byName || byCode ? [{ id: t.id, score: byName + byCode }] : [];
  }).sort((a, b) => b.score - a.score);
  // Sin idioma a la vista, el mismo nombre en dos idiomas empata y no se sugiere.
  return scored.length && scored[0].score > (scored[1]?.score ?? 0) ? scored[0].id : null;
}
