import Link from "next/link";
import { AdminAccountingSummary } from "@/components/admin-accounting-summary";
import { AdminExpenses } from "@/components/admin-expenses";
import { AccountingLedgerSummary } from "@/components/accounting-ledger-summary";
import { averageCosts, profitReport } from "@/features/costos/service";
import { listProductCosts } from "@/features/costos/product-costs";
import { cashSpending } from "@/features/contabilidad/ganancia";
import { accountingOverview } from "@/features/contabilidad/service";
import { spendingGroups, spendingReport } from "@/features/contabilidad/spending";
import { currentAccountingMonth, parseAccountingPeriod } from "@/features/contabilidad/period";
import { catalog } from "@/content/catalog";
import proposal from "@/content/real/propuesta-mayorista.json";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { getDb } from "@/db/client";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export default async function Contabilidad({ searchParams }: { searchParams: Promise<{ mes?: string | string[]; desde?: string | string[]; hasta?: string | string[] }> }) {
  await requireAdmin("/admin/contabilidad");
  const { mes, desde, hasta } = await searchParams;
  const { month: currentMonth } = currentAccountingMonth();
  const selectedMonth = mes ?? (desde || hasta ? undefined : currentMonth);
  const monthStart = typeof selectedMonth === "string" ? `${selectedMonth}-01` : undefined;
  const monthDate = monthStart && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(monthStart)
    ? new Date(`${monthStart}T00:00:00Z`)
    : undefined;
  monthDate?.setUTCMonth(monthDate.getUTCMonth() + 1, 0);
  const monthEnd = monthDate?.toISOString().slice(0, 10);
  const { period, error } = selectedMonth === "todo"
    ? parseAccountingPeriod(undefined, undefined)
    : selectedMonth !== undefined
      ? parseAccountingPeriod(monthStart ?? "inválido", monthEnd)
      : parseAccountingPeriod(desde, hasta);
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
  const months = Array.from({ length: 24 }, (_, index) => {
    const date = new Date(`${currentMonth}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - index);
    return date.toISOString().slice(0, 7);
  });
  if (typeof selectedMonth === "string" && monthEnd && !months.includes(selectedMonth)) months.push(selectedMonth);
  const filtered = Boolean(period.from || period.to);
  const db = getDb(); const products = catalog.products.filter((p) => !p.retired);
  const ids = products.map((p) => p.id);
  const [cash, report, overview, spending, costs, manualCosts] = await Promise.all([cashSpending(db, period), profitReport(db, period), accountingOverview(db, period), spendingReport(db, period), averageCosts(db, ids), listProductCosts(db, ids)]);
  const columns = [["products","Mercadería"],["shipping","Envíos"],["customs","Impuestos"],["other","Otros y comisiones"],["total","Total"]] as const;
  const costGroups = spendingGroups(spending.recordedCosts);
  const recordedTotal = costGroups.reduce((sum, group) => sum + group.total, 0);
  return <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8">
    <p className="eyebrow text-emerald">Panel del dueño</p><h1 className="mt-2 text-3xl font-semibold">Contabilidad</h1>
    <p className="mt-2 text-sm text-ink/75">Registrá ventas y gastos, y revisá costos, pérdidas y resultados. El resumen de cobros e importes pendientes está en Facturación.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <Link href="/admin/ventas" className="inline-flex min-h-11 items-center rounded bg-ink px-4 font-semibold text-white">Registrar una venta</Link>
      <Link href={`/admin/contabilidad/movimientos${typeof selectedMonth === "string" ? `?mes=${selectedMonth}` : ""}`} className="inline-flex min-h-11 items-center rounded border border-ink px-4 font-semibold">Movimientos y CSV</Link>
      <Link href="/admin/contabilidad/movimientos#registrar" className="inline-flex min-h-11 items-center rounded border border-ink px-4 font-semibold">Gasto manual o transferencia</Link>
      <Link href="/admin/contabilidad/tarjetas" className="inline-flex min-h-11 items-center rounded border border-ink px-4 font-semibold">Conciliación de tarjeta</Link>
      <Link href="/admin/contabilidad/movimientos#recurrentes" className="inline-flex min-h-11 items-center rounded border border-ink px-4 font-semibold">Gastos de todos los meses</Link>
    </div>
    <form action="/admin/contabilidad" className="mt-5 flex flex-wrap items-end gap-3" aria-label="Filtrar contabilidad por mes">
      <label className="grid gap-1 text-sm font-semibold">Mes<select name="mes" defaultValue={selectedMonth === "todo" ? "todo" : months.includes(String(selectedMonth)) ? String(selectedMonth) : currentMonth} className="min-h-11 rounded border border-ink/30 bg-white px-3"><option value="todo">Todo el historial</option>{months.map((month) => <option key={month} value={month}>{monthLabel.format(new Date(`${month}-01T00:00:00Z`))}</option>)}</select></label>
      <button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver mes</button>
    </form>
    <form action="/admin/contabilidad" className="mt-3 flex flex-wrap items-end gap-3" aria-label="Filtrar contabilidad por fecha">
      <label className="grid gap-1 text-sm">Desde<input type="date" name="desde" defaultValue={period.from} className="min-h-11 rounded border border-ink/30 bg-white px-3" /></label>
      <label className="grid gap-1 text-sm">Hasta<input type="date" name="hasta" defaultValue={period.to} className="min-h-11 rounded border border-ink/30 bg-white px-3" /></label><button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver período</button>
    </form>
    {error && <p role="alert" className="mt-3 text-vermilion">{error} Se muestra el historial completo.</p>}
    <AccountingLedgerSummary db={db} period={period} pendingSpent={overview.pendingSpent} pendingCount={overview.pendingExpenses.length} />
    <section id="costos-compras" className="mt-5 rounded-xl border border-ink/15 bg-white p-4">
      <h2 className="font-semibold">Costos por compra</h2>
      <p className="mt-1 text-sm text-ink/75">La mercadería figura en la fecha de compra. El envío y los impuestos del despacho se reparten entre las compras en el período correspondiente. Incluye compras abiertas y excluye estimaciones. Estos costos ya están incluidos en el resultado de costos registrados y no generan otro pago.</p>
      <dl className="my-3 grid grid-cols-2 gap-2 lg:grid-cols-5">{columns.map(([key,label])=>
        <div key={key} className={key==="total"?"rounded-lg bg-emerald p-3 text-white":"rounded-lg bg-paper-2 p-3"}>
          <dt className="text-xs">{label}</dt><dd className="mt-1 font-bold">{formatARS(spending.purchaseDetails.reduce((n,d)=>n+d[key],0))}</dd>
        </div>)}</dl>
      {spending.purchaseDetails.length ? <div className="max-h-96 overflow-y-auto">
        <div className="sticky top-0 hidden grid-cols-[2fr_repeat(5,1fr)] gap-2 bg-white py-2 text-right text-xs font-semibold lg:grid"><span className="text-left">Compra</span>{columns.map(([key,label])=><span key={key}>{label}</span>)}</div>
        {spending.purchaseDetails.map(d=><div key={d.id} className="grid grid-cols-2 gap-2 border-t border-ink/10 py-3 text-sm lg:grid-cols-[2fr_repeat(5,1fr)]">
          <div className="col-span-2 lg:col-span-1">{d.id ? <Link href={`/admin/compras/${d.id}`} className="font-semibold underline">{d.label}</Link> : d.label}
            {!!d.date && <p className="text-xs text-ink/70">{new Date(d.date).toLocaleDateString("es-AR",{timeZone:"America/Argentina/Buenos_Aires"})}{d.open && " · Costos abiertos"}</p>}</div>
          {columns.map(([key,label])=><div key={key} className="tabular-nums lg:text-right"><span className="block text-xs text-ink/70 lg:hidden">{label}</span>
            <span className={key==="total"?"font-bold":""}>{d[key] || key==="total" ? formatARS(d[key]) : "—"}</span></div>)}
        </div>)}
      </div> : <p className="text-sm">Sin costos de compras en este período.</p>}
    </section>
    <section className="mt-5 rounded-xl border border-ink/15 bg-white p-4"><h2 className="mb-3 font-semibold">{filtered ? "Resultado del período" : "Resultado histórico"}</h2><AdminAccountingSummary report={report} spending={cash} />
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">{[["Costos registrados del período", recordedTotal], ["Gastos por pagar", overview.pendingSpent]].map(([label, value]) => <div key={String(label)} className="rounded bg-paper-2 p-3"><dt className="text-xs text-ink/75">{label}</dt><dd className="mt-1 font-bold">{formatARS(Number(value))}</dd></div>)}</dl>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{costGroups.map(({ key, label, total }) => <div key={key} className="rounded border border-ink/15 p-2.5"><dt className="text-xs text-ink/75">{label}</dt><dd className="mt-1 font-semibold">{formatARS(total)}</dd></div>)}</dl>
      <p className="mt-2 text-xs text-ink/70">Incluye compras, costos cargados en pedidos y despachos, y otros gastos pagados. Los gastos por pagar incluyen todos los meses.</p>
      {(spending.estimated.length > 0 || spending.unconverted.length > 0 || spending.pendingPurchaseCosts > 0) && <p className="mt-2 text-xs text-ink/70">Hay estimaciones, importes o conversiones pendientes. <Link href="/admin/facturacion#gastos" className="underline">Ver detalle de gastos</Link></p>}
      {report.totals.lostCostMinor > 0 && <p className="mt-3 font-semibold text-vermilion" data-testid="perdidas-contabilidad">Pérdidas de paquetes: {formatARS(report.totals.lostCostMinor)}. No se restan de esta ganancia ni generan otro pago.</p>}
      <div className="mt-3 flex flex-wrap gap-4 text-sm"><Link href="/admin/costos" className="underline">Ver detalle de ganancias y comisiones</Link><Link href="/admin/facturacion" className="underline">Ver facturación y cobros</Link><a href="#gastos" className="underline">Registrar gasto</a><a href="#por-pagar" className="underline">Gastos pendientes</a></div>
    </section>
      <details className="mt-6 rounded-lg border border-ink/15 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Costo por producto</summary>
        <p className="mt-2 text-sm text-ink/70">Se muestra el promedio de compras confirmadas, el costo de referencia cargado en el panel o la estimación de proveedor y logística, en ese orden.</p>
        <ul className="mt-3 max-h-80 divide-y divide-ink/10 overflow-y-auto text-sm">
          {products.map((product) => {
            const cost = costs.get(product.id);
            const manual = manualCosts.get(product.id)?.cost;
            const estimate = proposal.find((row) => row.id === product.id);
            const reference = estimate?.providerRmb != null && estimate.logisticsUsd != null ? (estimate.providerRmb / 6.6611 + estimate.logisticsUsd) : null;
            const manualLabel = manual && (manual.currency === "USD" ? formatUSD(manual.amountMinor) : formatARS(manual.amountMinor));
            return <li key={product.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2"><span>{product.title}</span><b>{cost != null ? formatARS(cost) : manualLabel ? `${manualLabel} · Referencia` : reference != null ? `USD ${reference.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} estimados` : "Costo pendiente"}</b></li>;
          })}
        </ul>
        <Link href="/admin/costos-productos" className="mt-3 inline-block text-sm font-semibold underline">Editar costos por producto</Link>
      </details>
    <AdminExpenses expenses={overview.expenses} pendingExpenses={overview.pendingExpenses} pendingSpent={overview.pendingSpent} filtered={filtered} />
  </div>;
}
