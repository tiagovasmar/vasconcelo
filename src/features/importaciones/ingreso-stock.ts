import { and, eq, inArray, like, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminSettings, costPurchaseItems, importAllocations, importParcels, importReceipts, inquiryLines, shipments, stockMovements } from "@/db/schema";
import { catalog } from "@/content/catalog";
import type { Actor } from "@/features/catalog/overrides";
import { moveStockInTransaction } from "@/features/sales/service";
import { SaleError } from "@/features/sales/errors";
import { sha, trackLock } from "@/features/pedidos/service";
import { productTitles } from "./internal-articles";
import { receiveGroupedDispatch, receiveParcel, receiveShipment } from "./service";

/**
 * Ingreso al stock de un despacho a Argentina (25/12/2026):
 * - al guardar los impuestos pagados, la mercadería se da por recibida y el stock propio queda disponible en el momento (lo de cada cliente sigue apartado para su pedido);
 * - cuando llega el paquete se corrige lo que haga falta: dañadas, faltantes y sobrantes. Son valores finales, no sumas: guardar dos veces lo mismo no cambia nada.
 */
const key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const conflict = (message: string): never => { throw new SaleError(409, "order_rule", message); };

/** Unidades de compras que el despacho todavía tiene sin revisar. */
async function pendingUnits(q: Db | Tx, shipmentId: string): Promise<number> {
  const [r] = await q.select({ n: sql<number>`coalesce(sum(${importParcels.quantity} - ${importParcels.accepted} - ${importParcels.damaged} - ${importParcels.missing}), 0)::int` })
    .from(importParcels).where(eq(importParcels.shipmentId, shipmentId));
  return r.n;
}

const countKey = (shipmentId: string) => `conteo_despacho:${shipmentId}`;

/** Se llama después de guardar los impuestos: pide el conteo y, con la casilla marcada, pasa la mercadería al stock. Sin impuestos, hacia Miami o sin nada pendiente, no hace nada. */
export async function receiveAfterTaxes(db: Db, shipmentId: string, body: Record<string, unknown>, actor: Actor, now = Date.now()): Promise<{ received: number }> {
  const [shipment] = await db.select().from(shipments).where(eq(shipments.id, shipmentId));
  if (!shipment || shipment.leg === "miami" || !shipment.customsMinor) return { received: 0 };
  const units = await pendingUnits(db, shipmentId);
  if (!units) return { received: 0 };
  // Desde ahora el Inicio pide contar lo que llegó, hasta que el dueño confirme.
  await db.insert(adminSettings).values({ key: countKey(shipmentId), value: String(now), updatedAt: now, updatedByEmail: actor.email }).onConflictDoNothing();
  if (body.toStock !== true) return { received: 0 };
  try {
    await receiveGroupedDispatch(db, { shipmentId, idempotencyKey: body.idempotencyKey }, actor, now);
  } catch (e) {
    if (e instanceof SaleError) throw new SaleError(e.status, e.code, `Los impuestos quedaron guardados, pero la mercadería no pasó al stock: ${e.message}`);
    throw e;
  }
  return { received: units };
}

const extraPrefix = (shipmentId: string) => `Sobrante del despacho ${shipmentId}: `;

/** Unidades de más ya registradas, por despacho y producto. */
export async function dispatchExtras(q: Db | Tx, shipmentIds: string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!shipmentIds.length) return out;
  const rows = await q.select({ productId: stockMovements.productId, reason: stockMovements.reason, delta: stockMovements.delta }).from(stockMovements)
    .where(sql`${stockMovements.reason} like 'Sobrante del despacho %'`);
  for (const id of shipmentIds) {
    const mine = rows.filter((r) => r.reason.startsWith(extraPrefix(id)));
    if (!mine.length) continue;
    const totals = new Map<string, number>();
    for (const r of mine) totals.set(r.productId, (totals.get(r.productId) ?? 0) + r.delta);
    out.set(id, totals);
  }
  return out;
}

const qty = z.number({ error: "Escribí la cantidad." }).int("Las cantidades son números enteros.").min(0, "Las cantidades no pueden ser negativas.").max(100_000);
const CorrectionSchema = z.object({
  shipmentId: z.string().min(1).max(80), operationKey: key,
  reason: z.string().trim().min(3, "Contá qué pasó (por ejemplo, «faltó una caja»).").max(120),
  lines: z.array(z.object({ parcelId: z.number().int().positive(), expectedRevision: z.number().int().nonnegative(), damaged: qty, missing: qty })).max(200).default([]),
  /** Total de unidades de más por producto (0 = no sobró). `expected` = lo que mostraba la pantalla. */
  extras: z.array(z.object({ productId: z.string().min(1).max(80), quantity: qty, expected: qty })).max(60).default([]),
});

export async function correctDispatch(db: Db | Tx, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = CorrectionSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la corrección.");
  const v = parsed.data;
  if (new Set(v.lines.map((l) => l.parcelId)).size !== v.lines.length || new Set(v.extras.map((e) => e.productId)).size !== v.extras.length) throw new SaleError(400, "invalid_input", "Un producto aparece dos veces.");
  return db.transaction(async (tx) => {
    // Mismo orden de candados que la recepción: despacho → compras → pedidos → productos.
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!shipment) throw new SaleError(404, "not_found", "El despacho no existe.");
    if (shipment.leg === "miami" || shipment.status !== "recibido_argentina") return conflict("Primero registrá la llegada del despacho a Argentina.");
    const parcels = await tx.select({ parcel: importParcels, purchaseId: costPurchaseItems.purchaseId, productId: costPurchaseItems.productId, orderLineId: importAllocations.orderLineId }).from(importParcels)
      .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .where(eq(importParcels.shipmentId, v.shipmentId)).orderBy(importParcels.id);
    for (const id of [...new Set(parcels.map((p) => p.purchaseId))].sort()) await lockKey(tx, `cost-purchase:${id}`);
    const lineIds = parcels.flatMap((p) => p.orderLineId === null ? [] : [p.orderLineId]);
    const orders = lineIds.length ? await tx.selectDistinct({ id: inquiryLines.inquiryId }).from(inquiryLines).where(inArray(inquiryLines.id, lineIds)).orderBy(inquiryLines.inquiryId) : [];
    for (const order of orders) await trackLock(tx, order.id);
    for (const id of [...new Set([...parcels.map((p) => p.productId), ...v.extras.map((e) => e.productId)])].sort()) await lockKey(tx, `override:${id}`);

    let changed = 0;
    let replayed = 0;
    const receiptKey = (parcelId: number) => sha(`dispatch-fix:${v.operationKey}:${parcelId}`).slice(0, 48);
    for (const line of v.lines) {
      const row = parcels.find((p) => p.parcel.id === line.parcelId);
      if (!row) return conflict("Un renglón ya no está en este despacho. Actualizá la página.");
      const [done] = await tx.select({ key: importReceipts.operationKey }).from(importReceipts).where(and(eq(importReceipts.operationKey, receiptKey(line.parcelId)), eq(importReceipts.parcelId, line.parcelId)));
      if (done) { replayed++; continue; }
      const p = row.parcel;
      if (p.revision !== line.expectedRevision) return conflict("Ya se registró otra revisión de este despacho. Actualizá la página.");
      if (line.damaged + line.missing > p.quantity) return conflict(`De ese renglón venían ${p.quantity} unidades: las dañadas y faltantes no pueden sumar más.`);
      const accepted = p.quantity - line.damaged - line.missing;
      if (accepted === p.accepted && line.damaged === p.damaged && line.missing === p.missing) continue;
      await receiveParcel(tx, { parcelId: p.id, expectedRevision: p.revision, accepted, damaged: line.damaged, missing: line.missing,
        occurredAt: Math.max(now, shipment.arrivedAt ?? 0), reason: `Corrección al llegar: ${v.reason}`, idempotencyKey: receiptKey(p.id) }, actor, now);
      changed++;
    }

    const current = (await dispatchExtras(tx, [v.shipmentId])).get(v.shipmentId) ?? new Map<string, number>();
    for (const extra of v.extras) {
      const have = current.get(extra.productId) ?? 0;
      // Ya está en ese valor: es un reintento de la misma corrección.
      if (have === extra.quantity) { replayed++; continue; }
      if (have !== extra.expected) return conflict("Los sobrantes cambiaron en otra pestaña. Actualizá la página.");
      if (!catalog.products.some((p) => p.id === extra.productId && !p.retired)) throw new SaleError(400, "invalid_input", "Elegí un producto de la tienda para el sobrante.");
      const delta = extra.quantity - have;
      const common = { productId: extra.productId, reason: `${extraPrefix(v.shipmentId)}${v.reason}`, idempotencyKey: sha(`dispatch-extra:${v.operationKey}`).slice(0, 48) };
      await moveStockInTransaction(tx, delta > 0 ? { ...common, kind: "entrada", quantity: delta } : { ...common, kind: "ajuste", newQuantity: 0 }, actor, now, delta < 0 ? delta : undefined, true);
      changed++;
    }
    await tx.delete(adminSettings).where(eq(adminSettings.key, countKey(v.shipmentId)));
    if (!changed && !replayed) throw new SaleError(400, "invalid_input", "No hay cambios para guardar.");
    return { changed, replayed: changed === 0 };
  });
}

export type ArrivalCount = { shipmentId: string; label: string; inStock: boolean; lines: Array<{ productId: string; title: string; ordered: number; counted: number; canExceed: boolean }> };

/** Despachos a Argentina que esperan el conteo: se cargaron los impuestos, o llegaron y quedó algo sin revisar. */
export async function pendingCounts(db: Db): Promise<ArrivalCount[]> {
  const flagged = (await db.select({ key: adminSettings.key }).from(adminSettings).where(like(adminSettings.key, "conteo\\_despacho:%"))).map((r) => r.key.slice(countKey("").length));
  const rows = await db.select({ shipment: shipments, parcel: importParcels, productId: costPurchaseItems.productId }).from(importParcels)
    .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId)).innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId)).where(eq(shipments.leg, "argentina")).orderBy(importParcels.id);
  const groups = [...Map.groupBy(rows.filter((r) => r.parcel.quantity > 0), (r) => r.shipment.id).values()].filter((g) =>
    flagged.includes(g[0].shipment.id) || (g[0].shipment.status === "recibido_argentina" && g.some(({ parcel: p }) => p.accepted + p.damaged + p.missing < p.quantity)));
  if (!groups.length) return [];
  const titles = await productTitles(db), extras = await dispatchExtras(db, groups.map((g) => g[0].shipment.id));
  return groups.map((g) => ({ shipmentId: g[0].shipment.id, label: g[0].shipment.label, inStock: g[0].shipment.status === "recibido_argentina" && g.every(({ parcel: p }) => p.accepted + p.damaged + p.missing === p.quantity),
    lines: [...Map.groupBy(g, (r) => r.productId)].map(([productId, own]) => {
      const ordered = own.reduce((n, r) => n + r.parcel.quantity, 0), product = catalog.products.find((p) => p.id === productId && !p.retired);
      return { productId, title: titles.get(productId) ?? product?.title ?? productId, ordered, canExceed: Boolean(product),
        counted: ordered - own.reduce((n, r) => n + r.parcel.missing, 0) + (extras.get(g[0].shipment.id)?.get(productId) ?? 0) };
    }) }));
}

/** El stock propio cubre primero lo que faltó; las unidades de clientes se tocan recién cuando no alcanza. */
const MISSING_ORDER = ["reventa", "personal", "encargo", "vendido"];

/** Conteo de lo que llegó: por producto, cuántas unidades hay (las dañadas también se cuentan). Corrige faltantes y sobrantes, y cierra el aviso del Inicio. */
export async function confirmArrival(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = z.object({ shipmentId: z.string().min(1).max(80), operationKey: key, lines: z.array(z.object({ productId: z.string().min(1).max(120), ordered: qty, received: qty })).min(1).max(200) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá el conteo.");
  const v = parsed.data;
  if (new Set(v.lines.map((l) => l.productId)).size !== v.lines.length) throw new SaleError(400, "invalid_input", "Un producto aparece dos veces.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!shipment || shipment.leg === "miami") throw new SaleError(404, "not_found", "El despacho no existe.");
    if (await pendingUnits(tx, v.shipmentId)) {
      if (shipment.status === "recibido_argentina") await receiveShipment(tx, v.shipmentId, actor, now);
      else await receiveGroupedDispatch(tx, { shipmentId: v.shipmentId, idempotencyKey: v.operationKey }, actor, now);
    }
    const parcels = await tx.select({ p: importParcels, productId: costPurchaseItems.productId, destination: importAllocations.destination }).from(importParcels)
      .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .where(eq(importParcels.shipmentId, v.shipmentId)).orderBy(importParcels.id);
    const extras = (await dispatchExtras(tx, [v.shipmentId])).get(v.shipmentId);
    const lines: Array<{ parcelId: number; expectedRevision: number; damaged: number; missing: number }> = [], over: Array<{ productId: string; quantity: number; expected: number }> = [];
    let missing = 0, extra = 0;
    for (const l of v.lines) {
      const own = parcels.filter((r) => r.productId === l.productId).sort((a, b) => MISSING_ORDER.indexOf(a.destination) - MISSING_ORDER.indexOf(b.destination) || a.p.id - b.p.id);
      const ordered = own.reduce((n, r) => n + r.p.quantity, 0);
      if (!own.length || ordered !== l.ordered) return conflict("El despacho cambió. Actualizá la página y volvé a contar.");
      let change = Math.max(0, ordered - l.received) - own.reduce((n, r) => n + r.p.missing, 0);
      missing += Math.max(0, ordered - l.received); extra += Math.max(0, l.received - ordered);
      for (const { p } of change < 0 ? [...own].reverse() : own) {
        const step = change > 0 ? Math.min(change, p.quantity - p.damaged - p.missing) : Math.max(change, -p.missing);
        if (step) lines.push({ parcelId: p.id, expectedRevision: p.revision, damaged: p.damaged, missing: p.missing + step });
        change -= step;
      }
      if (change > 0) return conflict("Hay unidades marcadas como dañadas: las que llegaron no pueden ser menos que esas.");
      const have = extras?.get(l.productId) ?? 0, quantity = Math.max(0, l.received - ordered);
      if (have !== quantity) over.push({ productId: l.productId, quantity, expected: have });
    }
    if (lines.length || over.length) await correctDispatch(tx, { shipmentId: v.shipmentId, operationKey: v.operationKey, reason: "conteo al recibir", lines, extras: over }, actor, now);
    await tx.delete(adminSettings).where(eq(adminSettings.key, countKey(v.shipmentId)));
    return { ok: true, missing, extra };
  });
}

/** Si el despacho se terminó de revisar desde su ficha, el aviso del Inicio ya no hace falta. */
export async function closeCountIfReviewed(db: Db, shipmentId: string) {
  if (shipmentId && !await pendingUnits(db, shipmentId)) await db.delete(adminSettings).where(eq(adminSettings.key, countKey(shipmentId)));
}
