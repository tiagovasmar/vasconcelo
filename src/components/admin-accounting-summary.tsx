import type { ProfitReport } from "@/features/costos/service";
import { formatARS } from "@/lib/format";

export function AdminAccountingSummary({ report, showBillingAmounts = true }: { report: ProfitReport; showBillingAmounts?: boolean }) {
  const { totals, rows } = report;
  const gain = rows.length > 0 && totals.pendingCostRows === rows.length ? "Pendiente" : formatARS(totals.profitMinor);
  const excess = rows.reduce((sum, row) => sum + Math.max(0, (row.collectedMinor ?? 0) - row.revenueMinor), 0);
  const billingItems = [
    ["Vendido", formatARS(totals.billedMinor)],
    ["Cobrado", formatARS(totals.collectedMinor)],
    ["Por cobrar", formatARS(totals.outstandingMinor)],
  ];
  const items = [...(showBillingAmounts ? billingItems : []), ["Ganancia calculada", gain]];
  return (
    <>
      <dl className={showBillingAmounts ? "grid grid-cols-2 gap-2 md:grid-cols-4" : "grid gap-2"} aria-label={showBillingAmounts ? "Resumen del período" : "Resultado del canal seleccionado"}>
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-md bg-paper-2 p-2.5">
            <dt className="text-xs font-semibold text-ink/75">{label}</dt>
            <dd className="mt-1 break-words text-base font-bold tabular-nums sm:text-lg">{value}</dd>
          </div>
        ))}
      </dl>
      {totals.lostCostMinor > 0 && <p className="mt-2 text-sm font-semibold text-vermilion">Pérdidas de paquetes: {formatARS(totals.lostCostMinor)} · incluidas en el resultado del período.</p>}
      {totals.pendingCostRows > 0 && <p className="mt-2 text-xs text-ink/75">Quedan {totals.pendingCostRows} operaciones con costos o conversión a pesos pendientes. Se excluyen de la ganancia calculada.</p>}
      {excess > 0 && <p className="mt-2 text-sm font-semibold text-ink/80">Excedentes recibidos a revisar: {formatARS(excess)}. Incluidos en «Cobrado», sin aumentar «Vendido» ni la ganancia.</p>}
    </>
  );
}
