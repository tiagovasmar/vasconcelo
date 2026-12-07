/**
 * Lectura de facturas de Samurai Sword Tokyo (PDF generado por su tienda, con texto seleccionable). No usa OCR ni IA: toma el texto con su posición en la
 * página, reconoce las columnas de la tabla (Product · Quantity · Unit price · Tax · Total) y los renglones del resumen (Shipping, impuestos, comisiones).
 * El resultado es un BORRADOR para el formulario de compra: nada se guarda hasta que el dueño lo revisa y toca «Guardar compra».
 */

export type PdfText = { page: number; x: number; y: number; str: string };

export type InvoiceLine = { name: string; jan: string | null; quantity: number; unitMinor: number; totalMinor: number };
export type InvoiceCharge = { key: "shipping" | "duties" | "mpf" | "payment_fee" | "points" | "other"; label: string; amountMinor: number };
export type SamuraiInvoice = {
  reference: string | null;
  issuedOn: string | null;
  currency: string;
  lines: InvoiceLine[];
  productsMinor: number | null;
  charges: InvoiceCharge[];
  totalMinor: number | null;
  /** Diferencias de control: renglones que no suman el subtotal o resumen que no suma el total. */
  warnings: string[];
};

const MONTHS: Record<string, string> = { january: "01", february: "02", march: "03", april: "04", may: "05", june: "06", july: "07", august: "08", september: "09", october: "10", november: "11", december: "12" };
const AMOUNT = /^(-?)\s*([\d.,]+)\s*([A-Z]{3})$/;

/** «5,362 JPY» → { minor: 536200, currency: "JPY" } (centavos de la moneda, igual que el resto del panel). */
export function parseInvoiceAmount(text: string): { minor: number; currency: string } | null {
  const m = AMOUNT.exec(text.trim());
  if (!m) return null;
  const raw = m[2];
  // Separador decimal: un punto o coma seguido de 1 o 2 dígitos al final. Las comas de miles se quitan.
  const decimal = /[.,]\d{1,2}$/.test(raw) && !/^\d{1,3}([.,]\d{3})+$/.test(raw);
  const normalized = decimal ? raw.slice(0, -3).replace(/[.,]/g, "") + "." + raw.slice(-2).replace(/[.,]/, "") : raw.replace(/[.,]/g, "");
  const n = Number(normalized);
  if (!Number.isFinite(n)) return null;
  const minor = Math.round(n * 100) * (m[1] ? -1 : 1);
  return Number.isSafeInteger(minor) ? { minor, currency: m[3] } : null;
}

const near = (a: number, b: number, d = 2.5) => Math.abs(a - b) <= d;

export function parseSamuraiInvoice(items: PdfText[]): SamuraiInvoice {
  const warnings: string[] = [];
  const text = items.map((i) => i.str.trim()).filter(Boolean);
  const reference = text.find((t) => /^#\d{3,}$/.test(t)) ?? null;
  const dateText = text.find((t) => /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}$/.test(t));
  let issuedOn: string | null = null;
  if (dateText) {
    const [, month, day, year] = /^(\w+) (\d{1,2}), (\d{4})$/.exec(dateText)!;
    issuedOn = `${year}-${MONTHS[month.toLowerCase()]}-${day.padStart(2, "0")}`;
  }

  const header = (label: string) => items.find((i) => i.str.trim() === label);
  const hProduct = header("Product"), hQty = header("Quantity"), hUnit = header("Unit price"), hTotal = header("Total");
  if (!hProduct || !hQty || !hUnit || !hTotal) {
    return { reference, issuedOn, currency: "JPY", lines: [], productsMinor: null, charges: [], totalMinor: null, warnings: ["No encontramos la tabla de productos de la factura (Product · Quantity · Unit price · Total)."] };
  }
  const qtyBand = [hQty.x - 10, hUnit.x - 4];
  const nameMaxX = hQty.x - 15;
  const summaryLabels = /^(Products|Shipping|Points|Amount Due|Subtotal|Discount|Coupon)$|duties and taxes|Processing Fee|processing fee/i;

  const lines: InvoiceLine[] = [];
  const currencies = new Set<string>();
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  for (const page of pages) {
    const onPage = items.filter((i) => i.page === page && i.str.trim());
    const top = page === hProduct.page ? hProduct.y - 2 : Infinity;
    const summaryTop = Math.max(-Infinity, ...onPage.filter((i) => summaryLabels.test(i.str.trim()) && i.x > nameMaxX).map((i) => i.y));
    const rows = onPage.filter((i) => i.y < top && i.y > summaryTop + 2 && i.x >= qtyBand[0] && i.x <= qtyBand[1] && /^\d{1,5}$/.test(i.str.trim()))
      .sort((a, b) => b.y - a.y);
    rows.forEach((row, index) => {
      const amounts = onPage.filter((i) => near(i.y, row.y) && i.x > row.x && parseInvoiceAmount(i.str)).sort((a, b) => a.x - b.x).map((i) => parseInvoiceAmount(i.str)!);
      if (amounts.length < 2) return;
      const unit = amounts[0];
      const total = amounts[amounts.length - 1];
      const bottom = index + 1 < rows.length ? rows[index + 1].y + 2 : summaryTop + 2;
      const nameParts = onPage.filter((i) => i.x <= nameMaxX && i.y <= row.y + 2 && i.y > bottom).sort((a, b) => b.y - a.y || a.x - b.x);
      const jan = nameParts.map((i) => /^JAN:\s*(\d{8,14})$/.exec(i.str.trim())?.[1]).find(Boolean) ?? null;
      const name = nameParts.map((i) => i.str.trim()).filter((t) => !/^JAN:/.test(t)).join(" ").replace(/\s+/g, " ").trim();
      const quantity = Number(row.str.trim());
      currencies.add(unit.currency);
      lines.push({ name, jan, quantity, unitMinor: unit.minor, totalMinor: total.minor });
      if (unit.minor * quantity !== total.minor) warnings.push(`«${name}»: ${quantity} × precio unitario no da el total del renglón.`);
    });
  }

  // Resumen: etiqueta a la izquierda de la columna Total y su importe en la misma línea.
  const charges: InvoiceCharge[] = [];
  let productsMinor: number | null = null;
  let totalMinor: number | null = null;
  const labelItems = items.filter((i) => i.x > nameMaxX && i.x < hTotal.x - 20 && /[A-Za-z]/.test(i.str) && !parseInvoiceAmount(i.str));
  for (const label of labelItems) {
    const t = label.str.trim();
    if (!summaryLabels.test(t) && !/fee|tax|shipping|handling|insurance/i.test(t)) continue;
    const amount = items.filter((i) => i.page === label.page && near(i.y, label.y) && i.x > label.x && parseInvoiceAmount(i.str)).map((i) => parseInvoiceAmount(i.str)!)[0];
    if (!amount) continue;
    currencies.add(amount.currency);
    if (/^Products$|^Subtotal$/i.test(t)) productsMinor = amount.minor;
    else if (/^Amount Due$/i.test(t)) totalMinor = amount.minor;
    else if (/^Shipping$/i.test(t)) charges.push({ key: "shipping", label: "Envío (Shipping)", amountMinor: amount.minor });
    else if (/duties and taxes/i.test(t)) charges.push({ key: "duties", label: "Impuestos de importación de EE.UU. (DDP)", amountMinor: amount.minor });
    else if (/Merchandise Processing Fee/i.test(t)) charges.push({ key: "mpf", label: "Merchandise Processing Fee (MPF)", amountMinor: amount.minor });
    else if (/Payment processing fee/i.test(t)) charges.push({ key: "payment_fee", label: `Comisión de pago${/\((\d+%)\)/.exec(t) ? ` (${/\((\d+%)\)/.exec(t)![1]})` : ""}`, amountMinor: amount.minor });
    else if (/^Points$|Discount|Coupon/i.test(t)) charges.push({ key: "points", label: t === "Points" ? "Puntos usados" : t, amountMinor: amount.minor });
    else charges.push({ key: "other", label: t, amountMinor: amount.minor });
  }
  const sumLines = lines.reduce((n, l) => n + l.totalMinor, 0);
  if (productsMinor !== null && sumLines !== productsMinor) warnings.push("Los renglones leídos no suman el subtotal de productos: revisá que no falte ninguno.");
  if (totalMinor !== null && productsMinor !== null) {
    const sum = productsMinor + charges.reduce((n, c) => n + (c.key === "points" ? -Math.abs(c.amountMinor) : c.amountMinor), 0);
    if (sum !== totalMinor) warnings.push("El subtotal más los cargos no da el total pagado de la factura.");
  }
  if (currencies.size > 1) warnings.push("La factura mezcla monedas: revisá los importes.");
  if (!lines.length) warnings.push("No encontramos productos en la factura.");
  return { reference, issuedOn, currency: [...currencies][0] ?? "JPY", lines, productsMinor, charges, totalMinor, warnings };
}

/* ---------------- Asociación con el catálogo ---------------- */

export type MatchableProduct = { id: string; title: string; sku: string; kind: string; language?: string; aliases?: readonly string[]; originalTitle?: string };
const STOP = new Set(["japanese", "japan", "booster", "box", "boxes", "sealed", "card", "cards", "pokemon", "game", "dragon", "ball", "disney", "lorcana", "one", "piece", "the", "of", "and", "a", "set", "tcg", "pack", "packs", "display", "version", "jp", "ja"]);
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tokens = (s: string) => fold(s).replace(/([a-z]+)-(\d+)/g, "$1$2").split(/[^a-z0-9]+/).filter(Boolean);
export const invoiceKey = (name: string) => tokens(name).join(" ").slice(0, 160);

/** Formato que indica el nombre de la factura: caja (booster box), sobre (booster pack) o sin dato. */
function kindOf(name: string) {
  const n = fold(name);
  if (/booster box|\bbox\b|display/.test(n)) return "box";
  if (/booster pack|\bpack\b/.test(n)) return "booster";
  return null;
}

/**
 * Propone el producto del catálogo para un renglón: primero lo que el dueño ya eligió antes para ese mismo nombre, después el código (FB-02, M6, OP-18) y las
 * palabras distintivas del nombre, entre los productos japoneses del formato que dice la factura. Solo propone si hay un ganador claro; si no, queda para elegir.
 */
export function matchInvoiceLine(line: Pick<InvoiceLine, "name">, products: readonly MatchableProduct[], remembered: Record<string, string> = {}) {
  const saved = remembered[invoiceKey(line.name)];
  if (saved && products.some((p) => p.id === saved)) return { productId: saved, confidence: "recordado" as const };
  const wanted = tokens(line.name).filter((t) => !STOP.has(t));
  const codes = wanted.filter((t) => /[a-z]/.test(t) && /\d/.test(t));
  const kind = kindOf(line.name);
  const japanese = /japanese|japan/i.test(line.name);
  const scored = products.filter((p) => (!kind || p.kind === kind) && (!japanese || !p.language || p.language === "ja")).map((p) => {
    const hay = new Set(tokens([p.title, p.sku, p.id, p.originalTitle ?? "", ...(p.aliases ?? [])].join(" ")));
    const score = wanted.reduce((n, t) => n + (hay.has(t) ? (codes.includes(t) ? 3 : 1) : 0), 0);
    return { id: p.id, score };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  if (!best || best.score < 2 || (second && second.score === best.score)) return { productId: null, confidence: "sin_coincidencia" as const, candidates: scored.slice(0, 3).map((r) => r.id) };
  return { productId: best.id, confidence: "propuesto" as const };
}
