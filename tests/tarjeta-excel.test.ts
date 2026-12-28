import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { parseStatementExcel } from "@/features/contabilidad/card-excel";

const date = (y: number, m: number, d: number) => ({ t: "n", v: Date.UTC(y, m - 1, d) / 86_400_000 + 25_569, z: "dd/mm/yyyy" });
const book = (rows: unknown[][], bookType: XLSX.BookType) => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Resumen");
  const data = new Uint8Array(XLSX.write(wb, { type: "array", bookType }));
  // El escritor de Excel 95 cambia los acentos por «_»; se reponen como los guarda Excel (windows-1252).
  if (bookType === "biff5") for (const [text, accent] of [["Descripci_n", 0xf3], ["DEVOLUCI_N", 0xd3]] as const) {
    const at = Buffer.from(data).indexOf(text);
    if (at >= 0) data[at + text.indexOf("_")] = accent;
  }
  return data;
};
const bytes = (s: string) => new TextEncoder().encode(s);

const BANK = [
  ["Banco Ficticio - Últimos movimientos"], ["Tarjeta", "XXXX-1234"], [],
  ["Fecha", "Descripción", "Cuotas", "Importe en $", "Importe en U$S"],
  [date(2026, 12, 5), "META ADS", "", 52000, 0],
  [date(2026, 12, 7), "MERCADOLIBRE*CAJAS", "02/06", 8300.5, ""],
  ["10/12/2026", "TAOBAO", "", 0, 25.2],
  ["11-dic-26", "DEVOLUCIÓN COMPRA", "", -1200, ""],
  ["", "Total de consumos", "", 59100.5, 25.2],
];

describe("resumen de tarjeta en Excel", () => {
  it.each(["biff8", "biff5", "xlsx"] as const)("lee el Excel del banco con títulos y totales alrededor (%s)", (type) => {
    const r = parseStatementExcel(book(BANK, type));
    expect(r.skipped).toBe(1);
    expect(r.rows).toMatchObject([
      { occurredOn: "2026-12-05", description: "META ADS", amountMinor: 5200000, currency: "ARS", kind: "consumo", doubts: [] },
      { occurredOn: "2026-12-07", amountMinor: 830050, currency: "ARS", installmentNo: 2, installmentTotal: 6, kind: "cuota", doubts: [] },
      { occurredOn: "2026-12-10", amountMinor: 2520, currency: "USD", doubts: [] },
      { occurredOn: "2026-12-11", description: "DEVOLUCIÓN COMPRA", amountMinor: -120000, kind: "devolucion", doubts: [] },
    ]);
  });

  it("lee el «.xls» que es una página web, con fecha argentina, sin invertir día y mes", () => {
    const html = "<html><body><table><tr><td>Fecha</td><td>Establecimiento</td><td>Importe</td></tr><tr><td>05/12/2026</td><td>CAFÉ</td><td>12.450,50</td></tr></table></body></html>";
    const expected = [{ occurredOn: "2026-12-05", description: "CAFÉ", amountMinor: 1245050, doubts: [] }];
    expect(parseStatementExcel(bytes(html)).rows).toMatchObject(expected);
    expect(parseStatementExcel(Uint8Array.from(html, (c) => c.charCodeAt(0))).rows).toMatchObject(expected);
  });

  it("no aproxima importes: decimales de más, dos monedas o texto ambiguo quedan para completar", () => {
    const r = parseStatementExcel(book([["Fecha", "Concepto", "Pesos", "Dólares"], ["05/12/2026", "A", 12.345, ""], ["05/12/2026", "B", 100, 5], ["05/12/2026", "C", "12.45", ""], ["", "SIN FECHA", 10, ""]], "xlsx")).rows;
    expect(r.map((x) => x.amountMinor)).toEqual([null, null, null, 1000]);
    expect(r[3].doubts).toContain("fecha");
  });

  it("enmascara números de tarjeta y acepta la planilla sin encabezado", () => {
    const r = parseStatementExcel(book([[date(2026, 12, 5), "PAGO 4509 9535 6623 3704", 100, "USD"]], "biff8")).rows;
    expect(r).toMatchObject([{ occurredOn: "2026-12-05", amountMinor: 10000, currency: "USD" }]);
    expect(r[0].description).not.toMatch(/3704/);
  });

  it("explica cuando el archivo no sirve y no inventa filas", () => {
    expect(() => parseStatementExcel(new Uint8Array())).toThrow(/vacío/);
    expect(() => parseStatementExcel(bytes("%PDF-1.7 algo"))).toThrow(/Excel válido/);
    expect(() => parseStatementExcel(new Uint8Array([0x50, 0x4b, 3, 4, 3]))).toThrow(/dañado/);
    expect(parseStatementExcel(book([["Nombre", "Edad"], ["Ana", 3]], "xlsx")).rows).toEqual([]);
  });
});
