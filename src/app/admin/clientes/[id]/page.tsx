import { Sheet } from "@/components/admin-sheet";
import Link from "next/link";
import { AdminRecordDelete } from "@/components/admin-record-delete";
import { isRecordArchived } from "@/features/admin/record-archives";
import { AdminCustomerEditor } from "@/components/admin-customer-editor";
import { notFound, redirect } from "next/navigation";
import { canonicalCustomerId } from "@/features/customers/aliases";
import { getDb } from "@/db/client";
import { customerDetail } from "@/features/customers/service";
import { customerDebt } from "@/features/customers/deuda";
import { ToCollectList } from "@/components/to-collect-list";
import { STAGE_LABEL, type Stage } from "@/features/pedidos/etapas";
import { when } from "@/features/consultas/ui";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
const money = (value: number, currency: string) => currency === "USD" ? formatUSD(value) : formatARS(value);
const entryName: Record<string, string> = { loss_credit: "Saldo por pérdida", goodwill_credit: "Crédito adicional otorgado", goodwill_credit_reversal: "Crédito adicional revertido", apply_order: "Aplicado a pedido", reverse_application: "Aplicación anulada", loss_credit_reversal: "Saldo por pérdida revertido" };
export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params; await requireAdmin(`/admin/clientes/${id}`); const db = getDb(); const canonicalId = await canonicalCustomerId(db, id); if (canonicalId !== id) redirect(`/admin/clientes/${canonicalId}`); const [d, debt] = await Promise.all([customerDetail(db, id), customerDebt(db, id)]); if (!d) notFound();
  const archived = await isRecordArchived(db, "customer", id);
  const orders = d.orders;
  const pending = orders.filter((o) => !o.archived && !o.track?.cancelledAt && o.track?.stage !== "entregado");
  const section = "mt-5 rounded-xl border border-ink/15 bg-white p-4";
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6"><Link href={archived ? "/admin/clientes?eliminados=1" : "/admin/clientes"} className="text-sm underline">← {archived ? "Perfiles eliminados" : "Clientes"}</Link><h1 className="mt-3 text-3xl font-semibold">{d.customer.name}</h1><p className="mt-2 text-sm">{d.customer.phone ?? "Sin teléfono"} · {d.customer.email ?? "Sin correo"}</p>{d.customer.address && <p className="text-sm">{d.customer.address}</p>}
    <div className="mt-3 flex flex-wrap items-start gap-3">
      <AdminRecordDelete kind="customer" recordId={id} archived={archived} />
      {archived && <p className="self-center text-sm font-semibold text-ink/75">Perfil en Eliminados. Su historial y saldo siguen disponibles.</p>}
    </div>
    <details className={section}><summary className="cursor-pointer font-semibold">Editar datos del cliente</summary><AdminCustomerEditor key={d.customer.updatedAt} profile={{ id, version: d.customer.updatedAt }} initial={{ customer: { name: d.customer.name, phone: d.customer.phone, email: d.customer.email, address: d.customer.address, notes: d.customer.notes } }} /></details>
    <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><div className={`rounded-xl border p-4 ${debt.rows.length ? "border-vermilion/40 bg-vermilion/5" : "border-ink/15 bg-white"}`}><dt className="text-sm">Falta cobrar</dt><dd className={`text-xl font-bold tabular-nums ${debt.rows.length ? "text-vermilion" : ""}`} data-testid="cliente-deuda">{debt.rows.length ? [debt.ars > 0 || debt.usd === 0 ? formatARS(debt.ars) : null, debt.usd > 0 ? formatUSD(debt.usd) : null].filter(Boolean).join(" · ") : "Nada"}</dd><p className="mt-1 text-xs">{debt.rows.length ? `${debt.rows.length} ${debt.rows.length === 1 ? "operación" : "operaciones"} sin cobrar del todo. Pesos y dólares por separado.` : "No tiene ventas ni pedidos con saldo."}</p></div><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Total pagado neto · equivalente histórico</dt><dd className="text-xl font-bold">{formatARS(d.paidArsEquivalent)}</dd><p className="mt-1 text-xs">Pagos originales: {formatUSD(d.spent.USD)} + {formatARS(d.spent.ARS)}. Las aplicaciones de saldo no se suman otra vez.</p></div><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Saldo a favor disponible</dt><dd className="text-xl font-bold" data-testid="cliente-saldo">{formatUSD(d.balances.USD)} · {formatARS(d.balances.ARS)}</dd><p className="mt-1 text-xs">Las dos monedas se mantienen separadas.</p></div><div className="rounded-xl border border-ink/15 bg-white p-4"><dt className="text-sm">Pedidos pendientes</dt><dd className="text-xl font-bold">{pending.length}</dd><p className="mt-1 text-xs">También tiene {d.sales.filter((s) => s.status === "agendada").length} ventas con entrega agendada.</p></div></dl>
    {debt.rows.length > 0 && <section className={section} aria-labelledby="h-deuda" data-testid="cliente-a-cobrar"><div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="h-deuda" className="font-semibold">Lo que falta cobrar</h2>{debt.usd > 0 && debt.ars > 0 && <p className="text-xs text-ink/70">En total, unos {formatARS(debt.arsEquivalent)} al valor registrado de cada operación.</p>}</div><p className="mt-1 text-xs text-ink/70">Las mismas filas que «A cobrar» en Todas las ventas, de la más vieja a la más nueva. El saldo a favor no se descuenta solo: se aplica desde el pedido.</p><ToCollectList rows={debt.rows} byRef /></section>}
    <section className={section}><h2 className="font-semibold">Pedidos y productos comprados</h2>{orders.length ? <Sheet label="Pedidos del cliente" head={["Pedido", "Estado", "Productos", "Total acordado", "Por pagar"]}><tbody>{orders.map((o) => { const off = o.archived || Boolean(o.track?.cancelledAt); return <tr key={o.inquiry.id} data-off={off || undefined}>
      <th scope="row"><Link href={`/admin/pedidos/${o.inquiry.id}`} className="font-semibold underline">{o.inquiry.id}</Link><small>{when(o.inquiry.createdAt)}</small></th>
      <td data-label="Estado" data-text="">{o.archived ? "Eliminado de la lista" : o.track?.cancelledAt ? d.losses.some((l) => l.inquiryId === o.inquiry.id && l.fullOrder) ? "Perdido" : "Cancelado" : STAGE_LABEL[o.track?.stage as Stage] ?? "Consulta"}</td>
      <td data-label="Productos" data-text="wide">{d.lines.filter((l) => l.inquiryId === o.inquiry.id).map((l) => `${l.quantity} × ${l.title}`).join(" · ")}</td>
      <td data-label="Total acordado">{o.track?.agreedUsdMinor != null ? formatUSD(o.track.agreedUsdMinor) : o.track?.agreedMinor != null ? formatARS(o.track.agreedMinor) : <em>Sin confirmar</em>}</td>
      <td data-label="Por pagar">{off ? formatARS(0) : o.track?.agreedMinor != null ? <strong>{formatARS(Math.max(0, o.track.agreedMinor - o.paid))}</strong> : <em>Sin confirmar</em>}</td>
    </tr>; })}</tbody></Sheet> : <p className="mt-2 text-sm">Sin pedidos.</p>}</section>
    <section className={section}><h2 className="font-semibold">Ventas del cliente</h2>{d.sales.length ? <Sheet label="Ventas del cliente" head={["Venta", "Estado", "Productos", "Total"]}><tbody>{d.sales.map((s) => <tr key={s.id} data-off={s.status === "anulada" || undefined}>
      <th scope="row"><Link href={`/admin/ventas/${s.id}`} className="font-semibold underline">{s.id}</Link></th>
      <td data-label="Estado" data-text="" className="first-letter:uppercase">{s.status}</td>
      <td data-label="Productos" data-text="wide">{d.saleLines.filter((l) => l.saleId === s.id).map((l) => `${l.quantity} × ${l.title}`).join(" · ")}</td>
      <td data-label="Total"><strong>{s.totalUsdMinor !== null ? formatUSD(s.totalUsdMinor) : formatARS(s.totalMinor)}</strong></td>
    </tr>)}</tbody></Sheet> : <p className="mt-2 text-sm">Sin ventas.</p>}</section>
    <section className={section}><h2 className="font-semibold">Cuenta corriente e historial de saldo</h2>{!d.entries.length && <p className="mt-2 text-sm">Sin movimientos de saldo.</p>}{d.entries.length > 0 && <Sheet label="Movimientos de saldo" head={["Movimiento", "Fecha", "Importe", "Nota", "Registro"]}><tbody>{d.entries.map((e) => <tr key={e.id}>
      <th scope="row" className="font-semibold">{entryName[e.kind] ?? e.kind}</th>
      <td data-label="Fecha">{when(e.occurredAt)}</td><td data-label="Importe"><strong>{money(e.amountMinor, e.currency)}</strong></td>
      <td data-label="Nota" data-text="wide">{e.note}</td>
      <td data-label="Registro" data-text="wide">{e.sourceInquiryId ? `Origen: ${e.sourceInquiryId} · ` : ""}{e.targetInquiryId ? `Destino: ${e.targetInquiryId} · ` : ""}{when(e.createdAt)} · {e.createdByEmail}</td>
    </tr>)}</tbody></Sheet>}</section>
  </div>;
}
