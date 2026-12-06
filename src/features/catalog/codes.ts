import type { Expansion, Product } from "@/content/schema";
import { englishSetsFor } from "@/features/mayorista/colecciones-en-ingles";

/**
 * Códigos de colección de un producto (SV9, SV11W, OP-14, FB02, CSV9…), sin guiones ni espacios y en minúscula, sacados de lo que ya
 * está cargado: código de la expansión, código entre paréntesis del título y primer tramo del SKU. No inventa códigos.
 */
export function productCodes(p: Pick<Product, "sku" | "title">, expansions: Pick<Expansion, "code">[]): string[] {
  const out = new Set<string>();
  const add = (raw: string | null | undefined) => {
    const code = (raw ?? "").toLowerCase().replace(/[\s\-–_.]+/g, "");
    if (/^[a-z]{1,4}\d{1,3}[a-z]?$/.test(code)) out.add(code);
  };
  for (const e of expansions) add(e.code);
  for (const m of p.title.matchAll(/\(([A-Za-z]{1,4}[\s-]?\d{1,3}[A-Za-z]?)\)/g)) add(m[1]);
  for (const m of p.title.matchAll(/\b(?:OPC?|PRB|EB|ST|BT|FB|FS)[\s-]?\d{1,3}\b/gi)) add(m[0]);
  // SKU: «SV9-JP-BOX», «ONE-PIECE-OP-14-JP», «ZH-CSV9-SLIM-BOX»: se prueban el primer tramo y pares «letras-número».
  const parts = p.sku.toLowerCase().split(/[-_\s]+/);
  parts.forEach((part, i) => {
    add(part);
    if (/^[a-z]{1,4}$/.test(part) && /^\d{1,3}[a-z]?$/.test(parts[i + 1] ?? "")) add(part + parts[i + 1]);
  });
  return [...out];
}

/** Primer código de colección útil para buscar la referencia inglesa (expansión, si no título o SKU). */
export function mainCode(p: Pick<Product, "sku" | "title">, expansions: Pick<Expansion, "code">[]): string | null {
  return expansions.find((e) => e.code)?.code ?? productCodes(p, expansions)[0] ?? null;
}

/** Colección inglesa relacionada (referencia ya cargada para ediciones japonesas y chinas de Pokémon). */
export function englishReference(p: Product, expansions: Pick<Expansion, "code">[]): string | null {
  return englishSetsFor(p, mainCode(p, expansions));
}

/** Prefijos de código que se aceptan escritos con espacio («sv 9», «op 14»). Con guion se acepta cualquiera. */
const spacedPrefixes = "sv|csv|cs|s|sm|m|op|opc|prb|eb|st|bt|fb|fs|cbb";

/** Normaliza una búsqueda: minúsculas, sin acentos y con los códigos pegados («OP-14», «op 14» → «op14»). */
export function normalizeSearch(raw: string): string {
  return raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/\b([a-z]{1,4})[-–](\d{1,3}[a-z]?)\b/g, "$1$2")
    .replace(new RegExp(`\\b(${spacedPrefixes})\\s+(\\d{1,3}[a-z]?)\\b`, "g"), "$1$2");
}

export const isCodeTerm = (term: string) => /^[a-z]{1,4}\d{1,3}[a-z]?$/.test(term);
