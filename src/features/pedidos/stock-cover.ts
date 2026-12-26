import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { appliedCosts, importAllocations, importParcels, importPurchaseSuggestions, inquiries, inquiryLines, lineDeliveries, orderEvents, orderLosses, orderLossLines, orderTracks, shipmentItems, wholesaleAdditions } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { freezeUnitCosts } from "@/features/costos/service";
import { SaleError } from "@/features/sales/errors";
import { sha, trackLock } from "./service";
import { isOwnStockLine, moveOrderStock } from "./stock-lines";
import { isStockCover, stockCoverId } from "./stock-cover-id";
import { stockAdditionBlock } from "./wholesale-additions";

/**
 * Cubrir con stock propio lo que un pedido mayorista ya tenía y todavía no se compró (25/12/2026).
 * - Las unidades pasan a una línea «de tu stock» al mismo precio: el total acordado y los pagos no cambian. El stock se descuenta en la misma transacción.
 * - Solo se cubre lo que no está asignado a una compra, en un envío, entregado ni perdido. Lo que faltó o llegó dañado sí se puede cubrir.
 * - Deshacerlo devuelve las unidades al stock y el producto vuelve a figurar por comprar.
 */
const key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Falta la clave de la operación.");
const CoverSchema = z.object({ lineId: z.number().int().positive(), quantity: z.number({ error: "Escribí cuántas unidades." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(999), idempotencyKey: key });
const ReleaseSchema = z.object({ lineId: z.number().int().positive(), idempotencyKey: key });
const Origin = z.array(z.object({ fromAddition: z.string().nullable() }));
type Q = Db | Tx;
type Line = typeof inquiryLines.$inferSelect;
const rule = (message: string): never => { throw new SaleError(409, "order_rule", message); };

/** Unidades de cada línea por encargo que todavía se pueden cubrir con stock. */
export async function coverableUnits(q: Q, lines: Line[]): Promise<Map<number, number>> {
  const own = lines.filter((l) => l.fulfillment === "mayorista");
  if (!own.length) return new Map();
  const ids = own.map((l) => l.id);
  const allocs = await q.select().from(importAllocations).where(inArray(importAllocations.orderLineId, ids));
  const [parcels, legacy, delivered, lost] = await Promise.all([
    allocs.length ? q.select().from(importParcels).where(inArray(importParcels.allocationId, allocs.map((a) => a.id))) : [],
    q.select().from(shipmentItems).where(inArray(shipmentItems.lineId, ids)),
    q.select().from(lineDeliveries).where(inArray(lineDeliveries.lineId, ids)),
    q.select({ lineId: orderLossLines.lineId, quantity: orderLossLines.quantity }).from(orderLossLines).innerJoin(orderLosses, eq(orderLosses.id, orderLossLines.lossId))
      .where(and(inArray(orderLossLines.lineId, ids), sql`${orderLosses.voidedAt} is null`)),
  ]);
  const sum = (rows: Array<{ lineId: number; quantity: number }>, id: number) => rows.filter((r) => r.lineId === id).reduce((n, r) => n + r.quantity, 0);
  return new Map(own.map((l) => {
    const bought = allocs.filter((a) => a.orderLineId === l.id).reduce((n, a) =>
      n + Math.max(0, a.quantity - parcels.filter((p) => p.allocationId === a.id).reduce((m, p) => m + p.missing + p.damaged, 0)), 0) + sum(legacy, l.id);
    return [l.id, Math.max(0, l.quantity - Math.max(bought, sum(delivered, l.id)) - sum(lost, l.id))];
  }));
}

/** Para la pantalla del pedido: cuántas unidades por línea se pueden cubrir (vacío si el pedido no lo admite). */
export async function orderCoverage(db: Db, inquiryId: string): Promise<Map<number, number>> {
  if (await stockAdditionBlock(db, inquiryId)) return new Map();
  return coverableUnits(db, await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId)));
}

/** Toma los candados del pedido y devuelve la línea vigente; null si la operación ya se había guardado. */
async function open(tx: Tx, inquiryId: string, lineId: number, opKey: string) {
  await lockKey(tx, `inquiry:${inquiryId}`);
  await trackLock(tx, inquiryId);
  const [done] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, opKey));
  if (done) return null;
  const block = await stockAdditionBlock(tx, inquiryId);
  if (block) return rule(block);
  const [line] = await tx.select().from(inquiryLines).where(and(eq(inquiryLines.id, lineId), eq(inquiryLines.inquiryId, inquiryId)));
  if (!line) throw new SaleError(404, "not_found", "Ese producto ya no está en el pedido. Actualizá la página.");
  return line;
}

async function close(tx: Tx, inquiryId: string, text: string, opKey: string, actor: Actor, now: number) {
  await tx.update(orderTracks).set({ updatedAt: sql`greatest(${now}::bigint, ${orderTracks.updatedAt} + 1)` }).where(eq(orderTracks.inquiryId, inquiryId));
  await tx.insert(orderEvents).values({ inquiryId, kind: "note", internalText: text, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey });
}

const MONEY = ["lineSubtotalMinor", "comboDiscountMinor", "transferDiscountMinor", "promotionDiscountMinor"] as const;

export async function coverLineFromStock(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = CoverSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0].message);
  const v = parsed.data;
  const opKey = `stock-cover:${inquiryId}:${v.idempotencyKey}`;
  return db.transaction(async (tx) => {
    const line = await open(tx, inquiryId, v.lineId, opKey);
    if (!line) return { replayed: true };
    if (line.fulfillment !== "mayorista") return rule("Ese producto ya sale de tu stock.");
    const room = (await coverableUnits(tx, [line])).get(line.id) ?? 0;
    if (v.quantity > room) return rule(room ? `De «${line.title}» faltan comprar ${room} unidades: no podés cubrir ${v.quantity}.` : `«${line.title}» ya tiene todas sus unidades compradas o entregadas.`);
    await moveOrderStock(tx, [{ productId: line.productId, delta: -v.quantity }], { inquiryId, reason: "se cubrió con tu stock" }, actor, now);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    const additionId = stockCoverId(inquiryId, v.idempotencyKey);
    // Registro sin importe: no suma nada al pedido, solo identifica las unidades y de dónde venían.
    const items = JSON.stringify([{ productId: line.productId, title: line.title, quantity: v.quantity, unitUsdMinor: line.unitPriceUsdMinor ?? 0, fromAddition: line.additionId }]);
    await tx.insert(wholesaleAdditions).values({ id: additionId, inquiryId, contentHash: sha(items), itemsJson: items, addedUsdMinor: 0, addedArsMinor: 0, beforeAgreedMinor: track.agreedMinor, afterAgreedMinor: track.agreedMinor,
      beforeAgreedUsdMinor: track.agreedUsdMinor, afterAgreedUsdMinor: track.agreedUsdMinor, reason: "Se cubrió con stock propio", occurredAt: now, createdAt: now, createdByEmail: actor.email });
    let lineId = line.id;
    if (v.quantity === line.quantity) {
      await tx.update(inquiryLines).set({ fulfillment: "stock", additionId }).where(eq(inquiryLines.id, line.id));
      await tx.update(importPurchaseSuggestions).set({ status: "descartada", resolvedAt: now }).where(and(eq(importPurchaseSuggestions.orderLineId, line.id), eq(importPurchaseSuggestions.status, "pendiente")));
    } else {
      const part = Object.fromEntries(MONEY.map((k) => [k, Math.round((line[k] * v.quantity) / line.quantity)])) as Record<(typeof MONEY)[number], number>;
      const rest = Object.fromEntries(MONEY.map((k) => [k, line[k] - part[k]])) as typeof part;
      const comboUnits = Math.min(line.comboUnits, v.quantity);
      const { id: _id, ...copy } = line;
      void _id;
      await tx.update(inquiryLines).set({ quantity: line.quantity - v.quantity, comboUnits: line.comboUnits - comboUnits, ...rest }).where(eq(inquiryLines.id, line.id));
      const [created] = await tx.insert(inquiryLines).values({ ...copy, ...part, comboUnits, quantity: v.quantity, fulfillment: "stock", additionId }).returning({ id: inquiryLines.id });
      lineId = created.id;
    }
    await freezeUnitCosts(tx, "order_line", [{ id: lineId, productId: line.productId }], now, inq.fxRate10k);
    await close(tx, inquiryId, `${v.quantity} × ${line.title} salen de tu stock en lugar de comprarse. El stock se descontó en el momento; el total del pedido no cambia.`, opKey, actor, now);
    return { replayed: false, lineId };
  });
}

export async function releaseStockCover(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = ReleaseSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0].message);
  const v = parsed.data;
  const opKey = `stock-release:${inquiryId}:${v.idempotencyKey}`;
  return db.transaction(async (tx) => {
    const line = await open(tx, inquiryId, v.lineId, opKey);
    if (!line) return { replayed: true };
    if (!isOwnStockLine(line) || !isStockCover(line.additionId)) return rule("Ese producto no se cubrió con tu stock.");
    const [delivered] = await tx.select({ id: lineDeliveries.id }).from(lineDeliveries).where(eq(lineDeliveries.lineId, line.id)).limit(1);
    if (delivered) return rule("Ya entregaste unidades de este producto: no se puede volver a «por comprar».");
    const [record] = await tx.select().from(wholesaleAdditions).where(eq(wholesaleAdditions.id, line.additionId!));
    const from = Origin.parse(JSON.parse(record.itemsJson))[0]?.fromAddition ?? null;
    await moveOrderStock(tx, [{ productId: line.productId, delta: line.quantity }], { inquiryId, reason: "vuelve a comprarse por encargo" }, actor, now);
    const others = await tx.select().from(inquiryLines).where(and(eq(inquiryLines.inquiryId, inquiryId), eq(inquiryLines.productId, line.productId), eq(inquiryLines.fulfillment, "mayorista"), ne(inquiryLines.id, line.id))).orderBy(inquiryLines.id);
    const twin = others.find((l) => l.additionId === from && l.unitPriceMinor === line.unitPriceMinor && l.unitPriceUsdMinor === line.unitPriceUsdMinor);
    // El costo que se tomó del stock deja de valer; uno cargado a mano se conserva si la línea sigue.
    const costs = and(eq(appliedCosts.refKind, "order_line"), eq(appliedCosts.refId, line.id));
    const [linked] = twin ? await tx.select({ id: importAllocations.id }).from(importAllocations).where(eq(importAllocations.orderLineId, line.id)).limit(1) : [];
    const [suggested] = twin ? await tx.select({ id: importPurchaseSuggestions.id }).from(importPurchaseSuggestions).where(eq(importPurchaseSuggestions.orderLineId, line.id)).limit(1) : [];
    const [lost] = twin ? await tx.select({ id: orderLossLines.id }).from(orderLossLines).where(eq(orderLossLines.lineId, line.id)).limit(1) : [];
    if (twin && !linked && !suggested && !lost) {
      const sum = Object.fromEntries(MONEY.map((k) => [k, twin[k] + line[k]])) as Record<(typeof MONEY)[number], number>;
      await tx.update(inquiryLines).set({ quantity: twin.quantity + line.quantity, comboUnits: twin.comboUnits + line.comboUnits, ...sum }).where(eq(inquiryLines.id, twin.id));
      await tx.delete(appliedCosts).where(costs);
      await tx.delete(inquiryLines).where(eq(inquiryLines.id, line.id));
    } else {
      await tx.delete(appliedCosts).where(and(costs, ne(appliedCosts.basis, "manual")));
      await tx.update(inquiryLines).set({ fulfillment: "mayorista", additionId: from }).where(eq(inquiryLines.id, line.id));
    }
    await close(tx, inquiryId, `${line.quantity} × ${line.title} volvieron a tu stock y quedan por comprar. El total del pedido no cambia.`, opKey, actor, now);
    return { replayed: false };
  });
}
