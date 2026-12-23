import type { CashSpending } from "@/features/contabilidad/ganancia";
import type { ProfitReport } from "@/features/costos/service";
import { formatARS } from "@/lib/format";

export function AdminAccountingSummary({ report, showBillingAmounts = true, spending }: { report: ProfitReport; showBillingAmounts?: boolean; spending?: CashSpending }) {
  const { totals, rows } = report;
  const gain = rows.length > 0 && totals.pendingCostRows === rows.length ? "Pendiente" : formatARS(totals.profitMinor);
  const excess = rows.reduce((sum, row) => sum + Math.max(0, (row.collectedMinor ?? 0) - row.revenueMinor), 0);
  const billingItems = [
    ["Vendido", formatARS(totals.billedMinor)],
    ["Cobrado", formatARS(totals.collectedMinor)],
    ["Por cobrar", formatARS(totals.outstandingMinor)],
  ];
  const items = [...(showBillingAmounts ? billingItems : []), ...(spending ? [["Tarjeta del negocio", formatARS(spending.cardMinor)], ["Ganancia", formatARS(totals.billedMinor - spending.cardMinor)]] : [["Margen con costo cargado", gain]])];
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
      {spending && <SpendingNote spending={spending} />}
      {!spending && totals.lostCostMinor > 0 && <p className="mt-2 text-sm font-semibold text-vermilion">Pérdidas de paquetes: {formatARS(totals.lostCostMinor)} · incluidas en el resultado del período.</p>}
      {!spending && totals.pendingCostRows > 0 && <p className="mt-2 text-xs text-ink/75">Quedan {totals.pendingCostRows} operaciones con costos o conversión a pesos pendientes. Se excluyen de este margen.</p>}
      {excess > 0 && <p className="mt-2 text-sm font-semibold text-ink/80">Excedentes recibidos a revisar: {formatARS(excess)}. Incluidos en «Cobrado», sin aumentar «Vendido» ni la ganancia.</p>}
    </>
  );
}

export function SpendingNote({ spending }: { spending: CashSpending }) {
  return <p className="mt-2 text-xs text-ink/75">Ganancia = vendido − gastos de tarjeta marcados como del negocio. Los consumos en dólares van a la cotización de hoy.
    {spending.unconverted > 0 && <b className="text-vermilion"> Faltan sumar {spending.unconverted} consumos en dólares: no hay cotización.</b>}</p>;
}
