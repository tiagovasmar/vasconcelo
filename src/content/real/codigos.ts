import type { Expansion, Product } from "../schema";

/**
 * Código de la colección al final de cada título (pedido del dueño, 25/12/2026): «Mega Dream ex · Caja de 10 sobres (M2a)».
 * Sale de la colección cargada, del que ya traía el título o de esta lista, contrastada en PikaQian (lista de sets chinos) y en fichas de tiendas.
 * Lo que no tiene un código confirmado (accesorios, Lorcana, cajas de regalo y figuras sin colección) queda sin código: no se inventa ninguno.
 */
const BY_PRODUCT: Record<string, string> = {
  "zh-jiucai-peng-jumbo-caja": "CS4aC", "zh-jiucai-yuan-jumbo-caja": "CS4bC",
  "zh-baoshibao-vol4-caja": "CBB4C", "zh-baoshibao-vol5-caja": "CBB5C", "zh-baoshibao-vol6-caja": "CBB6C", "zh-baoshibao-vol7-caja": "CBB7C",
  "zh-151-lv-slim-caja": "151C", "zh-151-ju-slim-caja": "151C", "zh-151-jing-slim-caja": "151C", "zh-151-wang-slim-caja": "151C",
  "zh-kit-mengleigu-ex": "CSVM2aC", "zh-kit-saifuhao-ex": "CSVM2cC", "zh-kit-haipi-zuhe": "CSVH5C",
  "zh-30th-espeon-kit": "30thDC", "zh-30th-umbreon-kit": "30thDC", "zh-30th-charizard-figure-gift": "30thC",
  "zh-pikachu-legendary-celebration-poke-ball": "CSDC", "zh-pikachu-legendary-celebration-super-ball": "CSDC",
  "zh-final-flame-dance-box": "CS4.5C", "zh-scorching-skies-box": "CS3.5C",
  "zh-primordial-arts-mao-fat": "CS3aC", "zh-primordial-arts-ji-fat": "CS3bC", "zh-gallant-galaxy-yong-slim": "CS5bC",
};
const BY_EXPANSION: Record<string, string> = { "zh-gongzhu-rongguang": "CSV10C", "zh-30-zhounian": "30thC" };
/** Las cartas promocionales del 30.º aniversario no llevan el código de la colección. */
const WITHOUT = new Set(["zh-30-zhounian-ilustraciones-vol2", "zh-30-zhounian-ilustraciones-vol3", "zh-30-zhounian-carta-p-bulbasaur"]);

const IN_TITLE = /\s*\(((?=[^)]*\d)[A-Za-z0-9.-]{2,8})\)/;
/** Forma impresa: «csv6C» → «CSV6C»; «SV7A» → «SV7a» (las subcolecciones japonesas a y b van en minúscula). */
const printed = (code: string) => code.replace(/^cs(v?)(?=\d)/, (_, v) => `CS${v.toUpperCase()}`);
const japaneseSuffix = (code: string) => code.replace(/^((?:SV|SM|S|M)\d+)([AB])$/, (_, base, suffix) => base + suffix.toLowerCase());

export function collectionCode(p: Pick<Product, "id" | "title" | "kind" | "expansionIds">, expansions: Map<string, Pick<Expansion, "code">>): string | null {
  if (p.kind === "accessory" || WITHOUT.has(p.id)) return null;
  if (BY_PRODUCT[p.id]) return BY_PRODUCT[p.id];
  const own = p.expansionIds.length === 1 ? BY_EXPANSION[p.expansionIds[0]] ?? expansions.get(p.expansionIds[0])?.code : null;
  if (own) return printed(own);
  const inTitle = p.title.match(IN_TITLE)?.[1];
  return inTitle ? japaneseSuffix(inTitle) : null;
}

/** Pone el código al final, una sola vez, aunque el título ya lo trajera en el medio. */
export function withCode(title: string, code: string | null | undefined): string {
  if (!code) return title;
  const same = (raw: string) => raw.toLowerCase() === code.toLowerCase();
  return `${title.replace(new RegExp(IN_TITLE, "g"), (all, raw) => same(raw) ? "" : all).replace(/\s{2,}/g, " ").trim()} (${code})`;
}
/** Un título editado en el panel conserva el código del catálogo, aunque no se lo haya escrito. */
export const keepCode = (edited: string, catalogTitle: string) => withCode(edited, catalogTitle.match(/\(([^()]+)\)$/)?.[1].match(/^(?=.*\d)[A-Za-z0-9.-]{2,8}$/)?.[0]);
/** Título sin el código final, para donde la colección ya se muestra aparte. */
export const withoutCode = (title: string) => title.replace(/\s*\((?=[^)]*\d)[A-Za-z0-9.-]{2,8}\)$/, "");
