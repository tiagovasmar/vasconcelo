import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { appliedCosts, inquiryLines, lineDeliveries, orderTracks, productOverrides, stockMovements, wholesaleOrderCosts } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { AdminError, writeStock, type Actor } from "@/features/catalog/overrides";
import { defaultStock } from "@/features/catalog/commercial";
import { SaleError } from "@/features/sales/errors";

/**
 * Productos del STOCK PROPIO dentro de un pedido mayorista (25/12/2026). El resto del pedido sigue siendo por encargo.
 * - Al agregarlos se descuenta el stock en el acto, en la misma transacción, y queda el movimiento con el número de pedido.
 * - Bajar la cantidad, quitar el producto o cancelar el pedido devuelve al stock lo que no se entregó, una sola vez.
 * - No pasan por compras, despachos ni la lista de compra: ya están en Argentina y se pueden entregar.
 * También entran así las unidades ya pedidas que se cubren con stock en lugar de comprarse (`stock-cover.ts`).
 * Son las líneas con `fulfillment = "stock"` con `additionId`: ninguna otra línea mayorista toca el stock.
 */
type Q = Db | Tx;
type Line = typeof inquiryLines.$inferSelect;
export const isOwnStockLine = (l: Pick<Line, "fulfillment" | "additionId">) => l.fulfillment === "stock" && l.additionId !== null;
const ownStock = (inquiryIds: string[]) => and(inArray(inquiryLines.inquiryId, inquiryIds), eq(inquiryLines.fulfillment, "stock"), isNotNull(inquiryLines.additionId));

/** Toma los productos en orden (evita interbloqueos) y mueve la diferencia: negativo = sale del stock; positivo = vuelve. Nunca queda negativo. */
export async function moveOrderStock(tx: Tx, moves: Array<{ productId: string; delta: number }>, info: { inquiryId: string; reason: string }, actor: Actor, now: number) {
  const total = new Map<string, number>();
  for (const m of moves) total.set(m.productId, (total.get(m.productId) ?? 0) + m.delta);
  for (const productId of [...total.keys()].sort((a, b) => a.localeCompare(b))) {
    const delta = total.get(productId)!;
    if (delta === 0) continue;
    const p = catalog.products.find((x) => x.id === productId);
    if (!p) throw new SaleError(404, "not_found", "Hay un producto que no existe en el catálogo.");
    await lockKey(tx, `override:${productId}`);
    const [row] = await tx.select().from(productOverrides).where(eq(productOverrides.productId, productId));
    const stock = row ? row.stockQuantity : defaultStock(p);
    const name = row?.title ?? p.title;
    if (delta < 0 && (stock ?? 0) + delta < 0) throw new SaleError(409, "insufficient_stock", stock ? `De «${name}» tenés ${stock} en stock y querés usar ${-delta}.` : `«${name}» no tiene stock cargado.`);
    const after = (stock ?? 0) + delta;
    try {
      const w = await writeStock(tx, p, row, after, actor, `${actor.email} (pedido mayorista ${info.inquiryId})`, now, delta > 0);
      await tx.insert(stockMovements).values({ productId, sku: p.sku, title: name, kind: "ajuste", delta, stockBefore: stock, stockAfter: after,
        reason: `Pedido mayorista ${info.inquiryId}: ${info.reason}`, saleId: null, userId: actor.id, userEmail: actor.email, createdAt: w.version });
    } catch (e) {
      if (e instanceof AdminError) throw new SaleError(e.status, "invalid_input", e.message);
      throw e;
    }
  }
}

/** Unidades de stock propio que el pedido tiene descontadas ahora (0 si está cancelado: ya volvieron). */
export async function ownStockUnits(q: Q, inquiryId: string): Promise<number> {
  const [r] = await q.select({ n: sql<number>`coalesce(sum(${inquiryLines.quantity}), 0)::int` }).from(inquiryLines)
    .innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiryLines.inquiryId)).where(and(ownStock([inquiryId]), sql`${orderTracks.cancelledAt} is null`));
  return r.n;
}

/** Al cancelar: vuelve al stock lo que no se entregó. El pedido se cancela una sola vez, con su candado tomado. */
export async function returnOrderStock(tx: Tx, inquiryId: string, actor: Actor, now: number): Promise<number> {
  const lines = await tx.select().from(inquiryLines).where(ownStock([inquiryId]));
  if (!lines.length) return 0;
  const delivered = await tx.select({ lineId: lineDeliveries.lineId, n: sql<number>`sum(${lineDeliveries.quantity})::int` }).from(lineDeliveries)
    .where(inArray(lineDeliveries.lineId, lines.map((l) => l.id))).groupBy(lineDeliveries.lineId);
  const moves = lines.map((l) => ({ productId: l.productId, delta: Math.max(0, l.quantity - (delivered.find((d) => d.lineId === l.id)?.n ?? 0)) }));
  await moveOrderStock(tx, moves, { inquiryId, reason: "se canceló y volvió al stock" }, actor, now);
  return moves.reduce((n, m) => n + m.delta, 0);
}

type WholesaleCost = typeof wholesaleOrderCosts.$inferSelect;
export const STOCK_COST_SOURCE = "stock-propio";
/** Marca que falta el costo de algún producto de stock: el resultado del pedido queda «preliminar», nunca con costo cero. */
export const STOCK_COST_PENDING = "stock_sin_costo";

/**
 * Costo de los productos de stock propio para el margen del pedido. Es el costo completo por unidad que se guardó al agregarlos (ya incluye envío e impuestos).
 * Va aparte de la mercadería, el envío y la aduana de lo encargado, para no dar por completo un costo que falta.
 */
export async function ownStockCosts(q: Q, inquiryIds: string[], now = Date.now()): Promise<Map<string, WholesaleCost[]>> {
  const out = new Map<string, WholesaleCost[]>();
  if (!inquiryIds.length) return out;
  const lines = await q.select().from(inquiryLines).where(inArray(inquiryLines.inquiryId, inquiryIds));
  const own = lines.filter(isOwnStockLine);
  if (!own.length) return out;
  const costs = await q.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, "order_line"), inArray(appliedCosts.refId, own.map((l) => l.id))));
  for (const inquiryId of new Set(own.map((l) => l.inquiryId))) {
    const mine = own.filter((l) => l.inquiryId === inquiryId);
    const unit = (l: Line) => costs.find((c) => c.refId === l.id)?.unitCostMinor;
    const amount = mine.reduce((n, l) => n + (unit(l) ?? 0) * l.quantity, 0);
    const known = mine.every((l) => unit(l) !== undefined);
    const onlyStock = lines.filter((l) => l.inquiryId === inquiryId).every(isOwnStockLine);
    const entry = (category: string, ars: number, note: string): WholesaleCost => ({ id: `stock:${inquiryId}:${category}`, inquiryId, category, currency: "ARS", amountMinor: ars, arsMinor: ars,
      exchangeRateMinor: null, paidAt: now, note, createdAt: now, createdByEmail: STOCK_COST_SOURCE, voidedAt: null, voidReason: null, voidedByEmail: null });
    out.set(inquiryId, [
      ...(amount > 0 ? [entry("stock", amount, "Costo de los productos de tu stock")] : []),
      ...(!known ? [entry(STOCK_COST_PENDING, 0, "Falta el costo de un producto de tu stock")] : []),
      // Sin nada encargado no hay compra, envío ni aduana por separado: el costo del stock ya los incluye.
      ...(onlyStock && known ? ["mercaderia", "envio", "aduana"].map((c) => entry(c, 0, "Incluido en el costo del stock")) : []),
    ]);
  }
  return out;
}
