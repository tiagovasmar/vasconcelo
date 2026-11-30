import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { customerCreditEntries, inquiries, inquiryLines, orderEvents, orderLosses, orderLossLines, orderPayments, orderRefunds, orderTracks } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";
import { toRate10k, usdToArsExactMinor } from "@/features/fx/convert";
import { lineProgress, paymentTotals } from "@/features/pedidos/service";
import { creditBalances, resolveCustomer } from "./service";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";

const inputSchema = z.object({
  lines: z.array(z.object({ lineId: z.number().int().positive(), quantity: z.number().int().positive().max(9999) })).min(1).max(100),
  alreadyInArgentina: z.boolean().default(false), occurredAt: z.number().int().positive(), reason: z.string().trim().min(5).max(500), reference: z.string().trim().max(160).optional(),
  costCurrency: z.enum(["ARS", "USD"]), costMinor: z.number().int().nonnegative().max(100_000_000_000), exchangeRateMinor: z.number().int().positive().max(100_000_000).optional(),
  revenueAmountMinor: z.number().int().nonnegative().max(100_000_000_000).optional(),
  credits: z.array(z.object({ currency: z.enum(["ARS", "USD"]), amountMinor: z.number().int().nonnegative().max(100_000_000_000) })).max(2).default([]),
  allowCreditOverride: z.boolean().default(false),
  customerId: z.string().optional(), expectedVersion: z.number().int().nonnegative(), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});

export function listOrderLosses(db: Db, inquiryId: string) { return db.select().from(orderLosses).where(eq(orderLosses.inquiryId, inquiryId)).orderBy(desc(orderLosses.occurredAt)); }

export async function recordOrderLoss(db: Db, inquiryId: string, raw: unknown, actor: Actor, now = Date.now()) {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá las unidades y los importes de la pérdida.");
  const input = parsed.data;
  if (input.occurredAt > now + 86_400_000 || new Set(input.lines.map((l) => l.lineId)).size !== input.lines.length || new Set(input.credits.map((c) => c.currency)).size !== input.credits.length) throw new SaleError(400, "invalid_input", "Revisá la fecha y no repitas artículos ni monedas.");
  const id = `loss:${input.idempotencyKey}`;
  const { expectedVersion: _version, allowCreditOverride, ...hashInput } = input;
  void _version;
  const hash = createHash("sha256").update(JSON.stringify({ ...hashInput, ...(allowCreditOverride ? { allowCreditOverride: true } : {}) })).digest("hex");
  return db.transaction(async (tx) => {
    await lockKey(tx, `inquiry:${inquiryId}`); await lockKey(tx, `track:${inquiryId}`);
    const [again] = await tx.select().from(orderLosses).where(eq(orderLosses.id, id));
    if (again) { if (again.inquiryId !== inquiryId || again.contentHash !== hash) throw new SaleError(422, "idempotency_conflict", "Esa operación ya registró otra pérdida."); return { replayed: true, customerId: again.customerId }; }
    const [order] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (!order || !track || track.kind !== "mayorista") throw new SaleError(404, "not_found", "Pedido mayorista no encontrado.");
    if (track.cancelledAt || track.stage === "entregado") throw new SaleError(409, "order_rule", "El pedido ya está cerrado. No se puede registrar otra pérdida.");
    if (track.updatedAt !== input.expectedVersion) throw new SaleError(409, "stale", "El pedido cambió. Recargá antes de registrar la pérdida.");
    if (track.agreedMinor === null) throw new SaleError(409, "order_rule", "Confirmá el importe del pedido antes de dar de baja una parte de la venta.");
    if (order.customerId && input.customerId && order.customerId !== input.customerId) throw new SaleError(409, "order_rule", "Asociá primero el pedido al cliente correcto.");
    const customer = await resolveCustomer(tx, { customerId: order.customerId ?? input.customerId, customer: !order.customerId && !input.customerId ? { name: order.contactName ?? "Cliente del pedido", phone: order.contactPhone } : undefined }, actor.email, now);
    if (!customer) throw new SaleError(409, "order_rule", "Asociá un cliente al pedido.");
    await lockKey(tx, `customer-credit:${customer.id}`);
    const progress = await lineProgress(tx, inquiryId);
    for (const item of input.lines) {
      const line = progress.find((l) => l.lineId === item.lineId);
      if (!line || item.quantity > line.quantity - line.delivered - (line.lost ?? 0) || (input.alreadyInArgentina && item.quantity > line.deliverable)) throw new SaleError(409, "order_rule", "Las unidades perdidas superan las unidades pendientes de ese artículo.");
    }
    const all = await tx.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId));
    const remaining = progress.reduce((n, l) => n + l.quantity - (l.lost ?? 0), 0);
    const units = input.lines.reduce((n, l) => n + l.quantity, 0);
    const full = units === remaining && progress.every((l) => l.delivered === 0);
    const usePrices = all.every((l) => (track.agreedUsdMinor !== null ? l.unitPriceUsdMinor : l.unitPriceMinor) && (track.agreedUsdMinor !== null ? l.unitPriceUsdMinor! : l.unitPriceMinor) > 0);
    const weight = (id: number) => usePrices ? (track.agreedUsdMinor !== null ? all.find((l) => l.id === id)!.unitPriceUsdMinor! : all.find((l) => l.id === id)!.unitPriceMinor) : 1;
    const totalWeight = progress.reduce((n, l) => n + weight(l.lineId) * (l.quantity - (l.lost ?? 0)), 0);
    const ratio = full ? 1 : input.lines.reduce((n, l) => n + weight(l.lineId) * l.quantity, 0) / totalWeight;
    const base = track.agreedUsdMinor ?? track.agreedMinor;
    const cut = input.revenueAmountMinor ?? Math.round(base * ratio);
    if (cut > base || (full && cut !== base)) throw new SaleError(400, "invalid_input", "La baja comercial supera el importe pendiente del pedido o no cubre la pérdida total.");
    const reversedUsd = track.agreedUsdMinor !== null ? cut : null;
    const reversedArs = full ? track.agreedMinor : track.agreedUsdMinor ? Math.round(cut * track.agreedMinor / track.agreedUsdMinor) : cut;
    const rate = input.exchangeRateMinor ? toRate10k(input.exchangeRateMinor / 100) : order.fxRate10k;
    if (input.costCurrency === "USD" && !rate) throw new SaleError(400, "invalid_input", "Indicá la cotización usada para contabilizar el costo perdido en USD.");
    const costArs = input.costCurrency === "ARS" ? input.costMinor : usdToArsExactMinor(input.costMinor, rate!);
    if (!Number.isSafeInteger(costArs) || costArs > 100_000_000_000) throw new SaleError(400, "too_large", "El costo está fuera del rango permitido.");
    const payments = await tx.select().from(orderPayments).where(and(eq(orderPayments.inquiryId, inquiryId), eq(orderPayments.status, "confirmado")));
    const previous = await tx.select().from(customerCreditEntries).where(eq(customerCreditEntries.sourceInquiryId, inquiryId));
    const refunds = await tx.select({ n: sql<string>`coalesce(sum(${orderRefunds.amountMinor}),0)` }).from(orderRefunds).where(and(eq(orderRefunds.inquiryId, inquiryId), eq(orderRefunds.status, "reintegrado")));
    let availableArs = Math.max(0, (await paymentTotals(tx, inquiryId)).confirmedMinor - Number(refunds[0].n));
    const grants = input.credits.filter((c) => c.amountMinor > 0).map((credit) => {
      const paid = payments.filter((p) => p.currency === credit.currency);
      const native = paid.reduce((n, p) => n + (credit.currency === "USD" ? p.amountUsdMinor ?? 0 : p.amountMinor), 0) - previous.filter((p) => p.currency === credit.currency).reduce((n, p) => n + p.amountMinor, 0);
      const booked = paid.reduce((n, p) => n + p.amountMinor, 0) - previous.filter((p) => p.currency === credit.currency).reduce((n, p) => n + p.arsMinor, 0);
      const creditRate = order.fxRate10k;
      if (credit.currency === "USD" && native <= 0 && !creditRate) throw new SaleError(400, "invalid_input", "El pedido necesita una cotización histórica para registrar saldo en USD.");
      const ars = credit.currency === "ARS" ? credit.amountMinor : native > 0 ? Math.round(credit.amountMinor * booked / native) : usdToArsExactMinor(credit.amountMinor, creditRate!);
      if (!Number.isSafeInteger(ars) || ars <= 0 || ars > 100_000_000_000) throw new SaleError(400, "invalid_input", "Revisá el importe y la cotización del saldo a favor.");
      if ((credit.amountMinor > native || ars > availableArs) && !input.allowCreditOverride) {
        const maxNative = Math.max(0, Math.min(native, booked > 0 ? Math.floor(availableArs * native / booked) : 0));
        throw new SaleError(409, "order_rule", `El saldo en ${credit.currency} supera los pagos disponibles en esa moneda: ${credit.currency === "USD" ? formatUSD(maxNative) : formatARS(maxNative)}. Podés otorgarlo igualmente confirmando la advertencia de saldo adicional o cambio de moneda.`);
      }
      const fundedArs = Math.min(ars, availableArs);
      const fundedNative = fundedArs === ars ? credit.amountMinor : Math.floor(credit.amountMinor * fundedArs / ars);
      // Solo la parte respaldada por pagos se libera del pedido original.
      // El resto es crédito comercial, no dinero recibido ni otro pago.
      const bookedFunded = fundedNative === 0 ? 0 : fundedArs;
      availableArs -= bookedFunded;
      return { ...credit, ars, fundedArs: bookedFunded, fundedNative, extraNative: credit.amountMinor - fundedNative, extraArs: ars - bookedFunded };
    });
    await tx.insert(orderLosses).values({ id, inquiryId, customerId: customer.id, contentHash: hash, occurredAt: input.occurredAt, reason: input.reason, reference: input.reference || null, fullOrder: full, revenueMinor: reversedArs, revenueUsdMinor: reversedUsd, costCurrency: input.costCurrency, costOriginalMinor: input.costMinor, costArsMinor: costArs, exchangeRate10k: rate, createdAt: now, createdByEmail: actor.email });
    await tx.insert(orderLossLines).values(input.lines.map((l) => ({ lossId: id, lineId: l.lineId, quantity: l.quantity, arrivedQuantity: input.alreadyInArgentina ? l.quantity : 0 })));
    for (const grant of grants) {
      if (grant.fundedNative > 0) await tx.insert(customerCreditEntries).values({ id: `loss-credit:${id}:${grant.currency}`, customerId: customer.id, kind: "loss_credit", currency: grant.currency, amountMinor: grant.fundedNative, arsMinor: grant.fundedArs, sourceInquiryId: inquiryId, lossId: id, note: `Pago conservado por pérdida${input.allowCreditOverride ? " con moneda/importe confirmado por el dueño" : ""}. ${input.reason}`, occurredAt: input.occurredAt, createdAt: now, createdByEmail: actor.email });
      if (grant.extraNative > 0) await tx.insert(customerCreditEntries).values({ id: `loss-extra:${id}:${grant.currency}`, customerId: customer.id, kind: "goodwill_credit", currency: grant.currency, amountMinor: grant.extraNative, arsMinor: grant.extraArs, lossId: id, note: `Crédito adicional otorgado sobre lo cobrado; no es un ingreso. Pedido ${inquiryId}. ${input.reason}`, occurredAt: input.occurredAt, createdAt: now, createdByEmail: actor.email });
    }
    await tx.update(inquiries).set({ customerId: customer.id }).where(eq(inquiries.id, inquiryId));
    await tx.update(orderTracks).set({ agreedMinor: track.agreedMinor - reversedArs, agreedUsdMinor: track.agreedUsdMinor === null ? null : track.agreedUsdMinor - (reversedUsd ?? 0), cancelledAt: full ? input.occurredAt : null, updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "loss", publicText: `Registramos la pérdida de ${units} unidades${full ? " del pedido completo" : ""}.${grants.length ? " El importe acordado como saldo a favor quedó guardado para próximos pedidos." : ""}`, internalText: `${input.reason}. Referencia: ${input.reference || "sin referencia"}. Baja comercial ARS ${reversedArs / 100}. Costo perdido ${input.costCurrency} ${input.costMinor / 100}. No se devuelve stock.`, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: id });
    return { replayed: false, customerId: customer.id };
  });
}

export async function voidOrderLoss(db: Db, inquiryId: string, raw: unknown, actor: Actor, now = Date.now()) {
  const parsed = z.object({ lossId: z.string().min(1).max(100), reason: z.string().trim().min(5).max(400) }).safeParse(raw);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Indicá la pérdida y el motivo de la corrección.");
  const input = parsed.data;
  return db.transaction(async (tx) => {
    await lockKey(tx, `inquiry:${inquiryId}`); await lockKey(tx, `track:${inquiryId}`);
    const [loss] = await tx.select().from(orderLosses).where(and(eq(orderLosses.id, input.lossId), eq(orderLosses.inquiryId, inquiryId)));
    if (!loss) throw new SaleError(404, "not_found", "La pérdida no pertenece a este pedido.");
    if (loss.voidedAt !== null) return { replayed: true };
    await lockKey(tx, `customer-credit:${loss.customerId}`);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (track.stage === "entregado") throw new SaleError(409, "order_rule", "El pedido ya tiene su entrega cerrada. Revisá las entregas antes de revertir la pérdida.");
    const grants = await tx.select().from(customerCreditEntries).where(and(eq(customerCreditEntries.lossId, loss.id), inArray(customerCreditEntries.kind, ["loss_credit", "goodwill_credit"])));
    const balances = await creditBalances(tx, loss.customerId);
    for (const currency of ["ARS", "USD"] as const) if (balances[currency] < grants.filter((g) => g.currency === currency).reduce((n, g) => n + g.amountMinor, 0)) throw new SaleError(409, "order_rule", "El saldo a favor ya se usó. Anulá primero su aplicación en el pedido de destino para poder corregir la pérdida.");
    for (const grant of grants) await tx.insert(customerCreditEntries).values({ id: `loss-reverse:${grant.id}`, customerId: loss.customerId, kind: grant.kind === "goodwill_credit" ? "goodwill_credit_reversal" : "loss_credit_reversal", currency: grant.currency, amountMinor: -grant.amountMinor, arsMinor: -grant.arsMinor, sourceInquiryId: grant.sourceInquiryId, lossId: loss.id, reversesId: grant.id, note: input.reason, occurredAt: now, createdAt: now, createdByEmail: actor.email });
    await tx.update(orderLosses).set({ voidedAt: now, voidReason: input.reason, voidedByEmail: actor.email }).where(eq(orderLosses.id, loss.id));
    await tx.update(orderTracks).set({ agreedMinor: (track.agreedMinor ?? 0) + loss.revenueMinor, agreedUsdMinor: track.agreedUsdMinor === null ? null : track.agreedUsdMinor + (loss.revenueUsdMinor ?? 0), cancelledAt: loss.fullOrder && track.cancelledAt === loss.occurredAt ? null : track.cancelledAt, updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "loss_reversal", publicText: "Corregimos el registro de una pérdida del pedido.", internalText: input.reason, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey: `loss-reverse:${loss.id}` });
    return { replayed: false };
  });
}
