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
  const [rows, previousOrders, debtInfo] = await Promise.all([listCustomers(db, typeof q === "string" ? q : "", { archived }), archived ? [] : wholesaleOrdersWithoutCustomer(db), customerDebts(db)]);
  const debtBy = new Map(debtInfo.debts.map((d) => [d.customerId, d]));
  const owes = (ars: number, usd: number) => [ars > 0 || usd === 0 ? formatARS(ars) : null, usd > 0 ? formatUSD(usd) : null].filter(Boolean).join(" · ");
  const ddmm = (day: string) => day.split("-").reverse().join("/");
  return <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6"><p className="eyebrow text-emerald">Operaciones</p><h1 className="mt-2 text-3xl font-semibold">{archived ? "Perfiles eliminados" : "Clientes y saldos a favor"}</h1><p className="mt-2 text-sm">Historial de compras, pagos, pedidos pendientes y cuenta corriente de cada cliente.</p>
    <Link href={archived ? "/admin/clientes" : "/admin/clientes?eliminados=1"} className="mt-3 inline-block text-sm font-semibold underline">{archived ? "Ver perfiles activos" : "Ver perfiles eliminados"}</Link>
    {!archived && <section className="mt-4 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="h-deudas" data-testid="clientes-deuda-resumen">
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="h-deudas" className="font-semibold">Clientes con saldo pendiente</h2>
        {debtInfo.totals.customers > 0 && <p className="text-sm"><b className="tabular-nums text-vermilion">{owes(debtInfo.totals.ars, debtInfo.totals.usd)}</b> entre {debtInfo.totals.customers} {debtInfo.totals.customers === 1 ? "cliente" : "clientes"}</p>}</div>
      {debtInfo.totals.customers === 0 ? <p className="mt-1 text-sm text-emerald">Ningún cliente con perfil tiene saldo pendiente.</p>
        : <div className="mt-2 flex flex-wrap gap-2"><Link href={onlyDebt ? "/admin/clientes" : "/admin/clientes?deuda=1"} className="inline-flex min-h-10 items-center rounded-full border border-ink/30 px-4 text-sm font-semibold">{onlyDebt ? "Ver todos los clientes" : "Ver solo los que deben"}</Link><Link href="/admin/ventas/todas#h-a-cobrar" className="inline-flex min-h-10 items-center rounded-full border border-ink/30 px-4 text-sm font-semibold">Ver «A cobrar» en Ventas</Link></div>}
      {debtInfo.unassigned.count > 0 && <p className="mt-2 text-xs text-ink/70" data-testid="deuda-sin-cliente">Además hay {debtInfo.unassigned.count} {debtInfo.unassigned.count === 1 ? "operación" : "operaciones"} por cobrar sin perfil de cliente ({owes(debtInfo.unassigned.ars, debtInfo.unassigned.usd)}): no se atribuyen a nadie hasta asignarles un cliente.</p>}
    </section>}
    {onlyDebt && !archived ? <ul className="mt-4 divide-y divide-ink/15 rounded-xl border border-ink/15 bg-white p-3" data-testid="clientes-que-deben">{debtInfo.debts.map((d) => <li key={d.customerId} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3" data-testid={`deuda-${d.customerId}`}>
      <div className="min-w-0"><Link href={`/admin/clientes/${d.customerId}`} className="font-semibold underline">{d.name}</Link><p className="text-sm text-ink/75">{d.rows.length} {d.rows.length === 1 ? "operación" : "operaciones"} · la más vieja del {ddmm(d.oldestDay)}{d.phone ? ` · ${d.phone}` : ""}</p></div>
      <p className="font-bold tabular-nums text-vermilion">Debe {owes(d.ars, d.usd)}</p>
    </li>)}</ul> : <>
    <form className="mt-4 flex gap-2">{archived && <input type="hidden" name="eliminados" value="1" />}<input name="q" aria-label="Buscar clientes" type="search" defaultValue={typeof q === "string" ? q : ""} placeholder="Nombre, teléfono o correo" className="min-h-11 min-w-0 flex-1 rounded border border-ink/30 px-3" /><button className="rounded bg-ink px-4 font-semibold text-white">Buscar</button></form>
    <ul className="mt-4 divide-y divide-ink/15 rounded-xl border border-ink/15 bg-white p-3">{rows.map((c) => <li key={c.id} className="py-3"><Link href={`/admin/clientes/${c.id}`} className="font-semibold underline">{c.name}</Link><Link className="ml-3 inline-block py-2 text-sm font-semibold text-emerald underline" href={"/admin/ventas/presupuesto?cliente="+encodeURIComponent(c.id)}>Presupuesto rápido</Link>{debtBy.has(c.id) && <span className="ml-2 rounded bg-vermilion/10 px-1.5 py-0.5 text-xs font-semibold text-vermilion" data-testid={`debe-${c.id}`}>Debe {owes(debtBy.get(c.id)!.ars, debtBy.get(c.id)!.usd)}</span>}<p className="text-sm text-ink/75">{c.phone ?? "Sin teléfono"} · {c.email ?? "Sin correo"}{c.address ? ` · ${c.address}` : ""}</p></li>)}{!rows.length && <li className="py-3 text-sm">{archived && !q ? "No hay perfiles eliminados." : "No hay clientes para esta búsqueda."}</li>}</ul></>}
    {!archived && <><details className="mt-5 rounded-xl border border-ink/15 bg-white p-4"><summary className="cursor-pointer font-semibold">Crear perfil de cliente</summary><AdminCustomerEditor /></details>
      <AdminCustomerHistoryImport orders={previousOrders} />
    </>}
  </div>;
}
