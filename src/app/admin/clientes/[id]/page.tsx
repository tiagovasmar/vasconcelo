import Link from "next/link";
import { AdminRecordDelete } from "@/components/admin-record-delete";
import { isRecordArchived } from "@/features/admin/record-archives";
import { AdminCustomerEditor } from "@/components/admin-customer-editor";
import { notFound, redirect } from "next/navigation";
import { canonicalCustomerId } from "@/features/customers/aliases";
import { getDb } from "@/db/client";
import { customerDetail } from "@/features/customers/service";
import { STAGE_LABEL, type Stage } from "@/features/pedidos/etapas";
import { when } from "@/features/consultas/ui";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const money = (value: number, currency: string) => currency === "USD" ? formatUSD(value) : formatARS(value);
const entryName: Record<string, string> = { loss_credit: "Saldo por pérdida", goodwill_credit: "Crédito adicional otorgado", goodwill_credit_reversal: "Crédito adicional revertido", apply_order: "Aplicado a pedido", reverse_application: "Aplicación anulada", loss_credit_reversal: "Saldo por pérdida revertido" };
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; await requireAdmin(`/admin/clientes/${id}`); const db = getDb(); const canonicalId = await canonicalCustomerId(db, id); if (canonicalId !== id) redirect(`/admin/clientes/${canonicalId}`); const d = await customerDetail(db, id); if (!d) notFound();
  const archived = await isRecordArchived(db, "customer", id);
  const orders = d.orders;
  const pending = orders.filter((o) => !o.archived && !o.track?.cancelledAt && o.track?.stage !== "entregado");
  const section = "mt-5 rounded-xl border border-ink/15 bg-white p-4";
  return <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6"><Link href={archived ? "/admin/clientes?eliminados=1" : "/admin/clientes"} className="text-sm underline">← {archived ? "Perfiles eliminados" : "Clientes"}</Link><h1 className="mt-3 text-3xl font-semibold">{d.customer.name}</h1><p className="mt-2 text-sm">{d.customer.phone ?? "Sin teléfono"} · {d.customer.email ?? "Sin correo"}</p>{d.customer.address && <p className="text-sm">{d.customer.address}</p>}
    <div className="mt-3 flex flex-wrap items-start gap-3">
      <AdminRecordDelete kind="customer" recordId={id} archived={archived} />
      {archived && <p className="self-center text-sm font-semibold text-ink/75">Perfil en Eliminados. Su historial y saldo siguen disponibles.</p>}
    </div>
    <details className={section}><summary className="cursor-pointer font-semibold">Editar datos del cliente</summary><AdminCustomerEditor key={d.customer.updatedAt} profile={{ id, version: d.customer.updatedAt }} initial={{ customer: { name: d.customer.name, phone: d.customer.phone, email: d.customer.email, address: d.customer.address, notes: d.customer.notes } }} /></details>
    <dl className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Total pagado neto · equivalente histórico</dt><dd className="text-xl font-bold">{formatARS(d.paidArsEquivalent)}</dd><p className="mt-1 text-xs">Pagos originales: {formatUSD(d.spent.USD)} + {formatARS(d.spent.ARS)}. Las aplicaciones de saldo no se suman otra vez.</p></div><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Saldo a favor disponible</dt><dd className="text-xl font-bold" data-testid="cliente-saldo">{formatUSD(d.balances.USD)} · {formatARS(d.balances.ARS)}</dd><p className="mt-1 text-xs">Las dos monedas se mantienen separadas.</p></div><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Pedidos pendientes</dt><dd className="text-xl font-bold">{pending.length}</dd><p className="mt-1 text-xs">También tiene {d.sales.filter((s) => s.status === "agendada").length} ventas con entrega agendada.</p></div></dl>
    <section className={section}><h2 className="font-semibold">Pedidos y productos comprados</h2><ul className="mt-2 divide-y divide-ink/10">{orders.map((o) => <li key={o.inquiry.id} className="py-3 text-sm"><Link href={`/admin/pedidos/${o.inquiry.id}`} className="font-semibold underline">{o.inquiry.id}</Link> · {o.archived ? "Eliminado de la lista" : o.track?.cancelledAt ? d.losses.some((l) => l.inquiryId === o.inquiry.id && l.fullOrder) ? "Perdido" : "Cancelado" : STAGE_LABEL[o.track?.stage as Stage] ?? "Consulta"}<p>{d.lines.filter((l) => l.inquiryId === o.inquiry.id).map((l) => `${l.quantity} × ${l.title}`).join(" · ")}</p><p>Acuerdo vigente: {o.track?.agreedUsdMinor !== null && o.track?.agreedUsdMinor !== undefined ? formatUSD(o.track.agreedUsdMinor) : o.track?.agreedMinor !== null && o.track?.agreedMinor !== undefined ? formatARS(o.track.agreedMinor) : "Sin confirmar"} · Por pagar: {o.archived || o.track?.cancelledAt ? formatARS(0) : o.track?.agreedMinor !== null && o.track?.agreedMinor !== undefined ? formatARS(Math.max(0, o.track.agreedMinor - o.paid)) : "Sin confirmar"}</p></li>)}</ul></section>
    <section className={section}><h2 className="font-semibold">Ventas del cliente</h2><ul className="mt-2 divide-y divide-ink/10">{d.sales.map((s) => <li key={s.id} className="py-3 text-sm"><Link href={`/admin/ventas/${s.id}`} className="font-semibold underline">{s.id}</Link> · {s.totalUsdMinor !== null ? formatUSD(s.totalUsdMinor) : formatARS(s.totalMinor)} · {s.status}<p>{d.saleLines.filter((l) => l.saleId === s.id).map((l) => `${l.quantity} × ${l.title}`).join(" · ")}</p></li>)}</ul></section>
    <section className={section}><h2 className="font-semibold">Cuenta corriente e historial de saldo</h2>{!d.entries.length && <p className="mt-2 text-sm">Sin movimientos de saldo.</p>}<ul className="mt-2 divide-y divide-ink/10">{d.entries.map((e) => <li key={e.id} className="py-3 text-sm"><p><b>{entryName[e.kind] ?? e.kind} · {money(e.amountMinor, e.currency)}</b> · {when(e.occurredAt)}</p><p>{e.note}</p><p className="text-xs">{e.sourceInquiryId ? `Origen: ${e.sourceInquiryId}` : ""}{e.targetInquiryId ? ` · Destino: ${e.targetInquiryId}` : ""} · Registrado {when(e.createdAt)} · {e.createdByEmail}</p></li>)}</ul></section>
  </div>;
}
