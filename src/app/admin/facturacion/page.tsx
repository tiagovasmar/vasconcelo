import { Sheet } from "@/components/admin-sheet";
import Link from "next/link";
import { AccountingChart } from "@/components/accounting-chart";
import { AdminAccountingSummary } from "@/components/admin-accounting-summary";
import { AdminReceivables } from "@/components/admin-receivables";
import { AdminSpending } from "@/components/admin-spending";
import { spendingReport } from "@/features/contabilidad/spending";
import { profitReport, summarizeProfitRows } from "@/features/costos/service";
import { formatUSD } from "@/features/fx/convert";
import { currentAccountingMonth, parseAccountingPeriod, type AccountingChannel } from "@/features/contabilidad/period";
import { accountingOverview, reservedSalesToCollect, wholesaleReceipts } from "@/features/contabilidad/service";
import { formatARS } from "@/lib/format";
import { getDb } from "@/db/client";
import { listSales } from "@/features/sales/service";
import { requireAdmin } from "@/server/admin";
import { billingInbox } from "@/features/facturacion/service";
import { QuickCollect } from "@/components/quick-collect";

export const dynamic = "force-dynamic";

const channels: { value: AccountingChannel; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "minorista", label: "Minorista" },
  { value: "mayorista", label: "Mayorista" },
];

export default async function Facturacion({ searchParams }: { searchParams: Promise<{ mes?: string | string[]; desde?: string | string[]; hasta?: string | string[]; canal?: string | string[]; q?: string; comprobante?: string; cobro?: string }> }) {
  await requireAdmin("/admin/facturacion");
  const db = getDb();
  const { mes, desde, hasta, canal, q, comprobante, cobro } = await searchParams;
  const channel = channels.find(({ value }) => value === canal)?.value ?? "todos";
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
  const [overview, totalReport, scheduled, reserved, wholesaleCash, spending] = await Promise.all([
    accountingOverview(db, period),
    profitReport(db, period), listSales(db, 500, undefined, true),
    channel === "mayorista" ? null : reservedSalesToCollect(db),
    channel === "minorista" ? null : wholesaleReceipts(db, period),
    spendingReport(db, period),
  ]);
  const reports = {
    todos: totalReport,
    minorista: summarizeProfitRows(totalReport.rows.filter((row) => row.channel === "minorista")),
    mayorista: summarizeProfitRows(totalReport.rows.filter((row) => row.channel === "mayorista")),
  };
  const report = reports[channel];
  const inboxFilters = { q: typeof q === "string" ? q.slice(0, 80) : "", doc: ["sin", "externo", "interno", "anulado"].includes(String(comprobante)) ? String(comprobante) : "", cobro: ["cobrada", "parcial", "pendiente"].includes(String(cobro)) ? String(cobro) : "" };
  const inbox = await billingInbox(db, report.rows.filter((r) => r.kind === "venta"), inboxFilters);
  const billing = new Map<string, number>();
  for (const row of report.rows) billing.set(row.day, (billing.get(row.day) ?? 0) + row.revenueMinor);
  const reportQuery = new URLSearchParams({ ...(period.from ? { desde: period.from } : {}), ...(period.to ? { hasta: period.to } : {}), ...(!filtered ? { todo: "1" } : {}) });
  const periodQuery = !filtered ? new URLSearchParams({ mes: "todo" })
    : typeof selectedMonth === "string" ? new URLSearchParams({ mes: selectedMonth }) : reportQuery;
  const channelQuery = channel === "todos" ? "" : `&canal=${channel}`;

  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Facturación</h1>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">
        Consultá las ventas, los cobros, los saldos pendientes y los gastos del negocio. Registrá ventas y gastos en Contabilidad.
      </p>
      <nav aria-label="Ventas y stock" className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link href="/admin/ventas" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Registrar ventas</Link>
        <Link href="/admin/ventas/movimientos" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Movimientos de stock</Link>
        <Link href="#por-cobrar" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Por cobrar</Link>
        <Link href="/admin/ventas#entregas" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Entregas agendadas{scheduled.length > 0 && ` (${scheduled.length})`}</Link>
        <Link href="#gastos" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Gastos</Link>
        <Link href="#publicidad" className="rounded-full border border-ink/30 bg-white px-4 py-1.5 hover:border-emerald">Publicidad</Link>
      </nav>
      <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-4">
        <form action="/admin/facturacion" className="flex flex-wrap items-end gap-3" aria-label="Filtrar facturación por mes">
          {channel !== "todos" && <input type="hidden" name="canal" value={channel} />}
          <label className="grid gap-1 text-sm font-semibold">Mes
            <select name="mes" key={months.includes(String(selectedMonth)) ? String(selectedMonth) : currentMonth} defaultValue={months.includes(String(selectedMonth)) ? String(selectedMonth) : currentMonth} className="min-h-11 rounded-md border border-ink/40 bg-white px-3">
              {months.map((month) => <option key={month} value={month}>{monthLabel.format(new Date(`${month}-01T00:00:00Z`))}</option>)}
            </select>
          </label>
          <button type="submit" className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper">Ver mes</button>
        </form>
        <form action="/admin/facturacion" key={`${period.from ?? ""}/${period.to ?? ""}`} className="flex flex-wrap items-end gap-3" aria-label="Filtrar facturación por fecha">
          {channel !== "todos" && <input type="hidden" name="canal" value={channel} />}
          <label className="grid gap-1 text-sm font-semibold">Desde
            <input type="date" name="desde" defaultValue={period.from ?? ""} className="min-h-11 rounded-md border border-ink/40 bg-white px-3" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Hasta
            <input type="date" name="hasta" defaultValue={period.to ?? ""} className="min-h-11 rounded-md border border-ink/40 bg-white px-3" />
          </label>
          <button type="submit" className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper">Ver período</button>
        </form>
        {(filtered || error) && <Link href={`/admin/facturacion?mes=todo${channelQuery}`} className="inline-flex min-h-11 items-center px-2 text-sm underline">Ver todo</Link>}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-vermilion">{error} Se muestra el historial completo.</p>}
      <section id="comprobantes" className="mt-6 scroll-mt-24 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="h-comprobantes" data-testid="bandeja-comprobantes">
        <h2 id="h-comprobantes" className="text-lg font-semibold">Bandeja de comprobantes</h2>
        <p className="mt-1 text-xs text-ink/75">Una fila por venta del período. El comprobante documenta la venta; el cobro es aparte (registrar un comprobante no suma ingresos). Sin integración fiscal: no se emiten facturas desde acá.</p>
        <form action="/admin/facturacion#comprobantes" className="mt-3 flex flex-wrap items-end gap-3" aria-label="Buscar y filtrar comprobantes">
          {typeof selectedMonth === "string" && <input type="hidden" name="mes" value={selectedMonth} />}
          {selectedMonth === undefined && period.from && <input type="hidden" name="desde" value={period.from} />}
          {selectedMonth === undefined && period.to && <input type="hidden" name="hasta" value={period.to} />}
          {channel !== "todos" && <input type="hidden" name="canal" value={channel} />}
          <label className="grid gap-1 text-sm font-semibold">Buscar cliente, venta o número
            <input type="search" name="q" defaultValue={inboxFilters.q} className="min-h-11 w-64 rounded-md border border-ink/40 bg-white px-3 font-normal" />
          </label>
          <label className="grid gap-1 text-sm font-semibold">Comprobante
            <select name="comprobante" defaultValue={inboxFilters.doc} className="min-h-11 rounded-md border border-ink/40 bg-white px-2 font-normal">
              <option value="">Todos</option><option value="sin">Sin comprobante</option><option value="externo">Emitido por otro medio</option><option value="interno">Documento interno</option><option value="anulado">Anulado (sin vigente)</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">Cobro
            <select name="cobro" defaultValue={inboxFilters.cobro} className="min-h-11 rounded-md border border-ink/40 bg-white px-2 font-normal">
              <option value="">Todos</option><option value="cobrada">Cobrada</option><option value="parcial">Cobro parcial</option><option value="pendiente">Pendiente</option>
            </select>
          </label>
          <button type="submit" className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper">Filtrar</button>
        </form>
        {inbox.length === 0 ? <p className="mt-3 text-sm text-ink/75">No hay ventas con esos filtros en el período.</p> : <div className="relative mt-3 overflow-x-auto"><table className="w-full min-w-[960px] text-sm">
          <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Fecha</th><th>Cliente</th><th>Venta</th><th className="text-right">Importe</th><th className="pl-3">Moneda</th><th className="pl-3">Comprobante</th><th className="pl-3">Cobro</th><th className="pl-3"><span className="sr-only">Acción</span></th></tr></thead>
          <tbody className="divide-y divide-ink/10">{inbox.map((r) => <tr key={r.id}>
            <td className="py-2">{(r.soldOn ?? new Date(r.at).toISOString().slice(0, 10)).split("-").reverse().join("/")}</td>
            <td className="max-w-[220px] truncate" title={r.customer}>{r.customer || "—"}</td>
            <td><Link href={`/admin/ventas/${r.id}#comprobante`} className="font-semibold underline">{r.id}</Link></td>
            <td className="text-right tabular-nums">{formatARS(r.totalMinor)}</td>
            <td className="pl-3">{r.currency}</td>
            <td className="pl-3">{r.document ? <>{r.document.origin === "interno" ? "Interno" : r.document.docType} {r.document.number}</> : r.docState === "anulado" ? <span className="text-vermilion">Anulado</span> : <span className="text-ink/60">Sin comprobante</span>}</td>
            <td className="pl-3">{r.cobro === "cobrada" ? <span className="text-emerald">Cobrada</span> : r.cobro === "parcial" ? <>Parcial · falta {formatARS(r.pendingMinor)}</> : <span className="text-vermilion">Pendiente{r.pendingMinor ? ` · ${formatARS(r.pendingMinor)}` : ""}</span>}</td>
            <td className="py-1 pl-3">{r.cobro !== "cobrada" && r.pendingMinor > 0 && (r.inquiryId
              ? <Link href={`/admin/pedidos/${r.inquiryId}#admin-pago`} className="text-xs font-semibold text-emerald underline">Cobrar en el pedido</Link>
              : <QuickCollect saleId={r.id} pendingMinor={r.pendingMinor} partial={r.cobro === "parcial"} />)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <section className="mt-6" aria-labelledby="resumen-facturacion">
        <h2 id="resumen-facturacion" className="text-lg font-semibold">{filtered ? "Resumen del período" : "Resumen histórico"}</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {channels.map(({ value, label }) => {
            const { billedMinor, collectedMinor, outstandingMinor } = reports[value].totals;
            return <article key={value} data-testid={`facturacion-resumen-${value}`} className="min-w-0 rounded-xl border border-ink/15 bg-white p-4">
              <h3 className="font-semibold">{value === "todos" ? "Facturación total" : `Facturación ${label.toLowerCase()}`}</h3>
              <dl className="mt-2 space-y-2 text-sm">
                <div><dt className="text-ink/75">Facturado</dt><dd className="break-words text-2xl font-bold tabular-nums" data-testid="facturado">{formatARS(billedMinor)}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-3"><dt>Cobrado</dt><dd className="font-semibold tabular-nums" data-testid="cobrado">{formatARS(collectedMinor)}</dd></div>
                <div className="flex flex-wrap justify-between gap-x-3"><dt>Por cobrar</dt><dd className="font-semibold tabular-nums" data-testid="saldo">{formatARS(outstandingMinor)}</dd></div>
              </dl>
            </article>;
          })}
        </div>
        <p className="mt-2 text-xs text-ink/75">«Cobrado» muestra los pagos confirmados de las ventas de estas fechas. El envío mayorista se suma a la facturación cuando está cotizado.</p>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-lg border border-ink/15 bg-white px-4 py-3 text-sm">
          <span>Gastos por pagar · todos los meses</span>
          <b className="tabular-nums" data-testid="facturacion-gastos-por-pagar">{formatARS(overview.pendingSpent)}</b>
          <Link href="/admin/contabilidad#por-pagar" className="font-semibold underline">Ver gastos pendientes</Link>
        </div>
      </section>
      <h2 className="mt-6 text-lg font-semibold">Detalle de facturación</h2>
      <nav aria-label="Canal de facturación" className="mt-2 flex flex-wrap gap-2">
        {channels.map(({ value, label }) => {
          const query = new URLSearchParams(periodQuery);
          if (value !== "todos") query.set("canal", value);
          return <Link key={value} href={`/admin/facturacion?${query}`} prefetch={false} aria-current={channel === value ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-semibold ${channel === value ? "border-emerald bg-emerald text-paper" : "border-ink/30 bg-white hover:border-emerald"}`}>{label}</Link>;
        })}
      </nav>
      <section className="mt-3 rounded-lg border border-ink/15 bg-white p-4">
        <AdminAccountingSummary report={report} showBillingAmounts={false} />
        {report.totals.lostCostMinor > 0 && <p className="mt-3 rounded bg-vermilion/10 p-3 text-sm font-semibold" data-testid="perdidas-periodo">Pérdidas de paquetes del período: {formatARS(report.totals.lostCostMinor)}. Ya están descontadas de la ganancia; no son un nuevo pago.</p>}
        <p className="mt-3 text-xs text-ink/75">Los pedidos mayoristas se suman al guardar el total acordado. La seña y el saldo se muestran en «Cobrado» cuando confirmás los pagos.</p>
        <p className="mt-2 text-sm"><Link href={`/admin/costos?${reportQuery}`} className="font-semibold underline">Ver ganancia y comisiones de todos los canales</Link></p>
      </section>
      {overview.pending > 0 && <p className="mt-2 text-sm text-ink/75">{overview.pending} ventas con tarjeta tienen el importe recibido pendiente.</p>}
      <AdminReceivables report={report} reservations={reserved} filtered={filtered} />
      <AdminSpending report={spending} period={period} pendingExpenses={overview.pendingExpenses} />
      {wholesaleCash && <section className="mt-6 rounded-lg border border-ink/15 bg-white p-4" aria-labelledby="cobros-mayoristas">
        <h2 id="cobros-mayoristas" className="font-semibold">Ingresos mayoristas por fecha de cobro</h2>
        <p className="mt-2 text-xl font-bold" data-testid="mayorista-ingresos-periodo">{formatARS(wholesaleCash.totalMinor)}</p>
        <p className="mt-1 text-xs text-ink/75">Incluye señas y saldos confirmados en estas fechas, aunque el pedido sea anterior. Son ingresos brutos; los excedentes quedan a revisar. No se suman otra vez a lo vendido.</p>
        {wholesaleCash.rows.length === 0 ? <p className="mt-3 text-sm text-ink/75">Sin ingresos mayoristas en estas fechas.</p> : <Sheet label="Ingresos mayoristas" head={["Pedido", "Tipo", "Fecha", "Importe", "En pesos"]}><tbody>
          {wholesaleCash.rows.map((payment) => <tr key={payment.id}>
            <th scope="row"><Link href={`/admin/pedidos/${payment.reference}`} className="font-semibold underline">{payment.reference}</Link></th>
            <td data-label="Tipo" data-text="">{payment.kind === "sena" ? "Seña" : payment.kind === "saldo" ? "Saldo" : "Pago"}</td>
            <td data-label="Fecha">{new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(payment.paidAt)}</td>
            <td data-label="Importe"><strong>{payment.currency === "USD" && payment.amountUsdMinor !== null ? formatUSD(payment.amountUsdMinor) : formatARS(payment.amountMinor)}</strong></td>
            <td data-label="En pesos">{formatARS(payment.amountMinor)}</td>
          </tr>)}
        </tbody></Sheet>}
      </section>}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <AccountingChart title="Facturación por día" rows={[...billing].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) => ({ day, total }))} money from={period.from} to={period.to} empty="No hay facturación en estas fechas." />
        <AccountingChart title="Visitas por día" rows={overview.visits} from={period.from} to={period.to} empty="Todavía no hay visitas medidas en estas fechas." />
      </div>
      <p className="mt-2 text-xs text-ink/70">Visitas estimadas: se cuenta una vez por navegador por día, desde que se habilita la medición.</p>
      {channel === "mayorista" && (
        <section className="mt-6 rounded-lg border border-ink/15 bg-white p-4" aria-labelledby="facturacion-mayorista">
          <h2 id="facturacion-mayorista" className="font-semibold">Pedidos mayoristas del período</h2>
          {report.rows.length === 0 ? <p className="mt-2 text-sm text-ink/75">No hay pedidos mayoristas con importe acordado en estas fechas.</p> : (
            <Sheet label="Pedidos mayoristas del período" head={["Pedido", "Cliente", "Fecha", "Total", "Cobrado"]}><tbody>
              {report.rows.map((row) => <tr key={row.ref}>
                <th scope="row"><Link href={row.wholesale ? `/admin/pedidos/${row.wholesale.reference}` : `/admin/ventas/${row.ref}`} className="font-semibold underline">{row.wholesale?.reference ?? row.ref}</Link></th>
                <td data-label="Cliente" data-text="wide">{row.label}</td><td data-label="Fecha">{row.day.split("-").reverse().join("/")}</td>
                <td data-label="Total"><strong>{formatARS(row.revenueMinor)}</strong></td><td data-label="Cobrado">{formatARS(row.collectedMinor ?? 0)}</td>
              </tr>)}
            </tbody></Sheet>
          )}
        </section>
      )}
    </div>
  );
}
