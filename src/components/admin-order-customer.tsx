import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { customerCreditEntries, customers, type inquiries, type orderPayments, type orderTracks, type wholesaleOrderCosts } from "@/db/schema";
import { creditBalances } from "@/features/customers/service";
import { listOrderLosses } from "@/features/customers/losses";
import { wholesaleCostTotal } from "@/features/pedidos/mayorista-costos";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { when } from "@/features/consultas/ui";
import { AdminForm } from "./admin-form";
import { AdminCustomerEditor } from "./admin-customer-editor";
import { AdminOrderLoss } from "./admin-order-loss";
import type { LineProgress } from "@/features/pedidos/service";

export async function AdminOrderCustomer({ inquiry, track, payments, refunded, items, costs }: { inquiry: typeof inquiries.$inferSelect; track: typeof orderTracks.$inferSelect; payments: Array<typeof orderPayments.$inferSelect>; refunded: number; items: LineProgress[]; costs: ReadonlyArray<typeof wholesaleOrderCosts.$inferSelect> }) {
  const db = getDb(); const id = inquiry.id; const endpoint = `/api/admin/pedidos/${id}`;
  const [[customer], entries, losses] = await Promise.all([
    inquiry.customerId ? db.select().from(customers).where(eq(customers.id, inquiry.customerId)) : Promise.resolve([]),
    db.select().from(customerCreditEntries).where(eq(customerCreditEntries.sourceInquiryId, id)), listOrderLosses(db, id),
  ]);
  const balances = customer ? await creditBalances(db, customer.id) : { ARS: 0, USD: 0 };
  const paid = { USD: 0, ARS: 0 };
  let availableArs = payments.filter((p) => p.status === "confirmado").reduce((n, p) => n + p.amountMinor, 0) - entries.reduce((n, e) => n + e.arsMinor, 0) - refunded;
  for (const currency of ["USD", "ARS"] as const) {
    const rows = payments.filter((p) => p.status === "confirmado" && p.currency === currency);
    const native = rows.reduce((n, p) => n + (currency === "USD" ? p.amountUsdMinor ?? 0 : p.amountMinor), 0) - entries.filter((e) => e.currency === currency).reduce((n, e) => n + e.amountMinor, 0);
    const booked = rows.reduce((n, p) => n + p.amountMinor, 0) - entries.filter((e) => e.currency === currency).reduce((n, e) => n + e.arsMinor, 0);
    paid[currency] = Math.max(0, Math.min(native, booked > 0 ? Math.floor(availableArs * native / booked) : 0));
    availableArs -= native > 0 ? Math.round(paid[currency] * booked / native) : 0;
  }
  const remaining = items.filter((l) => l.quantity - l.delivered - (l.lost ?? 0) > 0).map((l) => ({ id: l.lineId, title: l.title, remaining: l.quantity - l.delivered - (l.lost ?? 0), deliverable: l.deliverable }));
  const cost = wholesaleCostTotal([...costs], inquiry.fxRate10k);
  const lostUsd = losses.filter((l) => l.voidedAt === null).reduce((n, l) => n + (l.costCurrency === "USD" ? l.costOriginalMinor : inquiry.fxRate10k ? Math.round(l.costArsMinor * 10000 / inquiry.fxRate10k) : 0), 0);
  return <section className="mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5" data-testid="pedido-cliente-saldo">
    <h2 className="font-semibold">Cliente y saldo a favor</h2>
    {customer ? <><p className="mt-2"><Link href={`/admin/clientes/${customer.id}`} className="font-semibold underline">{customer.name} · Ver perfil e historial</Link></p><p className="mt-2 text-sm">Disponible: <b>{formatUSD(balances.USD)} · {formatARS(balances.ARS)}</b></p>
      {!track.cancelledAt && track.agreedMinor !== null && (balances.USD > 0 || balances.ARS > 0) && <div className="mt-4"><p className="mb-2 text-sm">Aplicar saldo reduce lo que falta pagar, sin sumar un nuevo ingreso a Facturación.</p><AdminForm endpoint={endpoint} fixed={{ action: "apply_credit" }} fields={[
        { name: "currency", label: "Moneda del saldo", type: "select", required: true, options: [{ value: "USD", label: "USD" }, { value: "ARS", label: "ARS" }], defaultValue: balances.USD > 0 ? "USD" : "ARS" },
        { name: "amountMinor", label: "Importe de saldo a aplicar", type: "usd", currencyFrom: "currency", required: true }, { name: "occurredAt", label: "Fecha de aplicación", type: "date", required: true }, { name: "note", label: "Motivo o referencia del crédito", required: true, maxLength: 400 },
      ]} submit="Aplicar saldo a este pedido" ok="Saldo aplicado. No se registró otro ingreso de dinero." testId="aplicar-saldo-cliente" /></div>}
      <details className="mt-3"><summary className="cursor-pointer text-sm underline">Cambiar asociación de cliente</summary><AdminCustomerEditor order endpoint={endpoint} initial={{ customerId: customer.id, customer: { name: customer.name, phone: customer.phone, email: customer.email, address: customer.address } }} /></details>
    </> : <><p className="mt-2 text-sm">Guardá o seleccioná el perfil para reunir sus pedidos, compras y créditos.</p><AdminCustomerEditor order endpoint={endpoint} initial={{ customer: { name: inquiry.contactName ?? "", phone: inquiry.contactPhone } }} /></>}
    {losses.length > 0 && <div className="mt-4 border-t border-ink/15 pt-3"><h3 className="font-semibold">Pérdidas registradas</h3><ul>{losses.map((l) => <li key={l.id} className="mt-3 text-sm"><p className="font-semibold text-vermilion">{l.voidedAt !== null ? "Pérdida anulada" : l.fullOrder ? "Pedido completo perdido" : "Pérdida parcial"} · {when(l.occurredAt)}</p><p>{l.reason}</p><p>Costo irrecuperable: {l.costCurrency === "USD" ? formatUSD(l.costOriginalMinor) : formatARS(l.costOriginalMinor)} · Contabilizado: {formatARS(l.costArsMinor)}</p><p>Venta dada de baja: {l.revenueUsdMinor !== null ? formatUSD(l.revenueUsdMinor) : formatARS(l.revenueMinor)}</p><p className="text-xs text-ink/70">Registrado {when(l.createdAt)} · {l.createdByEmail}</p>{l.voidedAt !== null ? <p>Anulada {when(l.voidedAt)} · {l.voidReason}</p> : <details className="mt-2"><summary className="cursor-pointer underline">Corregir pérdida cargada por error</summary><p className="my-2 text-xs">Restaura el acuerdo y revierte el crédito de esta pérdida. Si el crédito se usó, primero anulá la aplicación en el pedido de destino. El historial se conserva.</p><AdminForm endpoint={endpoint} compact fixed={{ action: "void_loss", lossId: l.id }} fields={[{ name: "reason", label: "Motivo de la corrección de la pérdida", required: true, maxLength: 400 }]} submit="Anular registro de pérdida" ok="Pérdida corregida." confirmText="¿Revertir este registro de pérdida y su crédito, conservando el historial?" /></details>}</li>)}</ul></div>}
    {track.kind === "mayorista" && !track.cancelledAt && track.stage !== "entregado" && remaining.length > 0 && <AdminOrderLoss endpoint={endpoint} version={track.updatedAt} lines={remaining} paid={paid} totalUsd={track.agreedUsdMinor} totalArs={track.agreedMinor} suggestedCostUsd={cost === null ? null : Math.max(0, cost - lostUsd)} />}
  </section>;
}
