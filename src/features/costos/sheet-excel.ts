import ExcelJS from "exceljs";
import type { IncomingProfit } from "@/features/importaciones/incoming-profit";
import type { AverageRow } from "./average-sheet";
import { COST_PARTS, PART_LABEL, type CostLine, type CostLines } from "./cost-lines";
import { addPairs, timesPair, type Pair } from "./pairs";
import { costNote, type profitView } from "./sheet-views";

type Cell = string | number | Date | null;
type Kind = "text" | "int" | "usd" | "ars" | "pct" | "date";
type Column = { header: string; kind: Kind; width?: number; sum?: boolean };
type Sheet = { name: string; columns: Column[]; rows: Cell[][] };
const FORMAT: Record<Kind, string | undefined> = { text: undefined, int: "0", usd: '"USD" #,##0.00', ars: '"$" #,##0', pct: '0.00" %"', date: "dd/mm/yyyy" };
const WIDTH: Record<Kind, number> = { text: 22, int: 10, usd: 15, ars: 16, pct: 10, date: 12 };
const list = new Intl.ListFormat("es");

/** Cada importe ocupa dos columnas numéricas: dólares y pesos. */
const money = (header: string, sum = false): Column[] => [{ header: `${header} (USD)`, kind: "usd", sum }, { header: `${header} ($)`, kind: "ars", sum }];
const amounts = (value: Pair | null, empty = ""): Cell[] => value ? [value.usd === null ? "Sin cotización" : Math.round(value.usd) / 100, Math.round(value.ars) / 100] : [empty || null, empty || null];
const line = (l: CostLine) => amounts(l.value, "Falta");
const lineColumns = COST_PARTS.flatMap((part) => money(PART_LABEL[part]));
const lineCells = (lines: CostLines) => COST_PARTS.flatMap((part) => line(lines[part]));
/** Fecha del día en Argentina, sin hora, para que Excel no la corra. */
const day = (at: number) => new Date(`${new Date(at - 3 * 3_600_000).toISOString().slice(0, 10)}T00:00:00Z`);

async function workbook(sheets: Sheet[], notes: [string, string | number][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ header: c.header, width: c.width ?? WIDTH[c.kind], style: { numFmt: FORMAT[c.kind] } }));
    const fill = (row: ExcelJS.Row) => row.eachCell((cell) => { cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3EBE7" } }; cell.font = { bold: true }; });
    fill(ws.getRow(1));
    ws.getRow(1).height = 32;
    ws.getRow(1).alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    s.rows.forEach((r) => ws.addRow(r));
    if (!s.rows.length) continue;
    const end = s.rows.length + 1;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: end, column: s.columns.length } };
    if (!s.columns.some((c) => c.sum)) continue;
    // Se recalcula al filtrar en Excel.
    fill(ws.addRow(s.columns.map((c, i) => {
      if (i === 0) return "Total";
      const letter = ws.getColumn(i + 1).letter;
      return c.sum ? { formula: `SUBTOTAL(109,${letter}2:${letter}${end})`, result: s.rows.reduce((n, r) => n + (typeof r[i] === "number" ? r[i] : 0), 0) } : null;
    })));
  }
  const info = wb.addWorksheet("Datos");
  info.columns = [{ width: 34 }, { width: 90 }];
  notes.forEach((n) => info.addRow(n));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const base = (rate10k: number | null, now: number): [string, string | number][] => [
  ["Descargado", new Date(now).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })],
  ["Dólar de hoy ($)", rate10k ? rate10k / 10_000 : "Sin cotización"],
  ["Costos en dólares", "Usan la cotización con la que se pagó cada cosa. El precio de venta usa la de hoy."],
  ["Ganancia", "Antes de descuentos y de lo que cobra cada medio de pago."],
];
const GROUP = { sellados: "Sellado o accesorio", singles: "Single", internos: "Artículo interno" };

export function incomingWorkbook(rows: IncomingProfit[], rate10k: number | null, now = Date.now()) {
  return workbook([{ name: "Stock en camino", columns: [
    { header: "Producto", kind: "text", width: 46 }, { header: "SKU", kind: "text" }, { header: "Tipo", kind: "text" }, { header: "Unidades", kind: "int", sum: true }, ...lineColumns,
    ...money("Costo c/u"), { header: "Estado del costo", kind: "text", width: 34 }, ...money("Precio de venta c/u"), ...money("Ganancia c/u"), { header: "Margen", kind: "pct" }, ...money("Costo total", true), ...money("Ganancia total", true), { header: "Compras", kind: "text", width: 50 },
  ], rows: rows.map((p) => {
    const cost = p.soFarMinor === null ? null : p.cost, profit = p.profitMinor === null ? null : { ars: p.profitMinor, usd: p.profitUsdMinor };
    return [p.title, p.sku, p.card ? GROUP.singles : GROUP.sellados, p.units, ...lineCells(p.lines), ...amounts(cost, "Falta cotización"),
      !p.complete ? `Hasta ahora, falta ${list.format(p.missing)}` : p.usesReference ? "Estimado" : "Completo", ...amounts(p.priceMinor === null ? null : { ars: p.priceMinor, usd: p.priceUsdMinor }, "Sin precio"),
      ...amounts(profit), p.margin === null ? null : Math.round(p.margin), ...amounts(cost && timesPair(cost, p.units)), ...amounts(profit && timesPair(profit, p.units)), [...new Set(p.sources.map((s) => s.purchase))].join("; ")];
  }) }], [...base(rate10k, now), ["Costo total", "Incluye productos con el costo incompleto, con lo cargado hasta ahora. La ganancia total no los incluye."]]);
}

const COST_NOTE: [string, string] = ["Cambio", "En dólares, contra la compra anterior del mismo producto. Compara el costo final si las dos compras tienen todos los importes; si no, el precio de compra."];
export function costsWorkbook(rows: AverageRow[], rate10k: number | null, now = Date.now()) {
  return workbook(costSheets(rows), [...base(rate10k, now), COST_NOTE]);
}
const costSheets = (rows: AverageRow[]): Sheet[] => [{ name: "Costos", columns: [
    { header: "Producto", kind: "text", width: 46 }, { header: "SKU", kind: "text" }, { header: "Tipo", kind: "text" }, { header: "Unidades compradas", kind: "int" }, { header: "Unidades con costo completo", kind: "int" }, ...lineColumns,
    ...money("Costo promedio c/u"), { header: "Estado del costo", kind: "text", width: 34 }, ...money("Costo cargado a mano"), ...money("Precio de venta c/u"), ...money("Ganancia c/u"), { header: "Margen", kind: "pct" },
    { header: "Cambio de la última compra", kind: "pct" }, { header: "Precio para revisar", kind: "text" },
  ], rows: rows.map((r) => {
    const bought = r.purchases.length > 0, change = r.history.entries[0]?.change;
    return [r.title, r.sku, GROUP[r.group], r.units, r.completeUnits, ...(bought ? lineCells(r.lines) : lineColumns.map(() => null)), ...amounts(bought && !r.lines.goods.missing ? r.total : null, bought ? "Falta cotización" : ""),
      !bought ? "Sin compras" : r.complete ? r.completeUnits < r.units ? `Completo en ${r.completeUnits} de ${r.units} unidades` : "Completo" : r.estimated ? "Estimado: falta pagar el envío a Argentina" : `Hasta ahora, falta ${list.format(r.missing)}`,
      ...amounts(r.manual), ...amounts(r.price, "Sin precio"), ...amounts(r.profit), r.margin === null ? null : Math.round(r.margin), change ? Math.round(change.pct) : null, r.history.review ? "Sí" : null];
  }) }, { name: "Historial de compras", columns: [
    { header: "Producto", kind: "text", width: 46 }, { header: "SKU", kind: "text" }, { header: "Compra", kind: "text", width: 34 }, { header: "Fecha", kind: "date" }, { header: "Unidades", kind: "int" },
    ...money("Precio de compra"), ...money("Costo c/u"), { header: "Estado del costo", kind: "text" }, { header: "Cambio", kind: "pct" }, { header: "Qué se compara", kind: "text" },
  ], rows: rows.flatMap((r) => r.history.entries.map((p): Cell[] => [r.title, r.sku, p.title, day(p.at), p.units, ...amounts(p.goods, "Falta cotización"), ...amounts(p.goods && p.total, "Falta cotización"), p.complete ? "Completo" : "Hasta ahora",
    p.change ? Math.round(p.change.pct) : null, p.change ? p.change.basis === "total" ? "Costo final" : "Precio de compra" : null])) }];

export function profitWorkbook(rows: ReturnType<typeof profitView>, rate10k: number | null, { goal, off }: { goal: number; off: number }, now = Date.now(), samurai: ReturnType<typeof profitView> = []) {
  // Todo en un archivo: rentabilidad, desglose del costo e historial de compras de los mismos productos.
  const averages = [...new Set(rows.flatMap((r) => r.average ?? []))];
  return workbook([{ name: "Precios y rentabilidad", columns: [
    { header: "Producto", kind: "text", width: 46 }, { header: "SKU", kind: "text" }, { header: "Stock", kind: "int" }, ...money("Costo c/u"), { header: "De dónde sale el costo", kind: "text", width: 34 },
    ...money(off > 0 ? `Venta con ${off} % menos` : "Precio de venta"), ...money("Ganancia c/u"), { header: "Margen", kind: "pct" }, {header:"Piso sin comisión (USD)",kind:"usd",width:24}, {header:"Descuento máximo",kind:"pct",width:23}, { header: "Precio sugerido (USD)", kind: "usd" }, ...money("Costo del stock", true), ...money("Ganancia del stock", true),
  ], rows: rows.map((r) => {
    const stock = Math.max(0, r.stock ?? 0);
    return [r.title, r.sku, r.stock, ...amounts(r.cost), r.basis ? costNote(r) : r.missing.length ? `Falta ${list.format(r.missing)}` : "Sin costo", ...amounts(r.price, "Sin precio"), ...amounts(r.profit), r.margin === null ? null : Number(r.margin.toFixed(2)),
      r.limits ? r.limits.floor / 100 : null, r.limits?.discount ?? null, r.suggested === null ? null : r.suggested / 100, ...amounts(r.cost && timesPair(r.cost, stock)), ...amounts(r.profit && timesPair(r.profit, stock))];
  }) }, ...(samurai.length ? [{ name: "Samurai", columns: [
    { header: "Producto", kind: "text", width: 46 }, { header: "SKU", kind: "text" }, { header: "Unidades compradas", kind: "int" }, ...money("Precio de compra"), ...money("Comisión y otros"), ...money("Envío a EE. UU."), ...money("Impuestos de EE. UU."),
    ...money("Pagado a Samurai"), ...money("Envío a Argentina por kilo"), ...money("Costo c/u"), { header: "Estado del costo", kind: "text", width: 40 },
  ], rows: samurai.flatMap((r): Cell[][] => {
    const b = r.bought, s = b?.samurai;
    if (!b || !s) return [];
    return [[r.title, r.sku, r.average?.units ?? null, ...amounts(b.lines.goods.value, "Falta cotización"), ...amounts(addPairs(...[b.lines.commission.value, b.lines.other.value].flatMap((v) => v ?? []))), ...amounts(s.usFreight), ...amounts(b.lines.customs.value),
      ...amounts(b.lines.goods.missing ? null : s.landed, "Falta cotización"), ...amounts(s.argentina.value, "Falta"), ...amounts(b.lines.goods.missing ? null : b.total, "Falta cotización"), r.basis ? costNote(r) : `Falta ${list.format(r.missing)}`]];
  }) } satisfies Sheet] : []), ...costSheets(averages)], [...base(rate10k, now), COST_NOTE, ["Margen objetivo", `${goal} %`], ["Descuento probado", `${off} %`]]);
}
