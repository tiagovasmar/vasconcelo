import * as XLSX from "xlsx";
import { parseArAmount, parseArDate, parseStatementText, type DraftRow } from "./card-parse";

/**
 * Resumen de tarjeta en Excel (.xls o .xlsx) → filas de borrador. Se lee en el navegador: el archivo no se envía a ningún lado.
 * Acepta los títulos y totales que agregan los bancos alrededor de la tabla y los «.xls» que en realidad son una página web o texto.
 * Misma regla que el CSV: nunca se aproxima un importe; lo dudoso queda vacío para que lo escriba el dueño.
 */
export class ExcelError extends Error { readonly excel = true; }
export const EXCEL_MAX = 5 * 1024 * 1024;

type Col = "date" | "posted" | "desc" | "merchant" | "inst" | "amount" | "ars" | "usd" | "currency" | "kind";
type Cols = Partial<Record<Col, number>>;
type Cell = { text: string; num: number | null };

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.:*]/g, "").replace(/\s+/g, " ").trim();
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function headerOf(raw: string): Col | null {
  const h = plain(raw);
  if (!h || h.length > 45) return null;
  if (/^(fecha|dia)\b/.test(h)) return /venc|cierre/.test(h) ? null : /present|proces/.test(h) ? "posted" : "date";
  if (/^presentacion$/.test(h)) return "posted";
  if (/origen|original|cambio|cotiz/.test(h)) return null;
  if (/^moneda/.test(h)) return "currency";
  if (/^tipo( de (movimiento|cargo|consumo|operacion|transaccion))?$/.test(h)) return "kind";
  if (/^(importe|monto|valor|total|pesos|dolares|ars|usd|\$|u\$s|us\$)/.test(h)) return /u\$s|us\$|usd|dolar/.test(h) ? "usd" : /\$|peso|ars/.test(h) ? "ars" : "amount";
  if (/cuota/.test(h)) return "inst";
  if (/^(concepto|descripcion|detalle|movimiento|transaccion|consumo)/.test(h)) return "desc";
  if (/^(nombre del )?(comercio|establecimiento)/.test(h)) return "merchant";
  return null;
}

function headerRow(row: Cell[]): Cols | null {
  const cols: Cols = {};
  row.forEach((c, i) => { const k = headerOf(c.text); if (k && cols[k] === undefined) cols[k] = i; });
  const amount = cols.amount ?? cols.ars ?? cols.usd;
  return cols.date !== undefined && amount !== undefined && (cols.desc !== undefined || cols.merchant !== undefined) ? cols : null;
}

/** Fecha escrita como texto: admite hora al final y el mes en letras («05-dic-26»). */
function dateText(raw: string): string {
  const t = raw.trim().replace(/[ T]\d{1,2}:\d{2}.*$/, "");
  const m = /^(\d{1,2})[\s/.-]+([a-z]{3,10})[\s/.-]+(\d{2}|\d{4})$/.exec(plain(t.replace(/\./g, " ")));
  const month = m ? MONTHS.indexOf(m[2].replace(/^set/, "sep").slice(0, 3)) : -1;
  return m && month >= 0 ? `${m[1]}/${month + 1}/${m[3]}` : t;
}

/** Un número de Excel no tiene la ambigüedad del punto: pasa a formato argentino sin redondear (con más de 2 decimales queda dudoso). */
function amountText(c: Cell | undefined): string {
  if (!c) return "";
  if (c.num === null) return c.text;
  const cents = Math.round(c.num * 100) / 100;
  return (Math.abs(cents - c.num) < 1e-6 ? cents.toFixed(2) : String(c.num)).replace(".", ",");
}
const isZero = (t: string) => /^[^\d]*0+([.,]0+)?[^\d]*$/.test(t);

function open(data: Uint8Array): XLSX.WorkBook {
  const zip = data[0] === 0x50 && data[1] === 0x4b;
  const cfb = data[0] === 0xd0 && data[1] === 0xcf;
  const oldXls = data[0] === 0x09 && [0, 2, 4, 8].includes(data[1]);
  try {
    if (zip || cfb || oldXls) return XLSX.read(data, { type: "array", cellNF: true, sheetRows: 5000 });
  } catch (e) {
    if (/password|encrypt/i.test(e instanceof Error ? e.message : "")) throw new ExcelError("tiene contraseña. Abrilo en Excel, guardalo sin contraseña y volvé a subirlo.");
    throw new ExcelError("está dañado o no es un Excel válido. Abrilo en Excel, guardalo de nuevo y volvé a subirlo.");
  }
  // Muchos bancos bajan un «.xls» que es una página web o texto. `raw` conserva «05/12/2026» y «12.450,50» tal como están escritos.
  let text: string;
  if (data[0] === 0xff && data[1] === 0xfe) text = new TextDecoder("utf-16le").decode(data);
  else try { text = new TextDecoder("utf-8", { fatal: true }).decode(data); } catch { text = new TextDecoder("windows-1252").decode(data); }
  if (text.includes("\0") || text.startsWith("%PDF")) throw new ExcelError("no es un Excel válido.");
  try { return XLSX.read(text, { type: "string", raw: true, cellNF: true, sheetRows: 5000 }); } catch { throw new ExcelError("no es un Excel válido."); }
}

function sheetRows(wb: XLSX.WorkBook, ws: XLSX.WorkSheet): Cell[][] {
  if (!ws["!ref"]) return [];
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  const rows: Cell[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: Cell[] = [];
    for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 60); c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      if (!cell || cell.v === undefined || cell.v === null || cell.t === "e" || cell.t === "z") { row.push({ text: "", num: null }); continue; }
      if (typeof cell.v === "number") {
        const d = cell.z && XLSX.SSF.is_date(String(cell.z)) ? XLSX.SSF.parse_date_code(cell.v, { date1904 }) : null;
        row.push(d ? { text: `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`, num: null } : { text: String(cell.v), num: cell.v });
      } else row.push({ text: String(cell.v).replace(/[\s\u00a0]+/g, " ").trim(), num: null });
    }
    rows.push(row);
  }
  return rows;
}

/** Lee todas las hojas visibles. `skipped` = totales y renglones sin fecha ni importe que estaban dentro de la tabla. */
export function parseStatementExcel(data: Uint8Array): { rows: DraftRow[]; skipped: number } {
  if (!data.length) throw new ExcelError("está vacío (0 bytes).");
  if (data.length > EXCEL_MAX) throw new ExcelError("pesa más de 5 MB.");
  const wb = open(data);
  const lines: string[] = [];
  let skipped = 0;
  wb.SheetNames.forEach((name, s) => {
    if (wb.Workbook?.Sheets?.[s]?.Hidden) return;
    const rows = sheetRows(wb, wb.Sheets[name]).filter((r) => r.some((c) => c.text));
    let cols: Cols | null = null;
    // Sin encabezado, el mismo orden que el CSV: fecha, concepto, importe[, moneda] o el de la plantilla.
    if (!rows.some(headerRow)) {
      const first = rows.find((r) => parseArDate(dateText(r[0].text)));
      if (!first) return;
      const width = first.reduce((n, c, i) => (c.text ? i + 1 : n), 0);
      cols = width <= 4 ? { date: 0, desc: 1, amount: 2, currency: 3 } : { date: 0, posted: 1, desc: 2, merchant: 3, inst: 4, amount: 5, currency: 6, kind: 7 };
    }
    for (const row of rows) {
      const header = headerRow(row);
      if (header) { cols = header; continue; }
      if (!cols) continue;
      const at = (k: Col) => (cols![k] === undefined ? undefined : row[cols![k]!]);
      const text = (k: Col) => at(k)?.text ?? "";
      const date = dateText(text("date"));
      let ars = amountText(at("ars")), usd = amountText(at("usd")), amount = amountText(at("amount"));
      if (ars && usd) { if (isZero(usd)) usd = ""; else if (isZero(ars)) ars = ""; }
      let currency = text("currency");
      if (!amount && ars && usd) { amount = `${ars} en pesos y ${usd} en dólares`; }
      else if (!amount && usd) { amount = usd; currency = "USD"; }
      else if (!amount) amount = ars;
      else if (usd && !ars && parseArAmount(usd).minor !== null && isZero(amount)) { amount = usd; currency = "USD"; }
      const desc = text("desc") || text("merchant");
      const dated = Boolean(parseArDate(date));
      if (!dated && (!amount || !desc || /^(sub ?)?total/.test(plain(desc)) || /^(sub ?)?total/.test(plain(date)))) { skipped++; continue; }
      const merchant = text("desc") ? text("merchant") : "";
      lines.push([date, dateText(text("posted")), desc, merchant, text("inst"), amount, currency, text("kind")].map((v) => v.replace(/[\t\r\n]+/g, " ")).join("\t"));
    }
  });
  if (!lines.length) return { rows: [], skipped };
  return { rows: parseStatementText(["Fecha", "Presentación", "Concepto", "Comercio", "Cuota", "Importe", "Moneda", "Tipo"].join("\t") + "\n" + lines.join("\n")), skipped };
}
