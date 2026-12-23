import Link from "next/link";
import { AdminForm } from "@/components/admin-form";
import type { Db } from "@/db/client";
import { accountBalances, allMovements, filterMovements, totalsByCurrency } from "@/features/contabilidad/ledger";
import type { AccountingPeriod } from "@/features/contabilidad/period";
import { reservedSalesToCollect } from "@/features/contabilidad/service";
import { profitReport } from "@/features/costos/service";
import { formatUSD, RATE_SCALE } from "@/features/fx/convert";
import { getEffectiveRate } from "@/features/fx/service";
import { formatARS } from "@/lib/format";

const when = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
const money = (m: number, cur: string) => (cur === "USD" ? formatUSD(m) : formatARS(m));
const card = "rounded-xl border border-ink/15 bg-white p-4";

/**
 * Resumen contable: saldos por cuenta y moneda, ingresos y egresos del período, por cobrar, por pagar y margen.
 * ARS y USD nunca se suman entre sí salvo en el total convertido, que dice con qué cotización y de qué fecha.
 */
export async function AccountingLedgerSummary({ db, period, pendingSpent, pendingCount }: { db: Db; period: AccountingPeriod; pendingSpent: number; pendingCount: number }) {
  const [all, report, receivablesAll, reserved, rate] = await Promise.all([allMovements(db), profitReport(db, period), profitReport(db, {}), reservedSalesToCollect(db), getEffectiveRate(db)]);
  const balances = await accountBalances(db, all, period.to);
  const totals = totalsByCurrency(filterMovements(all, period));
  const sales = report.rows.filter((r) => r.kind !== "perdida");
  const known = sales.filter((r) => !r.costPending && r.profitMinor !== null);
  const pendingCost = sales.filter((r) => r.costPending);
  const knownRevenue = known.reduce((n, r) => n + r.revenueMinor, 0);
  const knownProfit = known.reduce((n, r) => n + (r.profitMinor ?? 0), 0);
  const receivable = receivablesAll.totals.outstandingMinor;
  const reservedTotal = reserved.reduce((n, r) => n + r.totalMinor, 0);
  const usdNet = totals.USD.income - totals.USD.expense;
  const arsNet = totals.ARS.income - totals.ARS.expense;
  const converted = rate.rate10k ? arsNet + Math.round(usdNet * rate.rate10k / RATE_SCALE) : null;
  const balanceBy = (cur: "ARS" | "USD") => balances.filter((b) => b.currency === cur);

  return <section className="mt-4 grid gap-4" aria-labelledby="h-libro" data-testid="resumen-contable">
    <h2 id="h-libro" className="sr-only">Saldos, ingresos y egresos</h2>
    <div className="grid gap-4 lg:grid-cols-2">
      {(["ARS", "USD"] as const).map((cur) => <article key={cur} className={card} data-testid={`saldos-${cur}`}>
        <h3 className="font-semibold">Saldos por cuenta · {cur}{period.to ? ` al ${period.to.split("-").reverse().join("/")}` : ""}</h3>
        <ul className="mt-2 divide-y divide-ink/10 text-sm">{balanceBy(cur).map((b) => <li key={b.id} className="flex flex-wrap justify-between gap-2 py-1.5">
          <Link href={`/admin/contabilidad/movimientos?cuenta=${b.id}&mes=todo`} className="underline">{b.name}</Link>
          <b className={`tabular-nums ${b.balanceMinor < 0 ? "text-vermilion" : ""}`} data-testid={`saldo-${b.id}`}>{money(b.balanceMinor, cur)}</b>
        </li>)}</ul>
        <p className="mt-2 text-right text-sm">Total {cur}: <b className="tabular-nums">{money(balanceBy(cur).reduce((n, b) => n + b.balanceMinor, 0), cur)}</b></p>
      </article>)}
    </div>
    <p className="-mt-2 text-xs text-ink/70">Saldo = saldo inicial cargado (si lo hay) + movimientos registrados. Sin saldo inicial, muestra lo movido desde que hay registros. Un saldo negativo en la tarjeta de crédito es lo que se debe.</p>

    <div className="grid gap-4 lg:grid-cols-3">
      <article className={card} data-testid="resultado-caja">
        <h3 className="font-semibold">Ingresos y egresos del período</h3>
        {(["ARS", "USD"] as const).map((cur) => <dl key={cur} className="mt-2 grid grid-cols-2 gap-x-3 text-sm">
          <dt className="col-span-2 text-xs font-semibold text-ink/70">{cur}</dt>
          <dt>Ingresos</dt><dd className="text-right tabular-nums text-emerald" data-testid={`periodo-ingresos-${cur}`}>{money(totals[cur].income, cur)}</dd>
          <dt>Egresos</dt><dd className="text-right tabular-nums text-vermilion" data-testid={`periodo-egresos-${cur}`}>{`−${money(totals[cur].expense, cur)}`}</dd>
          <dt className="font-semibold">Resultado de caja</dt><dd className="text-right font-semibold tabular-nums">{money(totals[cur].income - totals[cur].expense, cur)}</dd>
        </dl>)}
        <p className="mt-2 border-t border-ink/10 pt-2 text-xs text-ink/75">{converted === null ? "Sin cotización utilizable: no se muestra un total convertido." : <>Total convertido a pesos: <b>{formatARS(converted)}</b>, con dólar blue venta {(rate.rate10k! / RATE_SCALE).toLocaleString("es-AR")} del {rate.asOf ? when.format(rate.asOf) : "—"} ({rate.mode === "manual" ? "valor manual" : "automático"}). Los cobros en USD guardan su propia cotización histórica.</>}</p>
        <p className="mt-1 text-xs text-ink/70">Las transferencias entre cuentas propias no cuentan acá.</p>
      </article>
      <article className={card}>
        <h3 className="font-semibold">Por cobrar y por pagar (a hoy)</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          <dt>Por cobrar de ventas y pedidos</dt><dd className="text-right font-semibold tabular-nums" data-testid="por-cobrar">{formatARS(receivable)}</dd>
          <dt>Ventas agendadas sin entregar</dt><dd className="text-right tabular-nums">{formatARS(reservedTotal)}</dd>
          <dt>Gastos por pagar ({pendingCount})</dt><dd className="text-right font-semibold tabular-nums" data-testid="por-pagar">{formatARS(pendingSpent)}</dd>
        </dl>
        <p className="mt-2 text-xs text-ink/70">Una seña cobrada entra a caja y baja lo que debe el cliente. Los saldos con proveedores de cada compra se ven en <Link href="/admin/compras" className="underline">Compras</Link>.</p>
        <div className="mt-2 flex flex-wrap gap-3 text-sm"><Link href="/admin/facturacion#por-cobrar" className="underline">Ver por cobrar</Link><a href="#por-pagar" className="underline">Ver por pagar</a></div>
      </article>
      <article className={card} data-testid="margen">
        <h3 className="font-semibold">Margen según el costo de cada producto</h3>
        {known.length ? <p className="mt-2 text-2xl font-bold tabular-nums">{Math.round((knownProfit / Math.max(1, knownRevenue)) * 1000) / 10}%</p> : <p className="mt-2 text-sm">Sin ventas con costo completo en el período.</p>}
        <p className="text-sm">Quedan {formatARS(knownProfit)} de {formatARS(knownRevenue)} vendidos, descontando su costo ({known.length} {known.length === 1 ? "venta" : "ventas"} con costo completo).</p>
        {pendingCost.length > 0 && <p className="mt-2 rounded bg-gold/20 p-2 text-sm font-semibold" data-testid="costo-pendiente">Costo pendiente en {pendingCost.length} {pendingCost.length === 1 ? "venta" : "ventas"} ({formatARS(pendingCost.reduce((n, r) => n + r.revenueMinor, 0))} vendidos): quedan fuera del margen hasta cargar su costo. No se usa cero.</p>}
        <p className="mt-2 text-xs text-ink/70">Incluye: costo de mercadería aplicado a cada venta (compra, envío e impuestos prorrateados cuando están cargados) y comisiones. No incluye gastos generales, publicidad ni otros gastos del período.</p>
      </article>
    </div>
    <details className={`${card} text-sm`}><summary className="cursor-pointer font-semibold">Saldos iniciales de las cuentas</summary>
      <p className="mt-2 text-xs text-ink/75">Opcional. Sirve para que el saldo de cada cuenta coincida con el banco o la caja real a una fecha.</p>
      <div className="mt-2 grid gap-3 md:grid-cols-2">{balances.map((b) => <div key={b.id} className="rounded-lg border border-ink/15 p-3"><p className="font-semibold">{b.name}</p><p className="text-xs text-ink/70">Actual: {money(b.openingMinor, b.currency)}{b.openingAt ? ` desde ${when.format(b.openingAt)}` : " (sin cargar)"}</p>
        <AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "opening", accountId: b.id }} idempotent={false} compact submit="Guardar" ok="Saldo inicial guardado." fields={[{ name: "openingMinor", label: `Saldo (${b.currency})`, type: "pesos", currency: b.currency, required: true }, { name: "openingAt", label: "Fecha", type: "date", required: true }]} />
      </div>)}</div>
    </details>
  </section>;
}
