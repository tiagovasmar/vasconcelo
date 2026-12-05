import Link from "next/link";
import { AdminCustomerEditor } from "@/components/admin-customer-editor";
import { AdminCustomerHistoryImport } from "@/components/admin-customer-history-import";
import { getDb } from "@/db/client";
import { listCustomers, wholesaleOrdersWithoutCustomer } from "@/features/customers/service";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; eliminados?: string }> }) {
  await requireAdmin("/admin/clientes");
  const { q, eliminados } = await searchParams;
  const archived = eliminados === "1";
  const db = getDb();
  const [rows, previousOrders] = await Promise.all([listCustomers(db, typeof q === "string" ? q : "", { archived }), archived ? [] : wholesaleOrdersWithoutCustomer(db)]);
  return <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6"><p className="eyebrow text-emerald">Operaciones</p><h1 className="mt-2 text-3xl font-semibold">{archived ? "Perfiles eliminados" : "Clientes y saldos a favor"}</h1><p className="mt-2 text-sm">Historial de compras, pagos, pedidos pendientes y cuenta corriente de cada cliente.</p>
    <Link href={archived ? "/admin/clientes" : "/admin/clientes?eliminados=1"} className="mt-3 inline-block text-sm font-semibold underline">{archived ? "Ver perfiles activos" : "Ver perfiles eliminados"}</Link>
    <form className="mt-4 flex gap-2">{archived && <input type="hidden" name="eliminados" value="1" />}<input name="q" aria-label="Buscar clientes" type="search" defaultValue={typeof q === "string" ? q : ""} placeholder="Nombre, teléfono o correo" className="min-h-11 min-w-0 flex-1 rounded border border-ink/30 px-3" /><button className="rounded bg-ink px-4 font-semibold text-white">Buscar</button></form>
    <ul className="mt-4 divide-y divide-ink/15 rounded-xl border border-ink/15 bg-white p-3">{rows.map((c) => <li key={c.id} className="py-3"><Link href={`/admin/clientes/${c.id}`} className="font-semibold underline">{c.name}</Link><p className="text-sm text-ink/75">{c.phone ?? "Sin teléfono"} · {c.email ?? "Sin correo"}{c.address ? ` · ${c.address}` : ""}</p></li>)}{!rows.length && <li className="py-3 text-sm">{archived && !q ? "No hay perfiles eliminados." : "No hay clientes para esta búsqueda."}</li>}</ul>
    {!archived && <><details className="mt-5 rounded-xl border border-ink/15 bg-white p-4"><summary className="cursor-pointer font-semibold">Crear perfil de cliente</summary><AdminCustomerEditor /></details>
      <AdminCustomerHistoryImport orders={previousOrders} />
    </>}
  </div>;
}
