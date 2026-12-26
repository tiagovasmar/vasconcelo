import type { ReactNode } from "react";
import "./admin-sheet.css";
import { COST_PARTS, PART_LABEL, type CostLine, type CostLines, type CostPart } from "@/features/costos/cost-lines";
import { timesPair, type Pair } from "@/features/costos/pairs";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

/**
 * Lista del panel en formato planilla. La primera columna queda fija al desplazar; cada celda lleva `data-label` (su nombre en el celular)
 * y `data-text` cuando es texto y no un número.
 */
export function Sheet({ label, head, children, testId, className = "mt-3" }: { label: string; head: ReactNode[]; children: ReactNode; testId?: string; className?: string }) {
  return <div className={`sheet-wrap ${className}`} tabIndex={0} role="region" aria-label={label}><table className="sheet" data-testid={testId}>
    <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>{children}</table></div>;
}
/** Dólares arriba y pesos abajo. */
export function SheetMoney({ value, note }: { value: Pair; note?: ReactNode }) {
  return <><strong>{value.usd === null ? "Sin cotización" : formatUSD(Math.round(value.usd))}</strong><small>{formatARS(Math.round(value.ars))}</small>{note && <small>{note}</small>}</>;
}
/** Baja la planilla que se está viendo, con los mismos filtros. */
export function SheetDownload({ sheet, params = {} }: { sheet: "en-camino" | "costos" | "rentabilidad"; params?: Record<string, string | string[] | undefined> }) {
  const query = new URLSearchParams({ planilla: sheet });
  for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v) query.set(k, v);
  return <a href={`/api/admin/productos/excel?${query}`} download className="inline-flex min-h-11 items-center gap-2 rounded-md border border-ink/40 bg-white px-4 text-sm font-semibold hover:border-emerald"><span aria-hidden="true">↓</span>Descargar Excel</a>;
}
/** Celda numérica. `label` es el nombre del concepto en el celular; `wide` = solo se ve en la compu (en el celular está en el detalle). */
export function SheetCell({ label, value, empty = "—", note, tone, wide }: { label: string; value: Pair | null; empty?: ReactNode; note?: ReactNode; tone?: "good" | "bad" | "cost"; wide?: boolean }) {
  return <td data-label={label} data-tone={tone} data-wide={wide || undefined}>{value ? <SheetMoney value={value} note={note} /> : <span className="sheet-empty">{empty}</span>}</td>;
}
export const lineNote = (line: CostLine) => line.estimated ? "estimado" : line.missing && line.value ? "falta una parte" : undefined;

/** Conceptos que tienen algo para mostrar: «Otros gastos» desaparece si ningún producto lo usa. */
export const usedParts = (rows: { lines: CostLines }[]): CostPart[] => COST_PARTS.filter((part) => part !== "other" || rows.some((r) => r.lines.other.value?.ars));
export function SheetCostCells({ lines, parts }: { lines: CostLines; parts: CostPart[] }) {
  return <>{parts.map((part) => {
    const line = lines[part], zero = line.value?.ars === 0 && !line.missing;
    return <SheetCell key={part} wide label={PART_LABEL[part]} value={zero ? null : line.value} empty={line.missing ? <em>Falta</em> : "—"} note={lineNote(line)} />;
  })}</>;
}

/** Detalle: un concepto por fila, por unidad y por el total de unidades. */
export function SheetBreakdown({ lines, total, complete, units, title, extra }: { lines: CostLines; total: Pair; complete: boolean; units: number; title: string; extra?: [string, Pair | null, "good" | "bad" | undefined][] }) {
  return <table className="sheet-mini"><caption>{title}</caption>
    <thead><tr><th scope="col">Concepto</th><th scope="col">Por unidad</th>{units > 1 && <th scope="col">× {units}</th>}</tr></thead>
    <tbody>{COST_PARTS.map((part) => <tr key={part}><th scope="row">{PART_LABEL[part]}</th>
      {[1, ...(units > 1 ? [units] : [])].map((n) => <td key={n}>{lines[part].value?.ars === 0 && !lines[part].missing ? "—" : lines[part].value ? <SheetMoney value={timesPair(lines[part].value!, n)} note={lineNote(lines[part])} /> : <em>Falta</em>}</td>)}</tr>)}
      <tr className="sheet-sum"><th scope="row">{!complete ? "Costo hasta ahora" : lines.freight.estimated || lines.customs.estimated ? "Costo final estimado" : "Costo final"}</th>{[1, ...(units > 1 ? [units] : [])].map((n) => <td key={n}><SheetMoney value={timesPair(total, n)} /></td>)}</tr>
      {extra?.map(([label, value, tone]) => <tr key={label}><th scope="row">{label}</th>{[1, ...(units > 1 ? [units] : [])].map((n) => <td key={n} data-tone={tone}>{value ? <SheetMoney value={timesPair(value, n)} /> : "—"}</td>)}</tr>)}
    </tbody></table>;
}
