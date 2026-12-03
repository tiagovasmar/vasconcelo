import { and, desc, eq, like } from "drizzle-orm";
import type { Db } from "@/db/client";
import { inquiries, inquiryLines, inquirySales, orderEvents, orderTracks, paymentReceipts, sales } from "@/db/schema";
import { registerSale, SaleError } from "@/features/sales/service";

/**
 * Compra MINORISTA de stock propio pagada por transferencia (decisión del dueño, 02/12/2026): cuando la persona sube el comprobante, el stock se descuenta en el acto.
 * Se hace con el circuito de ventas que ya existe (`registerSale` con `inquiryId`): la venta, el descuento de stock, sus movimientos y el vínculo con la consulta quedan en UNA
 * transacción. Si la venta se anula desde el panel, el stock vuelve una sola vez, como cualquier venta.
 *  - Subir el comprobante sigue SIN confirmar el pago: el dueño confirma el ingreso aparte.
 *  - Un segundo comprobante no descuenta otra vez (una consulta no puede tener dos ventas vigentes; la clave de la operación es el comprobante).
 *  - Si no alcanza el stock, el comprobante igual queda guardado y el panel lo muestra como «stock sin descontar»: no se inventa una política de reintegro.
 */
export type StockOnReceipt =
  | { status: "descontado"; saleId: string }
  | { status: "ya_descontado"; saleId: string }
  | { status: "sin_stock"; message: string }
  | { status: "no_aplica" };

const SYSTEM = { id: "sistema-comprobantes", email: "sistema:comprobante" };

export async function takeStockOnReceipt(db: Db, inquiryId: string, receiptId: string, now = Date.now()): Promise<StockOnReceipt> {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  if (!inq || inq.orderKind === "mayorista" || inq.paymentPreference !== "transferencia") return { status: "no_aplica" };
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (!track || track.kind !== "stock" || track.cancelledAt !== null || track.stage === "entregado") return { status: "no_aplica" };
  const [receipt] = await db.select({ status: paymentReceipts.status }).from(paymentReceipts)
    .where(and(eq(paymentReceipts.id, receiptId), eq(paymentReceipts.inquiryId, inquiryId)));
  if (!receipt || receipt.status === "rechazado") return { status: "no_aplica" };
  const lines = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId));
  if (lines.length === 0 || lines.some((l) => l.fulfillment !== "stock")) return { status: "no_aplica" };
  const [active] = await db.select().from(inquirySales).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true)));
  if (active) return { status: "ya_descontado", saleId: active.saleId };
  try {
    const { sale, replayed } = await registerSale(db, {
      items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, discountMinor: l.comboDiscountMinor + l.transferDiscountMinor + l.promotionDiscountMinor })),
      paymentMethod: "transferencia",
      inquiryId,
      idempotencyKey: `comprobante-${receiptId}`.replace(/[^A-Za-z0-9_-]/g, "-"),
      note: `Stock descontado al recibir el comprobante ${receiptId}. El pago se confirma aparte.`,
    }, SYSTEM, { now, deferMetaPurchase: true });
    if (replayed) return sale.status === "registrada" ? { status: "ya_descontado", saleId: sale.id } : { status: "no_aplica" };
    await db.insert(orderEvents).values({ inquiryId, kind: "system", publicText: null, internalText: `Stock descontado automáticamente al recibir el comprobante ${receiptId} (venta ${sale.id}). Si el pago no se concreta, anulá esa venta y el stock vuelve.`, occurredAt: now, createdAt: now, actorEmail: null });
    return { status: "descontado", saleId: sale.id };
  } catch (e) {
    if (!(e instanceof SaleError)) throw e;
    if (e.code === "already_converted") {
      const [again] = await db.select().from(inquirySales).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true)));
      if (again) return { status: "ya_descontado", saleId: again.saleId };
    }
    await db.insert(orderEvents).values({ inquiryId, kind: "system", publicText: null, internalText: `No se pudo descontar el stock al recibir el comprobante ${receiptId}: ${e.message}`, occurredAt: now, createdAt: now, actorEmail: null });
    return { status: "sin_stock", message: e.message };
  }
}

/** Para el panel: si el stock de este pedido ya se descontó (y por qué venta) o si el último intento automático falló. */
export async function stockStateFor(db: Db, inquiryId: string): Promise<{ saleId: string; auto: boolean } | { failed: string } | null> {
  const [link] = await db.select({ saleId: inquirySales.saleId, key: sales.idempotencyKey }).from(inquirySales).innerJoin(sales, eq(sales.id, inquirySales.saleId))
    .where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true)));
  if (link) return { saleId: link.saleId, auto: link.key.startsWith("comprobante-") };
  const [fail] = await db.select({ text: orderEvents.internalText }).from(orderEvents)
    .where(and(eq(orderEvents.inquiryId, inquiryId), like(orderEvents.internalText, "No se pudo descontar el stock al recibir%"))).orderBy(desc(orderEvents.id)).limit(1);
  return fail?.text ? { failed: fail.text } : null;
}
