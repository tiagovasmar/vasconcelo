/**
 * Lectura de filas de un resumen de tarjeta pegadas como tabla o subidas como CSV (formato argentino: 05/12/2026, 12.450,50).
 * Nunca completa un importe por aproximación: si un valor es dudoso o ilegible queda VACÍO y marcado para que lo escriba el dueño.
 * Nunca guarda números de tarjeta completos: cualquier secuencia de 12 o más dígitos en el texto se enmascara.
 */
export const CHARGE_KINDS = {
  consumo: "Consumo", cuota: "Cuota", devolucion: "Devolución", impuesto: "Impuesto", comision: "Comisión", saldo_anterior: "Saldo anterior", pago: "Pago de la tarjeta",
} as const;
export type ChargeKind = keyof typeof CHARGE_KINDS;

export type DraftRow = {
  occurredOn: string; postedOn: string; description: string; merchant: string; installmentNo: number | null; installmentTotal: number | null;
  /** Centavos firmados; null = falta o es dudoso (el dueño tiene que escribirlo). */
  amountMinor: number | null; amountText: string; currency: "ARS" | "USD"; kind: ChargeKind;
  /** Campos dudosos o ilegibles, para resaltarlos. */
  doubts: string[];
};

export const TEMPLATE_CSV = "﻿Fecha;Fecha de presentación;Concepto;Comercio;Cuota;Importe;Moneda;Tipo\r\n05/12/2026;06/12/2026;META ADS;Meta Platforms;;52.000,00;ARS;consumo\r\n07/12/2026;;MERCADOLIBRE*CAJAS;Mercado Libre;02/06;8.300,50;ARS;cuota\r\n10/12/2026;;DEVOLUCION COMPRA;;;-1.200,00;ARS;devolucion\r\n";

const mask = (s: string) => s.replace(/\d[\d\s-]{10,}\d/g, (m) => (m.replace(/\D/g, "").length >= 12 ? "••••" : m));

/** Fecha argentina dd/mm/aaaa (o dd/mm/aa, dd-mm-aaaa, aaaa-mm-dd) → AAAA-MM-DD; null si no es una fecha real. */
export function parseArDate(raw: string): string | null {
  const t = raw.trim();
  let d: number, m: number, y: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const ar = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (ar) [d, m, y] = [Number(ar[1]), Number(ar[2]), ar[3].length === 2 ? 2000 + Number(ar[3]) : Number(ar[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Importe argentino → centavos. «12.450,50» y «12450,50» son seguros; «12.450» es miles (12450). «12.45» (punto con 1 o 2 decimales) es AMBIGUO:
 * no se adivina, se devuelve dudoso. Acepta signo, $, U$S/USD y paréntesis contables.
 */
export function parseArAmount(raw: string): { minor: number | null; doubtful: boolean } {
  let t = raw.trim().replace(/\s/g, "").replace(/^(ARS|\$|U\$S|USD|US\$)/i, "").replace(/(ARS|USD)$/i, "");
  if (!t) return { minor: null, doubtful: true };
  let sign = 1;
  if (/^\(.*\)$/.test(t)) { sign = -1; t = t.slice(1, -1); }
  if (t.startsWith("-")) { sign = -1; t = t.slice(1); } else if (t.endsWith("-")) { sign = -1; t = t.slice(0, -1); }
  t = t.replace(/^\$/, "");
  if (!/^[\d.,]+$/.test(t)) return { minor: null, doubtful: true };
  let normalized: string;
  if (t.includes(",")) {
    if ((t.match(/,/g) ?? []).length > 1) return { minor: null, doubtful: true };
    const [int, dec] = t.split(",");
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(int) || !/^\d{1,2}$/.test(dec)) return { minor: null, doubtful: true };
    normalized = `${int.replace(/\./g, "")}.${dec.padEnd(2, "0")}`;
  } else if (t.includes(".")) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) normalized = t.replace(/\./g, "");
    else return { minor: null, doubtful: true };
  } else normalized = t;
  const value = Math.round(Number(normalized) * 100);
  if (!Number.isFinite(value) || value === 0) return { minor: null, doubtful: true };
  return { minor: sign * value, doubtful: false };
}

export function guessKind(description: string, amountMinor: number | null, installment: boolean): ChargeKind {
  const d = description.toUpperCase();
  if (/SALDO ANTERIOR/.test(d)) return "saldo_anterior";
  if (/SU PAGO|PAGO EN PESOS|PAGO EN DOLARES|PAGO RECIBIDO/.test(d)) return "pago";
  if (/DEVOLUCI|REINTEGRO|BONIFICACI|ANULACI|CONTRACARGO/.test(d) || (amountMinor !== null && amountMinor < 0)) return "devolucion";
  if (/\bIVA\b|IMP\.|IMPUESTO|PERCEPCI|SELLOS|DB\.?\s?RG|IIBB|RG \d/.test(d)) return "impuesto";
  if (/COMISI|CARGO POR|MANTENIMIENTO|RENOVACI/.test(d)) return "comision";
  return installment ? "cuota" : "consumo";
}

const splitLine = (line: string) => (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((c) => c.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
const HEADERS: Record<string, keyof typeof idx> = {
  fecha: "date", "fecha de compra": "date", "fecha de consumo": "date", "fecha de presentación": "posted", "fecha de presentacion": "posted", presentación: "posted",
  concepto: "desc", descripción: "desc", descripcion: "desc", detalle: "desc", comercio: "merchant", establecimiento: "merchant", cuota: "inst", cuotas: "inst",
  importe: "amount", monto: "amount", "importe $": "amount", pesos: "ars", "importe en pesos": "ars", dólares: "usd", dolares: "usd", "importe en dólares": "usd", moneda: "currency", tipo: "kind",
};
const idx = { date: -1, posted: -1, desc: -1, merchant: -1, inst: -1, amount: -1, ars: -1, usd: -1, currency: -1, kind: -1 };

/** Convierte texto pegado o un CSV en filas de borrador. La primera fila puede ser encabezado; sin encabezado se asume el orden de la plantilla. */
export function parseStatementText(text: string): DraftRow[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!lines.length) return [];
  const first = splitLine(lines[0]).map((c) => c.toLowerCase());
  const col = { ...idx };
  const hasHeader = !parseArDate(first[0]) && first.some((c) => HEADERS[c]);
  if (hasHeader) first.forEach((c, i) => { const k = HEADERS[c]; if (k && col[k] < 0) col[k] = i; });
  else if (first.length === 3 || (first.length === 4 && /^(ars|usd)$/.test(first[3]))) Object.assign(col, { date: 0, desc: 1, amount: 2, currency: 3 });
  else Object.assign(col, { date: 0, posted: 1, desc: 2, merchant: 3, inst: 4, amount: 5, currency: 6, kind: 7 });
  const rows: DraftRow[] = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const c = splitLine(line);
    const get = (i: number) => (i >= 0 ? c[i] ?? "" : "");
    const doubts: string[] = [];
    const occurredOn = parseArDate(get(col.date)) ?? "";
    if (!occurredOn) doubts.push("fecha");
    const postedRaw = get(col.posted);
    const postedOn = postedRaw ? parseArDate(postedRaw) ?? "" : "";
    if (postedRaw && !postedOn) doubts.push("presentación");
    let currency: "ARS" | "USD" = /USD|U\$S|DOLAR|DÓLAR/i.test(get(col.currency)) ? "USD" : "ARS";
    let amountText = get(col.amount);
    if (!amountText && get(col.usd)) { amountText = get(col.usd); currency = "USD"; } else if (!amountText) amountText = get(col.ars);
    if (/U\$S|USD/i.test(amountText)) currency = "USD";
    const amount = parseArAmount(amountText);
    if (amount.doubtful) doubts.push("importe");
    const inst = /^(\d{1,2})\s*[/de ]+\s*(\d{1,2})$/i.exec(get(col.inst).trim()) ?? /\bC(?:UOTA)?\.?\s*(\d{1,2})\s*\/\s*(\d{1,2})\b/i.exec(get(col.desc));
    const installmentNo = inst ? Number(inst[1]) : null, installmentTotal = inst ? Number(inst[2]) : null;
    if (get(col.inst).trim() && !inst) doubts.push("cuota");
    const rawDesc = get(col.desc);
    const description = mask(rawDesc).slice(0, 200);
    if (!description.trim()) doubts.push("concepto");
    if (description !== rawDesc.slice(0, 200)) doubts.push("número enmascarado");
    const kindRaw = get(col.kind).toLowerCase().replace(/\s/g, "_");
    const kind = (kindRaw in CHARGE_KINDS ? kindRaw : guessKind(description, amount.minor, Boolean(inst))) as ChargeKind;
    rows.push({ occurredOn, postedOn, description, merchant: mask(get(col.merchant)).slice(0, 120), installmentNo, installmentTotal, amountMinor: amount.minor, amountText, currency, kind, doubts });
  }
  return rows;
}

/** Clave para detectar la misma fila en dos capturas superpuestas o un archivo reimportado. */
export const rowFingerprint = (r: { occurredOn: string; amountMinor: number | null; currency: string; description: string; installmentNo?: number | null }) =>
  [r.occurredOn, r.amountMinor, r.currency, r.description.toUpperCase().replace(/[^A-Z0-9]/g, ""), r.installmentNo ?? ""].join("|");

/** La descripción puede variar entre capturas. Se compara el importe original con signo. */
export const chargeKey = (r: { occurredOn: string; amountMinor: number | null; currency: string }) =>
  [r.occurredOn, r.currency, r.amountMinor].join("|");
export const distinctCharge = "Verificado como cargo distinto.";
