import { assignOrderCustomer } from "@/features/customers/service";
import { recordOrderLoss, voidOrderLoss } from "@/features/customers/losses";
import { applyCustomerCredit } from "@/features/customers/credit";
import type { CustomerDraft } from "@/features/customers/service";
import { getDb } from "@/db/client";
import { flushMetaQuietly } from "@/features/meta/server";
import { flushQuietly } from "@/features/avisos/outbox";
import { applyLineCost } from "@/features/costos/service";
import { confirmPayment, markRefunded, openIncident, registerRefund, rejectReceipt, resolveIncident, voidPayment } from "@/features/pedidos/pagos";
import { recordDelivery } from "@/features/pedidos/envios";
import { addWholesaleCost, setWholesaleGuide, voidWholesaleCost } from "@/features/pedidos/mayorista-admin";
import { updateWholesaleContact } from "@/features/pedidos/mayorista-manual";
import { addWholesaleProducts } from "@/features/pedidos/wholesale-additions";
import { recordWholesalePartialDelivery, setCustomerDelivery } from "@/features/pedidos/entrega-mayorista";
import { setOrderPrepared } from "@/features/pedidos/preparado";
import { fixOrderLines } from "@/features/pedidos/correcciones";
import { saveWholesaleLineCheck } from "@/features/pedidos/wholesale-line-checks";
import { setDirectShippingCost } from "@/features/mayorista/directo";
import { addNote, cancelOrder, confirmWholesaleWhatsapp, issueAccessLink, openTracking, setAgreedAmount, setStage } from "@/features/pedidos/service";
import { SaleError } from "@/features/sales/errors";
import { coverLineFromStock, releaseStockCover } from "@/features/pedidos/stock-cover";
import { assignPurchaseUnits, dismissSuggestion, reconcileWholesaleCosts, unassignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/**
 * Operaciones del dueño sobre un pedido (etapas, importe acordado, pagos, comprobantes, incidentes, reintegros, entregas, enlace privado y costos).
 * Una sola entrada con `action`: todas validan administrador y origen en el servidor, son idempotentes por clave y, si cambian algo que se avisa por correo, intentan el
 * envío DESPUÉS de guardar (si falla, el cambio queda y el aviso figura pendiente o fallido).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return adminAction(req, "pedidos", async ({ user, body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    const actor = { id: user.id, email: user.email };
    if (b.action === "wholesale_line_check") return saveWholesaleLineCheck(db, id, b, actor.email);
    const out = await (async (): Promise<unknown> => {
      switch (b.action) {
        case "open": return (await openTracking(db, id)).track;
        case "stage": return setStage(db, id, b, actor);
        case "agreed": return setAgreedAmount(db, id, b, actor);
        case "wholesale_whatsapp_received": return confirmWholesaleWhatsapp(db, id, actor);
        case "approve_wholesale_request": return setAgreedAmount(db, id, b, actor, Date.now(), true);
        case "reject_wholesale_request": return cancelOrder(db, id, b, actor, Date.now(), true);
        case "note": return addNote(db, id, b, actor);
        case "cancel": return cancelOrder(db, id, b, actor);
        case "payment": return confirmPayment(db, id, b, actor);
        case "void_payment": return voidPayment(db, String(b.paymentId ?? ""), b, actor);
        case "reject_receipt": return rejectReceipt(db, String(b.receiptId ?? ""), b, actor);
        case "incident": return openIncident(db, id, b, actor);
        case "resolve_incident": return resolveIncident(db, String(b.incidentId ?? ""), b, actor);
        case "refund": return registerRefund(db, id, b, actor);
        case "mark_refunded": return markRefunded(db, String(b.refundId ?? ""), b, actor);
        case "delivery": return recordDelivery(db, id, { ...b, lines: b.lines ?? [{ lineId: Number(b.lineId), quantity: b.quantity }] }, actor);
        case "access_link": return issueAccessLink(db, id);
        case "customer": return assignOrderCustomer(db, id, { customerId: typeof b.customerId === "string" ? b.customerId : undefined, customer: b.customer as CustomerDraft | undefined }, actor.email);
        case "loss": return recordOrderLoss(db, id, b, actor);
        case "void_loss": return voidOrderLoss(db, id, b, actor);
        case "apply_credit": return applyCustomerCredit(db, id, b, actor);
        case "wholesale_cost": return addWholesaleCost(db, id, b, actor);
        case "shipping_cost": return setDirectShippingCost(db, id, b, actor);
        case "wholesale_add_products": return addWholesaleProducts(db, id, b, actor);
        case "wholesale_void_cost": return voidWholesaleCost(db, id, b, actor);
        case "wholesale_guide": return setWholesaleGuide(db, id, b, Date.now(), actor);
        case "customer_delivery": return setCustomerDelivery(db, id, b, actor);
        case "wholesale_partial_delivery": return recordWholesalePartialDelivery(db, id, b, actor);
        case "prepared": return setOrderPrepared(db, id, b, actor);
        case "fix_lines": return fixOrderLines(db, id, b, actor);
        case "wholesale_contact": return updateWholesaleContact(db, id, b, actor);
        case "assign_purchase": return assignPurchaseUnits(db, { ...b, inquiryId: id, itemId: Number(b.itemId), orderLineId: Number(b.orderLineId) }, actor);
        case "cover_from_stock": return coverLineFromStock(db, id, b, actor);
        case "release_stock_cover": return releaseStockCover(db, id, b, actor);
        case "unassign_purchase": return unassignPurchaseUnits(db, { ...b, allocationId: Number(b.allocationId) }, actor);
        case "dismiss_suggestion": return dismissSuggestion(db, { suggestionId: Number(b.suggestionId) });
        case "reconcile_costs": return reconcileWholesaleCosts(db, id, b, actor);
        case "apply_cost": return applyLineCost(db, { refKind: "order_line", refId: b.lineId, unitCostMinor: b.unitCostMinor ?? undefined }, actor);
        default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
      }
    })();
    await flushQuietly(db);
    if (b.action === "payment" || b.action === "apply_credit") await flushMetaQuietly(db);
    return out;
  });
}
