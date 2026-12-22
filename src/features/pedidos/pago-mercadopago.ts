import { and, eq, like } from "drizzle-orm";
import type { Db } from "@/db/client";
import { inquiries, orderEvents, orderPayments, orderTracks } from "@/db/schema";
import { enqueueNotice, siteBaseUrl } from "@/features/avisos/outbox";
import { fetchWalletPayment, searchWalletPayments, walletConfig, type WalletApi, type WalletPayment } from "@/features/inquiries/mercadopago";
import { SaleError } from "@/features/sales/errors";
import { formatARS } from "@/lib/format";
import { confirmPayment } from "./pagos";
import { trackLock } from "./service";
import { takeStockOnWalletPayment } from "./stock-comprobante";

/**
 * Confirmación automática de pagos con Mercado Pago (decisión del dueño, 22/12/2026). Solo compra minorista de stock propio.
 *  - Ni el aviso ni la vuelta del navegador prueban nada: siempre se consulta el pago en la API de Mercado Pago con la credencial de la tienda.
 *  - Se confirma solo si está acreditado, en pesos, con dinero en cuenta, sin devoluciones y por el importe EXACTO del pedido. Cualquier otra cosa queda para revisar.
 *  - Idempotente por order de Mercado Pago: avisos repetidos y simultáneos no duplican ni el cobro ni el descuento de stock.
 *  - Una devolución o contracargo posterior no anula nada solo: avisa al dueño.
 */
export type WalletOutcome = "confirmado" | "ya_confirmado" | "pendiente" | "revisar" | "ajeno";

const SYSTEM = { id: "sistema-mercadopago", email: "sistema:mercadopago" };
export const WALLET_REVIEW = "Mercado Pago · revisar";

/** Deja constancia interna (una vez por pago y motivo) y avisa por correo al dueño. Nunca lo ve el cliente. */
async function flagReview(db: Db, inquiryId: string, paymentId: string, code: string, text: string, now: number) {
  const prefix = `${WALLET_REVIEW} (${code}) pago ${paymentId}: `;
  await db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [seen] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(and(eq(orderEvents.inquiryId, inquiryId), like(orderEvents.internalText, `${prefix}%`))).limit(1);
    if (seen) return;
    await tx.insert(orderEvents).values({ inquiryId, kind: "system", publicText: null, internalText: prefix + text, occurredAt: now, createdAt: now, actorEmail: null });
    const to = process.env.ADMIN_EMAIL?.trim();
    if (to) await enqueueNotice(tx, { dedupeKey: `mercadopago:${paymentId}:${code}`, inquiryId, event: "mercadopago_revisar", toEmail: to, subject: `Revisar pago de Mercado Pago · ${inquiryId}`, body: `${text}\n\nPago ${paymentId} · Pedido ${inquiryId}`, link: `${siteBaseUrl()}/admin/pedidos/${inquiryId}` }, now);
  });
}

export async function applyWalletPayment(db: Db, p: WalletPayment, now = Date.now()): Promise<WalletOutcome> {
  if (!p.reference || !p.live) return "ajeno";
  const [row] = await db.select({ kind: orderTracks.kind, agreed: orderTracks.agreedMinor, orderKind: inquiries.orderKind, preference: inquiries.paymentPreference })
    .from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId)).where(eq(orderTracks.inquiryId, p.reference));
  // La misma cuenta puede recibir otros cobros: lo que no es una compra minorista de stock de esta tienda se ignora.
  if (!row || row.kind !== "stock" || row.orderKind === "mayorista" || row.preference !== "transferencia") return "ajeno";
  const id = p.reference;
  const review = async (code: string, text: string): Promise<WalletOutcome> => { await flagReview(db, id, p.id, code, text, now); return "revisar"; };

  if (p.refunded) return review("devolucion", "El pago tiene una devolución, un reclamo o un contracargo. No se modificó nada: revisalo en Mercado Pago y corregí el pago y la venta si corresponde.");
  if (p.status !== "processed" || p.detail !== "accredited") return "pendiente";
  if (p.currency !== "ARS" || p.type !== "account_money") return review("medio", "El pago está acreditado, pero no fue con dinero en cuenta en pesos. No se confirmó solo.");
  if (p.approvedAt === null) return review("fecha", "El pago figura acreditado sin fecha. No se confirmó solo.");
  if (p.amountMinor !== row.agreed) return review("importe", `Entraron ${formatARS(p.amountMinor)} y el pedido es de ${row.agreed === null ? "un importe sin confirmar" : formatARS(row.agreed)}. No se confirmó solo.`);

  const key = `mercadopago-pago-${p.id}`;
  let replayed: boolean;
  try {
    const r = await confirmPayment(db, id, {
      kind: "pago_total", amountMinor: p.amountMinor, method: "mercadopago", paidAt: p.approvedAt, idempotencyKey: key,
      internalNote: `Confirmado automáticamente · Mercado Pago ${p.id}`,
    }, SYSTEM, now);
    if (r.payment.status !== "confirmado") return "ya_confirmado"; // el dueño lo anuló: no se revive ni se toca el stock
    replayed = r.replayed;
  } catch (e) {
    if (!(e instanceof SaleError)) throw e;
    // Misma order ya registrada con otra fecha de actualización: es el mismo pago, no uno nuevo.
    const [same] = await db.select().from(orderPayments).where(eq(orderPayments.idempotencyKey, key));
    if (!same || same.inquiryId !== id || same.amountMinor !== p.amountMinor) return review("pedido", `Entraron ${formatARS(p.amountMinor)}, pero no se pudo registrar: ${e.message} Puede ser un pago repetido o un pedido cancelado.`);
    if (same.status !== "confirmado") return "ya_confirmado";
    replayed = true;
  }
  // También en los repetidos: si el intento anterior se cortó entre el cobro y el stock, acá se completa.
  const stock = await takeStockOnWalletPayment(db, id, p.id, now);
  if (stock.status === "sin_stock") await flagReview(db, id, p.id, "stock", `El pago quedó confirmado, pero no se pudo descontar el stock: ${stock.message}`, now);
  return replayed ? "ya_confirmado" : "confirmado";
}

/** Aviso de Mercado Pago: solo trae un número; el pago se lee de su API. Lanza si no se pudo consultar, para que Mercado Pago reintente. */
export async function settleWalletPayment(db: Db, paymentId: string, config: WalletApi, now = Date.now()): Promise<WalletOutcome> {
  const p = await fetchWalletPayment(paymentId, config);
  return p ? applyWalletPayment(db, p, now) : "ajeno";
}

/** Al volver al pedido: no espera el aviso, busca los pagos de esa referencia. Nunca lanza. */
export async function settleWalletOrder(db: Db, reference: string, config = walletConfig()): Promise<void> {
  if (!config) return;
  try {
    for (const p of await searchWalletPayments(reference, config)) if (p.status === "processed") await applyWalletPayment(db, p);
  } catch {
    console.error("[mercadopago] no se pudo comprobar el pago al volver al pedido"); // sin referencia ni datos personales
  }
}
