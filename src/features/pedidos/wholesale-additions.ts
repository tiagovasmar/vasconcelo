import { and, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminRecordArchives, importAllocations, importParcels, inquiries, inquiryEvents, inquiryLines, inquirySales, lineDeliveries, orderEvents, orderTracks, sales, shipmentItems, shipments, wholesaleAdditions } from "@/db/schema";
import { catalog } from "@/content/catalog";
import type { Actor } from "@/features/catalog/overrides";
import { toRate10k, usdToArsExactMinor } from "@/features/fx/convert";
import { formatUSD } from "@/features/fx/convert";
import { SaleError } from "@/features/sales/errors";
import { freezeUnitCosts } from "@/features/costos/service";
import { isRecordArchived } from "@/features/admin/record-archives";
import { moveOrderStock } from "./stock-lines";
import { isStockCover } from "./stock-cover-id";
import { sha, trackLock } from "./service";

const schema = z.object({
  /** «stock» = sale del stock propio en el acto; sin indicar = por encargo, como el resto del pedido. */
  source: z.enum(["encargo", "stock"]).default("encargo"),
  lines: z.array(z.object({ productId: z.string().min(1).max(80), quantity: z.number().int().min(1).max(999), unitUsdMinor: z.number().int().positive().max(100_000_000) })).min(1).max(30),
  reason: z.string().trim().min(3, "Indicá el motivo del agregado.").max(400),
  occurredAt: z.number().int().positive(), rateMinor: z.number().int().positive().max(100_000_000).optional(),
  expectedVersion: z.number().int().nonnegative(), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});
const departed = ["en_transito", "pendiente_revision", "recibido_argentina"];
const closed = [...departed, "enviado", "listo_retiro", "entregado"];

/** La etapa actual, el historial y los envíos reales deben coincidir: retroceder una etapa no reabre el pedido. */
export async function wholesaleAdditionBlock(db: Db | Tx, inquiryId: string): Promise<string | null> {
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (!track || track.kind !== "mayorista") return "Este pedido no es mayorista.";
  if (track.cancelledAt) return "El pedido está cancelado.";
  const [archived] = await db.select().from(adminRecordArchives).where(and(eq(adminRecordArchives.kind, "wholesale"), eq(adminRecordArchives.recordId, inquiryId), isNotNull(adminRecordArchives.archivedAt)));
  if (archived) return "El pedido está en Eliminados. Restauralo antes de modificarlo.";
  if (closed.includes(track.stage)) return "El pedido ya fue despachado hacia Argentina. Registrá los nuevos productos en otro pedido.";
  const [event] = await db.select({ id: orderEvents.id }).from(orderEvents).where(and(eq(orderEvents.inquiryId, inquiryId), inArray(orderEvents.kind, ["stage", "shipment", "delivery"]), inArray(orderEvents.stage, closed))).limit(1);
  if (event) return "El historial registra que este pedido ya salió hacia Argentina.";
  const [delivery] = await db.select({ id: lineDeliveries.id }).from(lineDeliveries).where(eq(lineDeliveries.inquiryId, inquiryId)).limit(1);
  if (delivery) return "El pedido ya registra entregas al cliente.";
  const linked = await db.select({ id: shipments.id }).from(shipmentItems).innerJoin(inquiryLines, eq(shipmentItems.lineId, inquiryLines.id)).innerJoin(shipments, eq(shipmentItems.shipmentId, shipments.id))
    .where(and(eq(inquiryLines.inquiryId, inquiryId), or(inArray(shipments.status, departed), isNotNull(shipments.transitAt), isNotNull(shipments.arrivedAt)))).limit(1);
  const imports = await db.select({ id: shipments.id }).from(importParcels).innerJoin(importAllocations, eq(importParcels.allocationId, importAllocations.id)).innerJoin(inquiryLines, eq(importAllocations.orderLineId, inquiryLines.id)).innerJoin(shipments, eq(importParcels.shipmentId, shipments.id))
    .where(and(eq(inquiryLines.inquiryId, inquiryId), or(inArray(shipments.status, departed), isNotNull(shipments.transitAt), isNotNull(shipments.arrivedAt)))).limit(1);
  if (linked.length || imports.length) return "Al menos un paquete de este pedido ya salió hacia Argentina.";
  const [sale] = await db.select({ id: sales.id }).from(inquirySales).innerJoin(sales, eq(inquirySales.saleId, sales.id)).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true))).limit(1);
  return sale ? "El pedido ya tiene una venta registrada. Cargá el agregado en otro pedido." : null;
}

/** Sumar productos del stock propio se puede en cualquier etapa: no viajan. Solo se frena si el pedido está cerrado o si una venta vinculada ya descuenta stock. */
export async function stockAdditionBlock(db: Db | Tx, inquiryId: string): Promise<string | null> {
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (!track || track.kind !== "mayorista") return "Este pedido no es mayorista.";
  if (track.cancelledAt) return "El pedido está cancelado.";
  if (await isRecordArchived(db, "wholesale", inquiryId)) return "El pedido está en Eliminados. Restauralo antes de modificarlo.";
  if (track.customerDeliveredAt || track.stage === "entregado") return "El pedido figura entregado. Registrá estos productos como una venta aparte.";
  const [sale] = await db.select({ id: sales.id }).from(inquirySales).innerJoin(sales, eq(inquirySales.saleId, sales.id)).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true))).limit(1);
  return sale ? "El pedido ya tiene una venta registrada. Cargá estos productos en otra venta." : null;
}

export async function listWholesaleAdditions(db: Db, inquiryId: string) {
  const rows = await db.select().from(wholesaleAdditions).where(eq(wholesaleAdditions.inquiryId, inquiryId)).orderBy(desc(wholesaleAdditions.createdAt));
  return rows.filter((row) => !isStockCover(row.id)).map((row) => ({ ...row, items: z.array(z.object({ title: z.string(), quantity: z.number(), unitUsdMinor: z.number() })).parse(JSON.parse(row.itemsJson)) }));
}

export async function addWholesaleProducts(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá los productos.");
  const input = parsed.data;
  if (input.occurredAt > now + 86_400_000) throw new SaleError(400, "invalid_input", "Cargá la fecha real del agregado.");
  const fromStock = input.source === "stock";
  const products = new Map(catalog.products.filter((p) => !p.retired && (fromStock || !p.addonOnly)).map((p) => [p.id, p]));
  if (new Set(input.lines.map((l) => l.productId)).size !== input.lines.length || input.lines.some((l) => !products.has(l.productId))) throw new SaleError(400, "invalid_input", "Revisá los productos; no repitas un producto en este agregado.");
  const id = `${inquiryId}:${input.idempotencyKey}`;
  const hash = sha(JSON.stringify({ lines: [...input.lines].sort((a, b) => a.productId.localeCompare(b.productId)), reason: input.reason, occurredAt: input.occurredAt, rateMinor: input.rateMinor ?? null, ...(fromStock ? { source: "stock" } : {}) }));
  return db.transaction(async (tx) => {
    await lockKey(tx, `inquiry:${inquiryId}`);
    await trackLock(tx, inquiryId);
    const [again] = await tx.select().from(wholesaleAdditions).where(eq(wholesaleAdditions.id, id));
    if (again) {
      if (again.contentHash !== hash) throw new SaleError(422, "idempotency_conflict", "Ese intento ya guardó otro agregado.");
      return { replayed: true, addedUsdMinor: again.addedUsdMinor };
    }
    const block = fromStock ? await stockAdditionBlock(tx, inquiryId) : await wholesaleAdditionBlock(tx, inquiryId);
    if (block) throw new SaleError(409, "order_rule", block);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    if (track.updatedAt !== input.expectedVersion) throw new SaleError(409, "stale", "El pedido cambió. Recargá y revisá el saldo antes de agregar productos.");
    const rate = inq.fxRate10k ?? (input.rateMinor ? toRate10k(input.rateMinor / 100) : null);
    const anchored = track.agreedMinor !== null && track.agreedUsdMinor !== null && track.agreedUsdMinor > 0;
    if (!rate && !anchored) throw new SaleError(400, "invalid_input", "Indicá una cotización para guardar los precios del agregado en USD.");
    const convert = (usd: number) => anchored ? Number((BigInt(usd) * BigInt(track.agreedMinor!) + BigInt(track.agreedUsdMinor!) / 2n) / BigInt(track.agreedUsdMinor!)) : usdToArsExactMinor(usd, rate!);
    const lines = input.lines.map((l) => ({ ...l, title: products.get(l.productId)!.title, unitArsMinor: convert(l.unitUsdMinor) }));
    const usd = lines.reduce((n, l) => n + l.quantity * l.unitUsdMinor, 0);
    const ars = lines.reduce((n, l) => n + l.quantity * l.unitArsMinor, 0);
    const nextArs = track.agreedMinor === null ? null : track.agreedMinor + ars;
    const nextUsd = track.agreedUsdMinor === null ? null : track.agreedUsdMinor + usd;
    if (!Number.isSafeInteger(ars) || ars > 100_000_000_000 || usd > 100_000_000 || (nextUsd !== null && nextUsd > 100_000_000) || (nextArs !== null && nextArs > 100_000_000_000)) throw new SaleError(400, "too_large", "El importe del agregado supera el máximo admitido.");
    await tx.insert(wholesaleAdditions).values({ id, inquiryId, contentHash: hash, itemsJson: JSON.stringify(lines), addedUsdMinor: usd, addedArsMinor: ars, beforeAgreedMinor: track.agreedMinor, beforeAgreedUsdMinor: track.agreedUsdMinor, afterAgreedMinor: nextArs, afterAgreedUsdMinor: nextUsd, reason: input.reason, occurredAt: input.occurredAt, createdAt: now, createdByEmail: actor.email });
    const inserted = await tx.insert(inquiryLines).values(lines.map((l) => { const p = products.get(l.productId)!; return { inquiryId, additionId: id, productId: p.id, sku: p.sku, title: p.title, language: p.language, quantity: l.quantity, fulfillment: fromStock ? "stock" : "mayorista", unitPriceUsdMinor: l.unitUsdMinor, unitPriceMinor: l.unitArsMinor, lineSubtotalMinor: l.unitArsMinor * l.quantity, baseCurrency: "USD" }; })).returning({ id: inquiryLines.id, productId: inquiryLines.productId });
    if (fromStock) {
      await moveOrderStock(tx, lines.map((l) => ({ productId: l.productId, delta: -l.quantity })), { inquiryId, reason: "agregado desde el stock" }, actor, now);
      await freezeUnitCosts(tx, "order_line", inserted, now, rate);
    }
    await tx.update(orderTracks).set({ agreedMinor: nextArs, agreedUsdMinor: nextUsd, updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
    const detail = `${fromStock ? "Agregado del stock disponible" : "Agregado posterior"}: ${lines.map((l) => `${l.quantity} × ${l.title}`).join(", ")}. Importe adicional: ${formatUSD(usd)}.`;
    await tx.insert(orderEvents).values({ inquiryId, kind: "products_added", publicText: detail, internalText: `Motivo: ${input.reason}. ${nextUsd !== null ? `Total acordado: ${formatUSD(track.agreedUsdMinor!)} → ${formatUSD(nextUsd)}.` : nextArs !== null ? `El total acordado aumentó ${ars / 100} ARS.` : "El importe final sigue pendiente de confirmación."} Los pagos anteriores se conservan.${fromStock ? " El stock se descontó en el momento." : ""}`, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: `wholesale-add:${id}` });
    await tx.insert(inquiryEvents).values({ inquiryId, kind: "products_added", detail, actorEmail: actor.email, createdAt: now });
    return { replayed: false, addedUsdMinor: usd };
  });
}
