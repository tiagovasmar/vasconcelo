import Link from "next/link";
import { AdminForm } from "@/components/admin-form";
import { paidExpenseFields } from "@/components/admin-expenses";
import { AccountingChart } from "@/components/accounting-chart";
import type { AccountingPeriod } from "@/features/contabilidad/period";
import { pendingSpendingGroups, spendingGroups, type SpendingReport } from "@/features/contabilidad/spending";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

function CategoryAmounts({ rows, format = formatARS }: { rows: Array<{ key: string; label: string; total: number }>; format?: (amount: number) => string }) {
  return <dl className="divide-y divide-ink/10 text-sm">
    {rows.map(({ key, label, total }) => (
      <div key={key} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
        <dt>{label}</dt><dd className="font-semibold tabular-nums">{format(total)}</dd>
      </div>
    ))}
  </dl>;
}

export function AdminSpending({ report, period, pendingExpenses }: { report: SpendingReport; period: AccountingPeriod; pendingExpenses: Array<{ category: string; amountMinor: number }> }) {
  const { paid, paidTotal, daily, unconverted, purchase, estimated, pendingPurchaseCosts } = report;
  const pending = pendingSpendingGroups(pendingExpenses);
  const pendingTotal = pending.reduce((sum, row) => sum + row.total, 0);
  const advertisingPending = pendingExpenses.filter(expense => expense.category === "publicidad").reduce((sum, expense) => sum + expense.amountMinor, 0);
  return (
    <section id="gastos" className="mt-6 scroll-mt-4" aria-labelledby="gastos-titulo">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="gastos-titulo" className="text-lg font-semibold">Gastos y costos</h2>
        <Link href="/admin/contabilidad#gastos" className="text-sm font-semibold underline">Registrar gasto en Contabilidad</Link>
      </div>
      <p className="mt-1 text-sm text-ink/75">El período se aplica a todos los gastos del negocio. El selector de canal filtra las ventas.</p>
      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <article className="rounded-xl border border-ink/15 bg-white p-4 sm:p-5">
          <h3 className="font-semibold">Gastos por rubro</h3>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatARS(paidTotal)}</p>
          <p className="mt-1 text-xs text-ink/75">Pagado en el período, en pesos. Los importes en USD usan la cotización del pago o del pedido.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {spendingGroups(paid).map(({ key, label, total }) => <div key={key} data-testid={`gasto-rubro-${key}`} className="min-w-0 rounded-md bg-paper-2 p-2.5">
              <h4 className="text-sm font-semibold">{label}</h4>
              <dl className="mt-1 space-y-1 break-words text-sm tabular-nums">
                <div><dt className="text-xs text-ink/75">Pagado</dt><dd className="font-bold">{formatARS(total)}</dd></div>
                <div><dt className="text-xs text-ink/75">Por pagar</dt><dd className="font-bold">{formatARS(pending.find(row => row.key === key)?.total ?? 0)}</dd></div>
              </dl>
            </div>)}
          </div>
          {unconverted.length > 0 && <div className="mt-3 rounded-md bg-paper-2 p-3">
            <h4 className="text-sm font-semibold">Pagos en USD con cotización pendiente</h4>
            <CategoryAmounts rows={spendingGroups(unconverted).filter(row => row.total !== 0)} format={formatUSD} />
          </div>}
          <Link href="/admin/contabilidad#por-pagar" className="mt-3 inline-block text-sm font-semibold underline">Gastos por pagar · {formatARS(pendingTotal)}</Link>
          <p className="mt-1 text-xs text-ink/75">Los pendientes por pagar abarcan todos los meses.</p>
        </article>
        <AccountingChart title="Gastos pagados por día en pesos" rows={daily} money from={period.from} to={period.to} empty="No hay pagos en pesos o convertidos a pesos en estas fechas." />
      </div>
      <section id="publicidad" className="mt-4 scroll-mt-4 rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="publicidad-titulo">
        <h3 id="publicidad-titulo" className="font-semibold">Publicidad</h3>
        <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><dt className="text-ink/75">Pagado en el período</dt><dd className="text-lg font-bold tabular-nums">{formatARS(paid.find((row) => row.key === "advertising")?.total ?? 0)}</dd></div>
          <div><dt className="text-ink/75">Pendiente de pago · todos los meses</dt><dd className="text-lg font-bold tabular-nums">{formatARS(advertisingPending)}</dd></div>
        </dl>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold underline">Registrar un gasto de publicidad</summary>
          <div className="mt-3">
            <AdminForm endpoint="/api/admin/contabilidad/gastos" fixed={{ category: "publicidad" }}
              fields={paidExpenseFields} submit="Guardar gasto de publicidad" ok="Gasto de publicidad registrado." />
          </div>
        </details>
      </section>
      <details className="mt-4 rounded-xl border border-ink/15 bg-white p-4 sm:p-5" open>
        <summary className="cursor-pointer font-semibold">Costos cargados en compras y despachos</summary>
        <p className="mt-2 text-sm text-ink/75">La mercadería se muestra por fecha de compra. Los gastos de despacho se muestran por fecha de salida y la aduana por fecha de pago cuando está registrada. Estos costos pueden corresponder a pagos mostrados arriba.</p>
        {purchase.length > 0 && <div className="mt-3">
          <p className="text-lg font-bold tabular-nums">{formatARS(purchase.reduce((sum, row) => sum + row.total, 0))}</p>
          <CategoryAmounts rows={spendingGroups(purchase).filter(row => row.total !== 0)} />
        </div>}
        {estimated.length > 0 && <div className="mt-3">
          <h3 className="text-sm font-semibold">Estimaciones de compra</h3>
          <CategoryAmounts rows={spendingGroups(estimated).filter(row => row.total !== 0)} />
        </div>}
        {pendingPurchaseCosts > 0 && <p className="mt-2 text-sm text-ink/75">Conceptos pendientes de importe: {pendingPurchaseCosts}.</p>}
        {purchase.length === 0 && estimated.length === 0 && pendingPurchaseCosts === 0 &&
          <p className="mt-2 text-sm text-ink/75">No hay costos de compras realizadas en estas fechas.</p>}
      </details>
    </section>
  );
}
