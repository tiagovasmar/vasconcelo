import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { customerCreditEntries, inquiries, orderEvents, orderPayments, orderTracks } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";
import { creditBalances } from "./service";
import { advanceFromFacts, paymentTotals } from "@/features/pedidos/service";
import { rank, senaFor, type TrackKind } from "@/features/pedidos/etapas";
import { usdOrderPayment } from "@/features/pedidos/payment-money";
import { queueMetaPurchase } from "@/features/meta/server";

export const creditSourceTotal = async (tx: Db | Tx, inquiryId: string) => {
  const [row] = await tx.select({ n: sql<string>`coalesce(sum(${customerCreditEntries.arsMinor}), 0)` }).from(customerCreditEntries).where(eq(customerCreditEntries.sourceInquiryId, inquiryId));
  return Number(row.n);
};
const inputSchema = z.object({ currency: z.enum(["ARS", "USD"]), amountMinor: z.number().int().positive().max(100_000_000_000), occurredAt: z.number().int().positive(), note: z.string().trim().min(3).max(400), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) });

export async function applyCustomerCredit(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá moneda, importe, fecha y motivo de la aplicación.");
  const input = parsed.data;
  if (input.occurredAt > now + 86_400_000) throw new SaleError(400, "invalid_input", "Indicá la fecha real de la aplicación.");
  const id = `credit-use:${input.idempotencyKey}`;
  return db.transaction(async (tx) => {
    await lockKey(tx, `track:${inquiryId}`);
    const [order] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (!order?.customerId || !track) throw new SaleError(409, "order_rule", "Asociá el pedido a un cliente antes de aplicar saldo.");
    await lockKey(tx, `customer-credit:${order.customerId}`);
    const [again] = await tx.select().from(customerCreditEntries).where(eq(customerCreditEntries.id, id));
    if (again) {
      if (again.customerId !== order.customerId || again.targetInquiryId !== inquiryId || again.currency !== input.currency || again.amountMinor !== -input.amountMinor || again.note !== input.note || again.occurredAt !== input.occurredAt) throw new SaleError(422, "idempotency_conflict", "Ese intento ya aplicó otro saldo.");
      return { replayed: true };
    }
    if (track.cancelledAt || track.agreedMinor === null) throw new SaleError(409, "order_rule", "El pedido debe estar activo y tener un importe acordado.");
    const available = await creditBalances(tx, order.customerId);
    if (available[input.currency] < input.amountMinor) throw new SaleError(409, "order_rule", "El cliente no tiene saldo suficiente en esa moneda.");
    const before = await paymentTotals(tx, inquiryId);
    const usd = input.currency === "USD" ? usdOrderPayment(input.amountMinor, { agreedMinor: track.agreedMinor, agreedUsdMinor: track.agreedUsdMinor, rate10k: order.fxRate10k }, before.confirmedMinor) : null;
    if (input.currency === "USD" && !usd) throw new SaleError(409, "order_rule", "Guardá una cotización histórica en este pedido antes de aplicar saldo en USD.");
    const amount = usd?.amountMinor ?? input.amountMinor;
    if (amount <= 0 || before.confirmedMinor + amount > track.agreedMinor) throw new SaleError(409, "order_rule", "El saldo aplicado no puede superar lo que falta pagar del pedido.");
    await tx.insert(customerCreditEntries).values({ id, customerId: order.customerId, kind: "apply_order", currency: input.currency, amountMinor: -input.amountMinor, arsMinor: -amount, targetInquiryId: inquiryId, note: input.note, occurredAt: input.occurredAt, createdAt: now, createdByEmail: actor.email });
    const paymentId = `CR-${createHash("sha256").update(id).digest("hex").slice(0, 24)}`;
    await tx.insert(orderPayments).values({ id: paymentId, inquiryId, kind: "otro", amountMinor: amount, currency: input.currency, amountUsdMinor: input.currency === "USD" ? input.amountMinor : null, exchangeRate10k: usd?.exchangeRate10k ?? null, method: "saldo_a_favor", creditEntryId: id, status: "confirmado", paidAt: input.occurredAt, internalNote: input.note, idempotencyKey: id, createdAt: now, createdByEmail: actor.email });
    await tx.insert(orderEvents).values({ inquiryId, kind: "credit", publicText: `Aplicamos saldo a favor: ${input.currency} ${(input.amountMinor / 100).toFixed(2)}.`, internalText: `${input.note}. No es un ingreso nuevo.`, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: id });
    const kind = track.kind as TrackKind; const deposit = senaFor(track.agreedMinor, kind, track.agreedUsdMinor);
    if (kind !== "stock" && deposit !== null && before.confirmedMinor + amount >= deposit && rank(kind, track.stage) >= rank(kind, "confirmado_tienda") && rank(kind, track.stage) < rank(kind, "sena_confirmada")) await advanceFromFacts(tx, inquiryId, "sena_confirmada", input.occurredAt, actor, now, id, "La seña quedó cubierta con saldo a favor.");
    if (before.confirmedMinor + amount >= track.agreedMinor) await queueMetaPurchase(tx, inquiryId, track.agreedUsdMinor ?? track.agreedMinor, track.agreedUsdMinor !== null ? "USD" : "ARS", input.occurredAt, now);
    return { replayed: false };
  });
}

export async function reverseCreditApplication(tx: Tx, payment: typeof orderPayments.$inferSelect, reason: string, actor: Actor, now: number) {
  if (!payment.creditEntryId) return;
  const [entry] = await tx.select().from(customerCreditEntries).where(eq(customerCreditEntries.id, payment.creditEntryId));
  if (!entry) throw new SaleError(409, "order_rule", "No se encontró el movimiento de saldo del pago.");
  await lockKey(tx, `customer-credit:${entry.customerId}`);
  await tx.insert(customerCreditEntries).values({ id: `credit-reverse:${entry.id}`, customerId: entry.customerId, kind: "reverse_application", currency: entry.currency, amountMinor: -entry.amountMinor, arsMinor: -entry.arsMinor, targetInquiryId: entry.targetInquiryId, reversesId: entry.id, note: reason, occurredAt: now, createdAt: now, createdByEmail: actor.email }).onConflictDoNothing();
}
