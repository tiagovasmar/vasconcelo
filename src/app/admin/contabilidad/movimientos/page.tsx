import "./movimientos.css";
import { ManualExpenseForm } from "@/components/manual-expense-form";
import Link from "next/link";
import { AdminForm } from "@/components/admin-form";
import { ExpenseTemplates } from "@/components/expense-templates";
import { getDb } from "@/db/client";
import { accountingAccounts } from "@/db/schema";
import { allMovements, CATEGORY_LABEL, filterMovements, ORIGIN_LABEL, totalsByCurrency, type Movement } from "@/features/contabilidad/ledger";
import { currentAccountingMonth, parseAccountingPeriod } from "@/features/contabilidad/period";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
type Search = { mes?: string; desde?: string; hasta?: string; cuenta?: string; moneda?: string; categoria?: string; origen?: string; q?: string; gasto?: string; transferencia?: string };
const money = (m: number, cur: string) => (cur === "USD" ? formatUSD(m) : formatARS(m));
const sel = "min-h-11 rounded-md border border-ink/40 bg-white px-2 font-normal";

function periodFrom(s: Search) {
  const { month } = currentAccountingMonth();
  const mes = s.mes ?? (s.desde || s.hasta ? undefined : month);
  if (mes === "todo") return { ...parseAccountingPeriod(undefined, undefined), mes };
  if (mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    const to = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return { ...parseAccountingPeriod(`${mes}-01`, to), mes };
  }
  return { ...parseAccountingPeriod(s.desde, s.hasta), mes: undefined };
}

/** Movimientos de caja con filtros, totales por moneda y exportación CSV de exactamente la misma lista. */
export default async function Movimientos({ searchParams }: { searchParams: Promise<Search> }) {
  await requireAdmin("/admin/contabilidad/movimientos");
  const s = await searchParams;
  const { period, error, mes } = periodFrom(s);
  const db = getDb();
  const [all, accounts] = await Promise.all([allMovements(db), db.select().from(accountingAccounts).orderBy(accountingAccounts.sort)]);
  const q = s.q ?? (s.gasto ? `gasto:${s.gasto}` : s.transferencia ? `transferencia:${s.transferencia}` : "");
  const filters = { ...period, account: s.cuenta ?? "", currency: s.moneda ?? "", category: s.categoria ?? "", origin: s.origen ?? "", q };
  const list = filterMovements(all, filters);
  const totals = totalsByCurrency(list);
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const query = new URLSearchParams(Object.entries({ mes: mes ?? "", desde: mes ? "" : period.from ?? "", hasta: mes ? "" : period.to ?? "", cuenta: filters.account, moneda: filters.currency, categoria: filters.category, origen: filters.origin, q }).filter(([, v]) => v));
  const transfers = list.filter((m) => m.transfer && m.id.endsWith(":sale"));
  const { month } = currentAccountingMonth();
  const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="cash-page mx-auto max-w-[1680px] px-3 py-5 sm:px-6">
      <p className="eyebrow text-emerald">Contabilidad</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Movimientos</h1>
      <p className="hidden md:block mt-2 max-w-3xl text-sm text-ink/75">Por fecha de cobro o pago. Las transferencias propias se muestran aparte del resultado.</p>
      <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold"><Link href="/admin/contabilidad" className="underline">Resumen de contabilidad</Link><Link href="/admin/contabilidad/tarjetas" className="underline">Conciliación de tarjeta</Link><a href="#registrar" className="underline">Registrar gasto o transferencia</a></nav>

      <div className="cash-tools">
        <details open={Boolean(error || filters.account || filters.currency || filters.category || filters.origin || q) || undefined}>
          <summary>Filtros · {mes==="todo"?"Todo el historial":mes?monthLabel.format(new Date(mes+"-01T00:00:00Z")):"Por fecha"}</summary>
          <form action="/admin/contabilidad/movimientos" className="cash-filters" aria-label="Filtrar movimientos">
        <label className="grid gap-1 text-sm font-semibold">Mes
          <select name="mes" defaultValue={mes ?? ""} className={sel}><option value="">Por fechas →</option><option value="todo">Todo</option>{months.map((m) => <option key={m} value={m}>{monthLabel.format(new Date(`${m}-01T00:00:00Z`))}</option>)}</select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Desde<input type="date" name="desde" defaultValue={mes ? "" : period.from ?? ""} className={sel} /></label>
        <label className="grid gap-1 text-sm font-semibold">Hasta<input type="date" name="hasta" defaultValue={mes ? "" : period.to ?? ""} className={sel} /></label>
        <label className="grid gap-1 text-sm font-semibold">Cuenta<select name="cuenta" defaultValue={filters.account} className={sel}><option value="">Todas</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">Moneda<select name="moneda" defaultValue={filters.currency} className={sel}><option value="">ARS y USD</option><option value="ARS">ARS</option><option value="USD">USD</option></select></label>
        <label className="grid gap-1 text-sm font-semibold">Categoría<select name="categoria" defaultValue={filters.category} className={sel}><option value="">Todas</option>{Object.entries(CATEGORY_LABEL).filter(([k]) => k !== "saldo_inicial").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">Origen<select name="origen" defaultValue={filters.origin} className={sel}><option value="">Todos</option>{Object.entries(ORIGIN_LABEL).filter(([k]) => k !== "saldo_inicial").map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-semibold">Buscar<input type="search" name="q" defaultValue={q} className={`${sel} w-44`} /></label>
        <button type="submit" className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper">Filtrar</button>

          </form>
        </details>
        <a href={`/api/admin/contabilidad/movimientos?${query}`} className="inline-flex min-h-11 items-center rounded-lg border border-ink px-4 text-sm font-semibold" data-testid="exportar-csv">Exportar CSV ({list.length})</a>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-vermilion">{error}</p>}

      <div className="mt-4 grid gap-3 md:grid-cols-2" data-testid="totales-movimientos">
        {(["ARS", "USD"] as const).map((cur) => <article key={cur} className="rounded-xl border border-ink/15 bg-white p-4 text-sm">
          <h2 className="font-semibold">{cur === "ARS" ? "Pesos (ARS)" : "Dólares (USD)"} · {totals[cur].count} movimientos</h2>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            <dt>Ingresos</dt><dd className="text-right font-semibold tabular-nums text-emerald" data-testid={`ingresos-${cur}`}>{money(totals[cur].income, cur)}</dd>
            <dt>Egresos</dt><dd className="text-right font-semibold tabular-nums text-vermilion" data-testid={`egresos-${cur}`}>{`${totals[cur].expense?"−":""}${money(totals[cur].expense, cur)}`}</dd>
            <dt>Transferencias propias</dt><dd className="text-right tabular-nums">{money(totals[cur].transfersIn - totals[cur].transfersOut, cur)}</dd>
            <dt className="font-semibold">Neto</dt><dd className="text-right font-bold tabular-nums" data-testid={`neto-${cur}`}>{money(totals[cur].net, cur)}</dd>
          </dl>
        </article>)}
      </div>

      <div className="cash-sheet" tabIndex={0} role="region" aria-label="Planilla de movimientos">
        <table data-testid="tabla-movimientos">
          <thead><tr>{["#","Fecha","Concepto","Importe","Categoría","Cuenta","Origen"].map(h=><th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{list.map((m:Movement,i)=>{
            const flow=m.transfer || m.origin==="saldo_inicial" ? "neutral" : m.amountMinor<0?"out":"in";
            return <tr key={m.id} data-flow={flow}>
              <td>{i+1}</td>
              <td><time dateTime={m.day}>{m.day.split("-").reverse().join("/")}</time></td>
              <td><Link href={m.href}>{m.concept}</Link><small>{CATEGORY_LABEL[m.category] ?? m.category} · {accountName.get(m.accountId) ?? m.accountId} · {ORIGIN_LABEL[m.origin]}</small></td>
              <td>{m.amountMinor<0?"−":m.amountMinor>0?"+":""}<span className="sr-only">{m.currency==="ARS"?"ARS ":""}</span>{money(Math.abs(m.amountMinor),m.currency)}</td>
              <td>{CATEGORY_LABEL[m.category] ?? m.category}</td>
              <td>{accountName.get(m.accountId) ?? m.accountId}</td>
              <td><Link href={m.href} className="underline">{ORIGIN_LABEL[m.origin]} ↗</Link></td>
            </tr>
          })}
          {!list.length && <tr><td colSpan={7}>No hay movimientos con esos filtros.</td></tr>}</tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink/70">Ventas anteriores sin cobros cargados: entran por su total el día de la venta (tarjeta: lo recibido). La cuenta de un registro anterior se deduce de su medio de pago. El CSV exporta esta misma lista con estos mismos totales.</p>

      {transfers.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold underline">Anular una transferencia</summary>
        {transfers.map((t) => { const id = t.id.split(":")[1]; return <div key={t.id} className="mt-2 rounded-lg border border-ink/15 bg-white p-3"><p>{t.day.split("-").reverse().join("/")} · {t.concept} · {money(-t.amountMinor, t.currency)} ({id})</p>
          <AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "void_transfer", transferId: id }} idempotent={false} compact submit="Anular" ok="Transferencia anulada." fields={[{ name: "reason", label: "Motivo", required: true }]} /></div>; })}
      </details>}

      <ExpenseTemplates db={db} accounts={accounts} />

      <section id="registrar" className="mt-8 grid scroll-mt-24 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-ink/15 bg-white p-4">
          <h2 className="text-lg font-semibold">Registrar gasto manual</h2>
          <p className="mt-1 text-xs text-ink/75">Sale de la cuenta elegida en su fecha. Si todavía no lo pagaste, marcalo como pendiente: queda en «por pagar».</p>
          <div className="mt-3"><ManualExpenseForm accounts={accounts} /></div>
        </div>
        <div className="rounded-xl border border-ink/15 bg-white p-4">
          <h2 className="text-lg font-semibold">Transferencia entre cuentas propias</h2>
          <p className="mt-1 text-xs text-ink/75">No es ganancia ni gasto: solo pasa dinero de una cuenta a otra. Si las monedas son distintas, indicá cuánto entró en destino.</p>
          <div className="mt-3"><AdminForm endpoint="/api/admin/contabilidad/movimientos" fixed={{ action: "transfer" }} submit="Registrar transferencia" ok="Transferencia registrada." testId="form-transferencia" fields={[
            { name: "occurredAt", label: "Fecha", type: "date", required: true },
            { name: "fromAccountId", label: "Desde", type: "select", required: true, options: accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.name}` })) },
            { name: "toAccountId", label: "Hacia", type: "select", required: true, defaultValue: accounts.find((a) => a.id === "caja-ars")?.id, options: accounts.filter((a) => a.active).map((a) => ({ value: a.id, label: `${a.name}` })) },
            { name: "amountFromMinor", label: "Importe que sale", type: "pesos", currencyFrom: "fromAccountId", currencyMap: Object.fromEntries(accounts.map((a) => [a.id, a.currency])), required: true, help: "En la moneda de la cuenta de origen." },
            { name: "amountToMinor", label: "Importe que entra (solo si cambia la moneda)", type: "pesos", currencyFrom: "toAccountId", currencyMap: Object.fromEntries(accounts.map((a) => [a.id, a.currency])), optional: true },
            { name: "note", label: "Nota (opcional)", type: "textarea", optional: true, maxLength: 300 },
          ]} /></div>
        </div>
      </section>
    </div>
  );
}
