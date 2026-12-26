import { Sheet } from "@/components/admin-sheet";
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
    {people.length ? <Sheet label="Clientes" testId={onlyDebt ? "clientes-que-deben" : "clientes"} head={["Cliente", "Te debe", "Debe desde", "Te compró", "Compras", "Última compra", "Presupuesto"]}><tbody>{people.map((c) => <tr key={c.id}>
      <th scope="row"><Link href={`/admin/clientes/${c.id}`} className="font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-emerald">{c.name}</Link>{(c.phone || c.email) && <small className="break-words">{[c.phone, c.email].filter(Boolean).join(" · ")}</small>}</th>
      <td data-label="Te debe" data-tone={c.debt ? "bad" : undefined}>{c.debt ? <strong data-testid={`debe-${c.id}`}>{owes(c.debt.ars, c.debt.usd)}</strong> : <span className="sheet-empty">Nada</span>}</td>
      <td data-label="Debe desde">{c.debt ? ddmm(c.debt.oldestDay) : <span className="sheet-empty">—</span>}</td>
      <td data-label="Te compró">{c.bought ? <strong>{owes(c.bought.ars, c.bought.usd)}</strong> : <span className="sheet-empty">Sin compras</span>}</td>
      <td data-label="Compras">{c.bought?.count ?? 0}</td>
      <td data-label="Última compra">{c.bought ? ddmm(c.bought.lastDay) : <span className="sheet-empty">—</span>}</td>
      <td data-label="Presupuesto"><Link className="font-semibold text-emerald underline max-lg:inline-flex max-lg:min-h-11 max-lg:items-center" href={"/admin/ventas/presupuesto?cliente=" + encodeURIComponent(c.id)}>Armar<span className="sr-only"> presupuesto para {c.name}</span></Link></td>
    </tr>)}</tbody></Sheet> : <p className="mt-3 border border-ink/15 bg-white p-3 text-sm">{archived && !q ? "No hay perfiles eliminados." : onlyDebt ? "Nadie te debe." : "No hay clientes para esta búsqueda."}</p>}
    {!archived && <><details className="mt-5 rounded-xl border border-ink/15 bg-white p-4"><summary className="cursor-pointer font-semibold">Crear perfil de cliente</summary><AdminCustomerEditor /></details>
      <AdminCustomerHistoryImport orders={previousOrders} />
    </>}
  </div>;
}
