/**
 * Lista pegada de un proveedor («2x m6a 560», «op14 x3 – 95 c/u», «1 caja sv8a $72»): un renglón por producto con cantidad, código y precio.
 * Se asocia cada código con el producto del catálogo cuyo SKU lo lleva (M6A-JP-BOX, ONE-PIECE-OP-14-JP, DRAGON-BALL-FB02-JP, ZH-CSV9-SLIM-BOX).
 * Es un BORRADOR para el formulario de compra: no guarda nada. Lo dudoso queda para que el dueño elija, y lo que elige se recuerda por código.
 */
import { invoiceKey, matchInvoiceLine, type MatchableProduct } from "./factura-samurai";

export type ListLine = {
  raw: string;
  quantity: number;
  /** Código tal como vino («m6a», «OP-14») y normalizado («m6a», «op14»); null si el renglón no trae código. */
  code: string | null;
  canon: string | null;
  /** Precio leído en centavos de la moneda de la compra, y si el renglón dice que es por unidad o total. */
  priceMinor: number | null;
  priceHint: "unit" | "total" | null;
  kindHint: "box" | "booster" | null;
  languageHint: "ja" | "zh" | null;
  /** Clave para recordar la elección del dueño. */
  key: string;
};

/** «OP-14» → «op14», «fb02» → «fb2», «M6a» → «m6a», «sv 8a» → «sv8a». Letras + número sin ceros a la izquierda + sufijo. */
export function canonCode(text: string): string | null {
  const m = /^([a-z]{1,5})[\s.-]?0*(\d{1,3})(?:\.(\d))?([a-z]{0,2})$/i.exec(text.trim());
  if (!m) return null;
  return `${m[1]}${m[2]}${m[3] ?? ""}${m[4]}`.toLowerCase();
}

const NOT_CODES = new Set(["usd", "us", "rmb", "cny", "jpy", "ars", "u", "x", "caja", "cajas", "box", "boxes", "bx", "sobre", "sobres", "pack", "packs", "jp", "cn", "zh"]);
const SKU_NOISE = new Set(["one", "piece", "dragon", "ball", "jp", "cn", "zh", "box", "booster", "slim", "jumbo", "kit", "acc", "display", "exhibicion"]);

/** Códigos de un producto, sacados del SKU y de los paréntesis del título: M6A-JP-BOX → m6a; ONE-PIECE-OP-14-JP → op14; ZH-CSV10.5C-SLIM-BOX → csv105c. */
export function productCodes(p: Pick<MatchableProduct, "sku" | "title">): string[] {
  const out = new Set<string>();
  const parts = p.sku.toLowerCase().split("-").filter((s) => !SKU_NOISE.has(s));
  for (let i = 0; i < parts.length; i++) {
    const one = canonCode(parts[i]);
    if (one) out.add(one);
    // «OP-14», «EB-03», «OPC-13», «PRBC-02»: letras y número en partes separadas.
    if (/^[a-z]{1,5}$/.test(parts[i]) && /^\d{1,3}$/.test(parts[i + 1] ?? "")) {
      const two = canonCode(parts[i] + parts[i + 1]);
      if (two) out.add(two);
    }
  }
  for (const m of p.title.matchAll(/\(([A-Za-z]{1,5}-?\d{1,3}[a-z]?)\)/g)) {
    const c = canonCode(m[1]);
    if (c) out.add(c);
  }
  return [...out];
}

/** «560», «$560», «1.200», «1,200», «95,50», «72.5» → centavos. Los separadores de miles se quitan. */
function priceMinor(text: string): number | null {
  const raw = text.replace(/[^\d.,]/g, "");
  if (!/\d/.test(raw)) return null;
  const decimal = /[.,]\d{1,2}$/.test(raw) && !/^\d{1,3}([.,]\d{3})+$/.test(raw);
  const normalized = decimal ? raw.slice(0, raw.search(/[.,]\d{1,2}$/)).replace(/[.,]/g, "") + "." + raw.slice(raw.search(/[.,]\d{1,2}$/) + 1) : raw.replace(/[.,]/g, "");
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return null;
  const minor = Math.round(n * 100);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Interpreta cada renglón. Separa por renglones o por «;». Ignora renglones sin cantidad, código ni precio (títulos, saludos, totales). */
export function parseSupplierList(text: string): ListLine[] {
  const lines: ListLine[] = [];
  for (const rawLine of text.split(/\r?\n|;/)) {
    const raw = rawLine.replace(/^[\s•*·\-–—>]+/, "").trim();
    if (!raw || raw.length > 200) continue;
    if (/^(total|subtotal|envío|envio|shipping)\b/i.test(raw)) continue;
    let rest = ` ${raw.toLowerCase()} `;
    const priceHint: ListLine["priceHint"] = /\b(c\/u|cu|c\/una|cada una?|each|ea|por unidad|unit)\b/.test(rest) ? "unit" : /\b(total|tot)\b/.test(rest) ? "total" : null;
    rest = rest.replace(/\b(c\/u|c\/una|cada una?|each|ea|por unidad|unit|total|tot)\b/g, " ").replace(/(?<=\s)cu(?=\s)/g, " ");
    const kindHint: ListLine["kindHint"] = /\b(sobres?|packs?|boosters?(?! box)|blister)\b/.test(rest) && !/\b(caja|box|display)\b/.test(rest) ? "booster" : /\b(caja|cajas|box|boxes|bx|display)\b/.test(rest) ? "box" : null;
    const languageHint: ListLine["languageHint"] = /\b(cn|chin[oa]|china|zh|chinese|simplificado)\b/.test(rest) ? "zh" : /\b(jp|jap|japon[eé]s|japanese|japan)\b/.test(rest) ? "ja" : null;
    // Código: letras seguidas de números (m6a, op-14, fb02, sv8a, csv9). No lo confunde con monedas.
    let code: string | null = null;
    let canon: string | null = null;
    for (const m of rest.matchAll(/(?<![\w])([a-z]{1,5}[\s.-]?\d{1,3}(?:\.\d)?[a-z]{0,2})(?![\w])/g)) {
      const letters = /^[a-z]+/.exec(m[1])![0];
      if (NOT_CODES.has(letters)) continue;
      const c = canonCode(m[1]);
      if (!c) continue;
      code = m[1].trim();
      canon = c;
      rest = rest.slice(0, m.index) + " " + rest.slice(m.index! + m[0].length);
      break;
    }
    // Cantidad: «2x», «2 x», «x2», «×2», «2 u», «2 cajas», «2 unidades».
    let quantity: number | null = null;
    const q = /(?<![\w.,-])(\d{1,4})\s*[x×](?=\s|\d|[a-z])/.exec(rest) ?? /(?<![\w])[x×]\s*(\d{1,4})(?![\d.,])/.exec(rest) ?? /(?<![\w.,])(\d{1,4})\s*(?:u|un|uds?|unid(?:ades)?|cajas?|boxes|bx|sobres?|packs?)\b/.exec(rest);
    if (q) { quantity = Number(q[1]); rest = rest.slice(0, q.index) + " " + rest.slice(q.index + q[0].length); }
    // Números que quedan: sin cantidad explícita y con dos números, el primero es la cantidad; el último es el precio.
    const numbers = [...rest.matchAll(/(?<![\w])[$¥]?\s*(\d[\d.,]*)(?![\w])/g)].map((m) => m[1].replace(/[.,]$/, ""));
    if (quantity === null && numbers.length >= 2 && /^\d{1,4}$/.test(numbers[0])) quantity = Number(numbers.shift());
    const price = numbers.length ? priceMinor(numbers[numbers.length - 1]) : null;
    const words = rest.replace(/[$¥\d.,:=()\-–—]+/g, " ").replace(/\b(usd|us|u\$s|rmb|cny|jpy|yen|yenes|ars|pesos?|dolares|dólares|precio|a|de|en|caja|cajas|box|boxes|sobres?|packs?|jp|jap|cn|zh)\b/g, " ").replace(/\s+/g, " ").trim();
    if (!canon && !words) continue;
    if (quantity === null && price === null && !canon) continue;
    lines.push({
      raw, quantity: quantity && quantity > 0 ? quantity : 1, code, canon, priceMinor: price, priceHint, kindHint, languageHint,
      key: `lista:${canon ?? invoiceKey(words)}${kindHint === "booster" ? ":sobre" : ""}${languageHint ? `:${languageHint}` : ""}`.slice(0, 160),
    });
  }
  return lines;
}

export type ListProduct = MatchableProduct & { active?: boolean };

/**
 * Producto del catálogo para un renglón: primero lo que el dueño ya eligió para ese código; después el producto cuyo SKU lleva el código,
 * del formato (caja por defecto, sobre si el renglón lo dice) y del idioma que indique el renglón. Si queda más de uno, no adivina.
 */
export function matchListLine(line: ListLine, products: readonly ListProduct[], remembered: Record<string, string> = {}) {
  const saved = remembered[line.key];
  if (saved && products.some((p) => p.id === saved)) return { productId: saved, confidence: "recordado" as const, candidates: [] as string[] };
  const active = products.filter((p) => p.active !== false);
  if (line.canon) {
    let found = active.filter((p) => productCodes(p).includes(line.canon!));
    if (line.languageHint) found = found.filter((p) => p.language === line.languageHint);
    const kind = line.kindHint ?? "box";
    const ofKind = found.filter((p) => p.kind === kind);
    if (ofKind.length) found = ofKind;
    else if (line.kindHint) found = [];
    if (found.length === 1) return { productId: found[0].id, confidence: "codigo" as const, candidates: [] as string[] };
    if (found.length > 1) return { productId: null, confidence: "varios" as const, candidates: found.slice(0, 5).map((p) => p.id) };
    return { productId: null, confidence: "sin_coincidencia" as const, candidates: [] as string[] };
  }
  // Sin código: por palabras del nombre, como en la factura.
  const byName = matchInvoiceLine({ name: line.raw }, active);
  return byName.productId ? { productId: byName.productId, confidence: "nombre" as const, candidates: [] as string[] }
    : { productId: null, confidence: "sin_coincidencia" as const, candidates: byName.candidates ?? [] };
}
