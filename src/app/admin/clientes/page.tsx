import Link from "next/link";
import { AdminCustomerEditor } from "@/components/admin-customer-editor";
import { AdminCustomerHistoryImport } from "@/components/admin-customer-history-import";
import { getDb } from "@/db/client";
import { listCustomers, wholesaleOrdersWithoutCustomer } from "@/features/customers/service";
import { customerDebts } from "@/features/customers/deuda";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; eliminados?: string; deuda?: string }> }) {
  await requireAdmin("/admin/clientes");
  const { q, eliminados, deuda } = await searchParams;
  const onlyDebt = deuda === "1";
  const archived = eliminados === "1";
  const db = getDb();
  const [rows, previousOrders, debtInfo] = await Promise.all([listCustomers(db, typeof q === "string" ? q : "", { archived, limit: 500 }), archived ? [] : wholesaleOrdersWithoutCustomer(db), customerDebts(db)]);
  const debtBy = new Map(debtInfo.debts.map((d) => [d.customerId, d]));
  const owes = (ars: number, usd: number) => [ars > 0 || usd === 0 ? formatARS(ars) : null, usd > 0 ? formatUSD(usd) : null].filter(Boolean).join(" · ");
  const ddmm = (day: string) => day.split("-").reverse().join("/");
  const search = typeof q === "string" ? q : "";
  const byId = new Map(rows.map((c) => [c.id, c]));
  // «Solo los que deben» sale de las deudas, no del listado: así no se pierde ninguno.
  const people = (onlyDebt && !archived ? debtInfo.debts.map((d) => ({ id: d.customerId, name: d.name, phone: d.phone, email: byId.get(d.customerId)?.email ?? null })) : rows)
    .map((c) => ({ ...c, debt: debtBy.get(c.id), bought: debtInfo.purchases.get(c.id) }))
    .sort((a, b) => (b.debt?.arsEquivalent ?? 0) - (a.debt?.arsEquivalent ?? 0) || (b.bought?.lastDay ?? "").localeCompare(a.bought?.lastDay ?? ""));
  const cols = "lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center lg:gap-4";
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-3xl font-semibold">{archived ? "Perfiles eliminados" : "Clientes"}</h1>
      <Link href={archived ? "/admin/clientes" : "/admin/clientes?eliminados=1"} className="inline-flex min-h-11 items-center text-sm font-semibold underline">{archived ? "Ver perfiles activos" : "Ver perfiles eliminados"}</Link></div>
    {!archived && <div className="mt-2 text-sm" data-testid="clientes-deuda-resumen">
      {debtInfo.totals.customers === 0 ? <p className="text-emerald">Ningún cliente con perfil tiene saldo pendiente.</p>
        : <p>Te deben <b className="tabular-nums text-vermilion">{owes(debtInfo.totals.ars, debtInfo.totals.usd)}</b> entre {debtInfo.totals.customers} {debtInfo.totals.customers === 1 ? "cliente" : "clientes"}.</p>}
      {debtInfo.unassigned.count > 0 && <p className="mt-1 text-ink/75" data-testid="deuda-sin-cliente">Además hay {owes(debtInfo.unassigned.ars, debtInfo.unassigned.usd)} en {debtInfo.unassigned.count} {debtInfo.unassigned.count === 1 ? "operación" : "operaciones"} sin cliente asignado. <Link href="/admin/ventas/todas#h-a-cobrar" className="underline">Ver «A cobrar»</Link></p>}
    </div>}
    <form className="mt-3 flex flex-wrap gap-2">{archived && <input type="hidden" name="eliminados" value="1" />}<input name="q" aria-label="Buscar clientes" type="search" defaultValue={search} placeholder="Nombre, teléfono o correo" className="min-h-11 min-w-0 flex-1 basis-full rounded sm:basis-0 border border-ink/30 bg-white px-3" /><button className="rounded bg-ink px-4 font-semibold text-white">Buscar</button>
      {!archived && (debtInfo.totals.customers > 0 || onlyDebt) && <Link href={onlyDebt ? "/admin/clientes" : "/admin/clientes?deuda=1"} className="inline-flex min-h-11 items-center rounded border border-ink/30 bg-white px-4 text-sm font-semibold">{onlyDebt ? "Ver todos" : "Solo los que deben"}</Link>}</form>
    <div className="mt-3 rounded-xl border border-ink/15 bg-white px-4">
      <div aria-hidden="true" className={`hidden border-b border-ink/15 py-2 text-xs font-semibold text-ink/70 ${cols}`}><span>Cliente</span><span className="text-right">Te debe</span><span className="text-right">Te compró</span><span className="text-right">Última compra</span><span className="w-28" /></div>
      <ul className="divide-y divide-ink/10" data-testid={onlyDebt ? "clientes-que-deben" : "clientes"}>{people.map((c) => <li key={c.id} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 py-2.5 text-sm ${cols}`}>
        <div className="min-w-0"><Link href={`/admin/clientes/${c.id}`} className="text-base font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-emerald">{c.name}</Link>
          {(c.phone || c.email) && <p className="truncate text-xs text-ink/70">{[c.phone, c.email].filter(Boolean).join(" · ")}</p>}</div>
        <div className="text-right"><span className="sr-only">Te debe: </span>{c.debt ? <span data-testid={`debe-${c.id}`}><b className="tabular-nums text-vermilion">{owes(c.debt.ars, c.debt.usd)}</b><span className="block text-xs text-ink/70">desde el {ddmm(c.debt.oldestDay)}</span></span> : <span className="sr-only text-ink/60 lg:not-sr-only">Nada</span>}</div>
        <div className="lg:text-right"><span className="text-xs text-ink/70 lg:sr-only">Te compró </span>{c.bought ? <span><b className="tabular-nums">{owes(c.bought.ars, c.bought.usd)}</b><span className="block text-xs text-ink/70">{c.bought.count} {c.bought.count === 1 ? "compra" : "compras"}<span className="lg:hidden"> · última {ddmm(c.bought.lastDay)}</span></span></span> : <span className="text-ink/60">Sin compras</span>}</div>
        <div className="hidden text-right tabular-nums lg:block">{c.bought ? ddmm(c.bought.lastDay) : "—"}</div>
        <Link className="inline-flex min-h-11 items-center justify-end text-sm font-semibold text-emerald underline lg:min-h-9 lg:w-28 lg:justify-end" href={"/admin/ventas/presupuesto?cliente=" + encodeURIComponent(c.id)}>Presupuesto</Link>
      </li>)}{!people.length && <li className="py-3 text-sm">{archived && !q ? "No hay perfiles eliminados." : onlyDebt ? "Nadie te debe." : "No hay clientes para esta búsqueda."}</li>}</ul>
    </div>
    {!archived && <><details className="mt-5 rounded-xl border border-ink/15 bg-white p-4"><summary className="cursor-pointer font-semibold">Crear perfil de cliente</summary><AdminCustomerEditor /></details>
      <AdminCustomerHistoryImport orders={previousOrders} />
    </>}
  </div>;
}
