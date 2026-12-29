import Link from "next/link";
import type { GeneralProfit } from "@/features/contabilidad/ganancia";
import type { ProfitReport } from "@/features/costos/service";
import { formatARS } from "@/lib/format";

export function AdminAccountingSummary({ report, showBillingAmounts = true, general }: { report: ProfitReport; showBillingAmounts?: boolean; general?: GeneralProfit }) {
  const { totals, rows } = report;
  const gain = rows.length > 0 && totals.pendingCostRows === rows.length ? "Pendiente" : formatARS(totals.profitMinor);
  const excess = rows.reduce((sum, row) => sum + Math.max(0, (row.collectedMinor ?? 0) - row.revenueMinor), 0);
  const billingItems = [
    ["Vendido", formatARS(totals.billedMinor)],
    ["Cobrado", formatARS(totals.collectedMinor)],
    ["Por cobrar", formatARS(totals.outstandingMinor)],
  ];
  const items = [...(showBillingAmounts ? billingItems : []), ...(general ? [["Costo de lo vendido", formatARS(general.costMinor + general.otherMinor)], ["Ganancia", general.profitMinor === null ? "Pendiente" : formatARS(general.profitMinor)]] : [["Margen con costo cargado", gain]])];
  return (
    <>
      <dl className={showBillingAmounts ? "grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5" : "grid gap-2"} aria-label={showBillingAmounts ? "Resumen del período" : "Resultado del canal seleccionado"}>
        {items.map(([label, value]) => (
          <div key={label} className={`min-w-0 rounded-md p-2.5 ${label === "Ganancia" ? "col-span-2 bg-emerald text-white md:col-span-1" : "bg-paper-2"}`}>
            <dt className="text-xs font-semibold opacity-85">{label}</dt>
            <dd className="mt-1 break-words text-base font-bold tabular-nums sm:text-lg">{value}</dd>
          </div>
        ))}
      </dl>
      {general && <GeneralProfitNote general={general} />}
      {!general && totals.lostCostMinor > 0 && <p className="mt-2 text-sm font-semibold text-vermilion">Pérdidas de paquetes: {formatARS(totals.lostCostMinor)} · incluidas en el resultado del período.</p>}
      {!general && totals.pendingCostRows > 0 && <p className="mt-2 text-xs text-ink/75">Quedan {totals.pendingCostRows} operaciones con costos o conversión a pesos pendientes. Se excluyen de este margen.</p>}
      {excess > 0 && <p className="mt-2 text-sm font-semibold text-ink/80">Excedentes recibidos a revisar: {formatARS(excess)}. Incluidos en «Cobrado», sin aumentar «Vendido» ni la ganancia.</p>}
    </>
  );
}

/** De dónde sale la ganancia: qué parte del costo es estimada y qué quedó afuera por no tener costo. */
export function GeneralProfitNote({ general: g }: { general: GeneralProfit }) {
  return <div className="mt-1 text-xs text-ink/75">
    <p>Vendido menos lo que te costaron esos productos, con envío e impuestos.{g.otherMinor > 0 && ` Incluye ${formatARS(g.otherMinor)} de otros gastos de tarjeta.`}
      {g.estimatedMinor > 0 && ` ${formatARS(g.estimatedMinor)} del costo es aproximado: falta cargar la compra, el envío o los impuestos.`}</p>
    {g.pendingMinor > 0 && <details><summary className="cursor-pointer py-1 font-semibold text-vermilion">{formatARS(g.pendingMinor)} vendidos no entran: falta el costo de compra</summary>
      <p>{g.pendingProducts.join(" · ") || "Hay operaciones sin productos cargados."} <Link href="/admin/productos/costos" prefetch={false} className="font-semibold underline">Ver costos</Link></p></details>}
  </div>;
}
