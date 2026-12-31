import { defaultDispatchBasis } from "./order-assignments";
import { purchaseNames } from "./purchase-names";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminRecordArchives, importPurchaseSuggestions, costPurchaseItems, costPurchases, importAllocations, importDispatchOperations, importParcels, importReceipts, importTransitParcels, inquiries, inquirySales, inquiryLines, orderTracks, saleLines, sales, shipments } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { isInternalProduct, productTitles } from "./internal-articles";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived, recordArchiveFilter } from "@/features/admin/record-archives";
import { createShipment, updateShipmentStatus } from "@/features/pedidos/envios";
import { sha, trackLock } from "@/features/pedidos/service";
import { mayPackOrderLine } from "@/features/pedidos/wholesale-line-checks";
import { SaleError } from "@/features/sales/errors";
import { receiveParcel } from "./service";

/**
 * Despachos armados por renglón y cantidad. Una misma compra puede repartirse en varios despachos y un despacho puede llevar renglones de varias compras.
 * El tramo (`import_parcels`) sigue siendo la unidad de seguimiento: compra → destino → despacho, con lo recibido, dañado y faltante.
 * Candados: operación → despacho → compras (en orden) → pedidos. El servidor recalcula lo pendiente y exige que coincida con lo que vio la pantalla.
 */
const conflict = (message: string): never => { throw new SaleError(409, "order_rule", message); };
const missing = (message: string): never => { throw new SaleError(404, "not_found", message); };
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const input = schema.safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", input.error.issues[0].message);
  return input.data;
}
const key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Falta la clave de la operación.");
const ref = z.string().trim().min(1).max(80);
const LINES = z.array(z.object({
  itemId: z.number().int().positive(),
  quantity: z.number({ error: "Escribí la cantidad." }).int("La cantidad debe ser un número entero.").positive("La cantidad debe ser mayor que cero.").max(1_000_000),
  expectedPending: z.number().int().min(0).max(1_000_000),
})).min(1, "Elegí al menos un renglón con cantidad.").max(200);

const DESTINATION_ORDER: Record<string, number> = { vendido: 0, encargo: 1, reventa: 2, personal: 3 };

type ItemState = Awaited<ReturnType<typeof itemStates>>[number];

/** Estado por renglón de compra: unidades sin despacho (asignables) y su detalle. */
export async function itemStates(db: Db | Tx, itemIds?: number[], purchaseIds?: string[]) {
  const rows = await db.select({ item: costPurchaseItems, purchase: costPurchases }).from(costPurchaseItems)
    .innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(and(eq(costPurchases.managedImport, true), itemIds ? inArray(costPurchaseItems.id, itemIds) : undefined, purchaseIds ? inArray(costPurchases.id, purchaseIds) : undefined))
    .orderBy(costPurchases.id, costPurchaseItems.id);
  const ids = rows.map((r) => r.item.id);
  const allocations = ids.length ? await db.select().from(importAllocations).where(inArray(importAllocations.itemId, ids)).orderBy(importAllocations.id) : [];
  const parcels = allocations.length ? await db.select({ parcel: importParcels, shipment: shipments }).from(importParcels)
    .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId)).where(inArray(importParcels.allocationId, allocations.map((a) => a.id))).orderBy(importParcels.id) : [];
  const transit = ids.length ? await db.select({ t: importTransitParcels, shipment: shipments }).from(importTransitParcels)
    .innerJoin(shipments, eq(shipments.id, importTransitParcels.shipmentId)).where(inArray(importTransitParcels.itemId, ids)).orderBy(shipments.createdAt, shipments.id) : [];
  return rows.map(({ item, purchase }) => {
    const own = allocations.filter((a) => a.itemId === item.id);
    const shippedBy = (allocationId: number) => parcels.filter(({ parcel }) => parcel.allocationId === allocationId).reduce((n, { parcel }) => n + parcel.quantity, 0);
    const unassigned = purchase.status === "borrador" ? item.quantity - own.reduce((n, a) => n + a.quantity, 0) : 0;
    const allocatedUnshipped = own.reduce((n, a) => n + Math.max(0, a.quantity - shippedBy(a.id)), 0);
    const mine = parcels.filter(({ parcel }) => own.some((a) => a.id === parcel.allocationId));
    // Tramo Japón → Miami: unidades del renglón que viajan a Miami, las que ya llegaron y las que siguieron a Argentina.
    const legs = transit.filter((r) => r.t.itemId === item.id);
    const transitTotal = legs.reduce((n, r) => n + r.t.quantity, 0);
    const transitArrived = legs.filter((r) => r.shipment.status === "recibido_origen").reduce((n, r) => n + r.t.quantity, 0);
    const forwarded = legs.reduce((n, r) => n + r.t.forwarded, 0);
    const notInArgentinaDispatch = unassigned + allocatedUnshipped;
    const inTransitMiami = transitTotal - transitArrived;
    const inMiami = transitArrived - forwarded;
    return {
      item, purchase, allocations: own, parcels: mine, unassigned, shippedBy, legs, inTransitMiami, inMiami,
      /** Unidades que se pueden sumar a un despacho a Argentina: las que no viajan todavía y las que ya están en Miami (no las que van en camino a Miami). */
      pending: Math.max(0, notInArgentinaDispatch - inTransitMiami),
      /** Unidades que se pueden mandar a Miami: las que todavía no viajaron en ningún tramo. */
      toMiami: Math.max(0, notInArgentinaDispatch - (transitTotal - forwarded)),
    };
  });
}

/**
 * Resumen por compra para la vista previa de la lista (08/12/2026): unidades asignadas a clientes (pedidos y ventas), stock propio, uso personal,
 * sin destino y unidades ya incluidas en algún despacho (a Miami o a Argentina; una unidad que pasó por Miami y siguió a Argentina cuenta una sola vez).
 */
export async function purchaseUnitSummary(db: Db | Tx, purchaseIds: string[]) {
  const out = new Map<string, { units: number; customers: number; stock: number; personal: number; unassigned: number; dispatched: number }>();
  if (!purchaseIds.length) return out;
  for (const s of await itemStates(db, undefined, purchaseIds)) {
    const row = out.get(s.purchase.id) ?? { units: 0, customers: 0, stock: 0, personal: 0, unassigned: 0, dispatched: 0 };
    const sum = (f: (destination: string) => boolean) => s.allocations.filter((a) => f(a.destination)).reduce((n, a) => n + a.quantity, 0);
    row.units += s.item.quantity;
    row.customers += sum((d) => d === "encargo" || d === "vendido");
    row.stock += sum((d) => d === "reventa");
    row.personal += sum((d) => d === "personal");
    row.unassigned += Math.max(0, s.unassigned);
    row.dispatched += Math.max(0, Math.min(s.item.quantity, s.item.quantity - s.toMiami));
    out.set(s.purchase.id, row);
  }
  return out;
}

/** Compras de importación con unidades que todavía no viajan en ningún despacho, con el detalle por renglón para el selector. */
export async function dispatchablePurchases(db: Db, leg: "argentina" | "miami" = "argentina") {
  const archived = new Set((await db.select({ id: adminRecordArchives.recordId }).from(adminRecordArchives)
    .where(and(eq(adminRecordArchives.kind, "purchase"), sql`${adminRecordArchives.archivedAt} is not null`))).map((r) => r.id));
  const states = (await itemStates(db)).filter((s) => !archived.has(s.purchase.id));
  const titles = await productTitles(db);
  const purchases = new Map<string, { id: string; number: number; supplier: string; reference: string | null; date: number; pending: number; items: Array<{ itemId: number; productId: string; title: string; quantity: number; pending: number; inMiami: number; inTransitMiami: number; inDispatches: Array<{ shipmentId: string; label: string; status: string; quantity: number; miami?: boolean }> }> }>();
  for (const s of states) {
    const entry = purchases.get(s.purchase.id) ?? { id: s.purchase.id, number: s.purchase.number, supplier: s.purchase.supplier, reference: s.purchase.reference, date: s.purchase.orderedAt ?? s.purchase.purchasedAt, pending: 0, items: [] };
    const byShipment = new Map<string, { shipmentId: string; label: string; status: string; quantity: number }>();
    for (const { parcel, shipment } of s.parcels) {
      const row = byShipment.get(shipment.id) ?? { shipmentId: shipment.id, label: shipment.label, status: shipment.status, quantity: 0 };
      row.quantity += parcel.quantity;
      byShipment.set(shipment.id, row);
    }
    for (const { t, shipment } of s.legs) {
      const row = byShipment.get(shipment.id) ?? { shipmentId: shipment.id, label: shipment.label, status: shipment.status, quantity: 0, miami: true };
      row.quantity += t.quantity;
      byShipment.set(shipment.id, row);
    }
    const pending = leg === "miami" ? s.toMiami : s.pending;
    entry.items.push({ itemId: s.item.id, productId: s.item.productId, title: titles.get(s.item.productId) ?? s.item.productId, quantity: s.item.quantity, pending, inMiami: s.inMiami, inTransitMiami: s.inTransitMiami, inDispatches: [...byShipment.values()] });
    entry.pending += pending;
    purchases.set(entry.id, entry);
  }
  const visible = [...purchases.values()].filter((p) => p.pending > 0 || (leg === "argentina" && p.items.some((i) => i.inTransitMiami > 0))).sort((a, b) => b.date - a.date || a.id.localeCompare(b.id));
  // Asignaciones de la compra completa, independientes de los tramos y de la selección actual.
  const ids = visible.map((p) => p.id);
  const rows = ids.length ? await db.select({
    purchaseId: costPurchaseItems.purchaseId, productId: costPurchaseItems.productId,
    id: inquiries.id, name: inquiries.contactName, date: orderTracks.createdAt,
    quantity: importAllocations.quantity,
  }).from(importAllocations)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
    .leftJoin(inquiryLines, eq(inquiryLines.id, importAllocations.orderLineId))
    .leftJoin(saleLines, eq(saleLines.id, importAllocations.saleLineId))
    .leftJoin(sales, and(eq(sales.id, saleLines.saleId), sql`${sales.status} <> 'anulada'`))
    .leftJoin(inquirySales, and(eq(inquirySales.saleId, sales.id), eq(inquirySales.active, true)))
    .innerJoin(inquiries, eq(inquiries.id, sql`coalesce(${inquiryLines.inquiryId}, ${inquirySales.inquiryId})`))
    .innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiries.id))
    .where(and(inArray(costPurchaseItems.purchaseId, ids), eq(orderTracks.kind, "mayorista"),
      sql`${importAllocations.quantity} > 0`, sql`${orderTracks.cancelledAt} is null`,
      recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`)))
    .orderBy(orderTracks.createdAt, inquiries.id, importAllocations.id) : [];
  type Preview = { id: string; name: string | null; date: number; items: Array<{ productId: string; title: string; quantity: number }> };
  const previews = new Map<string, Map<string, Preview>>();
  for (const { purchaseId, id, name, date, productId, quantity } of rows) {
    const orders = previews.get(purchaseId) ?? new Map<string, Preview>();
    const order: Preview = orders.get(id) ?? { id, name, date, items: [] };
    const item = order.items.find((i) => i.productId === productId);
    if (item) item.quantity += quantity;
    else order.items.push({ productId, title: titles.get(productId) ?? productId, quantity });
    orders.set(id, order);
    previews.set(purchaseId, orders);
  }
  const names = await purchaseNames(db, ids);
  return visible.map((p) => ({ ...p, purchaseName: names.get(p.id), wholesaleOrders: Array.from(previews.get(p.id)?.values() ?? []) }));
}

async function mayTravel(tx: Tx, orderLineId: number) {
  const [row] = await tx.select({ line: inquiryLines, track: orderTracks }).from(inquiryLines)
    .innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiryLines.inquiryId)).where(eq(inquiryLines.id, orderLineId));
  if (!row || row.track.cancelledAt) return false;
  return row.line.fulfillment === "stock" || await mayPackOrderLine(tx, row.track, row.line.id);
}

/**
 * Suma cantidades elegidas por renglón a un despacho en preparación. Primero viajan las unidades ya apartadas para clientes (ventas y encargos listos),
 * después las de reventa y uso personal, y por último las que no tenían destino (viajan como reventa privada hasta que el dueño las publique).
 */
export async function addLinesToShipment(db: Db | Tx, body: unknown, actor: Actor, now = Date.now()) {
  const v = parse(z.object({ shipmentId: ref, operationKey: key, lines: LINES, fromLeg: ref.optional() }), body);
  const lines = [...v.lines].sort((a, b) => a.itemId - b.itemId);
  if (new Set(lines.map((l) => l.itemId)).size !== lines.length) return conflict("Cada renglón puede aparecer una sola vez.");
  const contentHash = sha(JSON.stringify([v.shipmentId, lines.map((l) => [l.itemId, l.quantity])]));
  return db.transaction(async (tx) => {
    await lockKey(tx, `import-dispatch-op:${v.operationKey}`);
    const [previous] = await tx.select().from(importDispatchOperations).where(eq(importDispatchOperations.operationKey, v.operationKey));
    if (previous) {
      if (previous.contentHash !== contentHash) return conflict("Esa operación ya se usó con otras cantidades. Actualizá la página.");
      return { shipmentId: previous.shipmentId, quantity: previous.quantity, replayed: true };
    }
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!shipment) return missing("El despacho no existe.");
    if (shipment.status !== "preparando") return conflict("El despacho ya salió: no se le pueden sumar unidades.");
    if (shipment.leg === "miami") return addLinesToMiami(tx, shipment, lines, v.operationKey, contentHash, actor, now);
    const first = await tx.select({ purchaseId: costPurchaseItems.purchaseId }).from(costPurchaseItems).where(inArray(costPurchaseItems.id, lines.map((l) => l.itemId)));
    const purchaseIds = [...new Set(first.map((r) => r.purchaseId))].sort();
    for (const id of purchaseIds) await lockKey(tx, `cost-purchase:${id}`);
    const states = await itemStates(tx, lines.map((l) => l.itemId));
    if (states.length !== lines.length) return missing("Algún renglón ya no pertenece a una compra de importación.");
    for (const id of purchaseIds) if (await isRecordArchived(tx, "purchase", id)) return conflict("Restaurá la compra eliminada antes de despacharla.");
    const orderLineIds = states.flatMap((s) => s.allocations.flatMap((a) => a.orderLineId ? [a.orderLineId] : []));
    if (orderLineIds.length) {
      const orders = await tx.selectDistinct({ id: inquiryLines.inquiryId }).from(inquiryLines).where(inArray(inquiryLines.id, orderLineIds)).orderBy(inquiryLines.inquiryId);
      for (const order of orders) await trackLock(tx, order.id);
    }
    let total = 0;
    for (const line of lines) {
      const s = states.find((x) => x.item.id === line.itemId)!;
      const title = catalog.products.find((p) => p.id === s.item.productId)?.title ?? s.item.productId;
      if (s.pending !== line.expectedPending) return conflict(`«${title}» de ${s.purchase.id} cambió: ahora quedan ${s.pending} sin despacho. Revisá el resumen antes de guardar.`);
      if (line.quantity > s.pending) return conflict(`«${title}» de ${s.purchase.id} tiene ${s.pending} unidades sin despacho.`);
      if (!s.purchase.orderedAt) await tx.update(costPurchases).set({ orderedAt: s.purchase.purchasedAt }).where(eq(costPurchases.id, s.purchase.id));
      let remaining = line.quantity;
      const take = async (allocationId: number, quantity: number) => {
        await tx.insert(importParcels).values({ shipmentId: shipment.id, allocationId, quantity })
          .onConflictDoUpdate({ target: [importParcels.shipmentId, importParcels.allocationId], set: { quantity: sql`${importParcels.quantity} + excluded.quantity` } });
        remaining -= quantity;
      };
      const ordered = [...s.allocations].sort((a, b) => (DESTINATION_ORDER[a.destination] ?? 9) - (DESTINATION_ORDER[b.destination] ?? 9) || a.id - b.id);
      for (const a of ordered) {
        if (!remaining) break;
        const free = a.quantity - s.shippedBy(a.id);
        if (free <= 0) continue;
        if (a.orderLineId && !await mayTravel(tx, a.orderLineId)) continue;
        if (a.saleLineId) {
          const [sale] = await tx.select({ status: sales.status }).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(eq(saleLines.id, a.saleLineId));
          if (sale?.status === "anulada") continue;
        }
        await take(a.id, Math.min(free, remaining));
      }
      if (remaining > 0 && s.unassigned > 0) {
        const units = Math.min(remaining, s.unassigned);
        const freeAllocation = s.allocations.find((a) => a.destination === "reventa" && a.visibility === "privado");
        let allocationId: number;
        if (freeAllocation) {
          await tx.update(importAllocations).set({ quantity: freeAllocation.quantity + units }).where(eq(importAllocations.id, freeAllocation.id));
          allocationId = freeAllocation.id;
        } else {
          const [created] = await tx.insert(importAllocations).values({ itemId: s.item.id, destination: "reventa", quantity: units, visibility: "privado" }).returning({ id: importAllocations.id });
          allocationId = created.id;
        }
        await take(allocationId, units);
      }
      if (remaining > 0) return conflict(`De «${title}» quedan ${remaining} unidades apartadas para un pedido que todavía no puede viajar (falta la seña o la compra al proveedor).`);
      // Lo que ya estaba en Miami sale primero: esas unidades dejan de esperar en Miami (el resto viaja directo).
      let fromMiami = Math.min(line.quantity, s.inMiami);
      // Si el despacho nace de un envío a Miami, se descuentan primero las unidades de ese envío.
      for (const { t, shipment: legShipment } of [...s.legs].sort((a, b) => Number(b.shipment.id === v.fromLeg) - Number(a.shipment.id === v.fromLeg))) {
        if (!fromMiami) break;
        if (legShipment.status !== "recibido_origen") continue;
        const n = Math.min(fromMiami, t.quantity - t.forwarded);
        if (n <= 0) continue;
        await tx.update(importTransitParcels).set({ forwarded: t.forwarded + n }).where(eq(importTransitParcels.id, t.id));
        fromMiami -= n;
      }
      total += line.quantity;
    }
    await tx.insert(importDispatchOperations).values({ operationKey: v.operationKey, contentHash, shipmentId: shipment.id, quantity: total, createdAt: now, actorEmail: actor.email });
    await defaultDispatchBasis(tx,shipment.id,actor.email,now);
    return { shipmentId: shipment.id, quantity: total, replayed: false };
  });
}

/**
 * Tramo Japón → Miami: suma unidades del renglón de compra al envío a Miami. No cambia destinos ni stock: solo registra qué viaja.
 * Las unidades siguen después a Argentina en un despacho común, que puede juntar varios envíos a Miami y compras hechas en Miami.
 */
async function addLinesToMiami(tx: Tx, shipment: typeof shipments.$inferSelect, lines: Array<{ itemId: number; quantity: number; expectedPending: number }>, operationKey: string, contentHash: string, actor: Actor, now: number) {
  const first = await tx.select({ purchaseId: costPurchaseItems.purchaseId }).from(costPurchaseItems).where(inArray(costPurchaseItems.id, lines.map((l) => l.itemId)));
  const purchaseIds = [...new Set(first.map((r) => r.purchaseId))].sort();
  for (const id of purchaseIds) await lockKey(tx, `cost-purchase:${id}`);
  for (const id of purchaseIds) if (await isRecordArchived(tx, "purchase", id)) return conflict("Restaurá la compra eliminada antes de despacharla.");
  const states = await itemStates(tx, lines.map((l) => l.itemId));
  if (states.length !== lines.length) return missing("Algún renglón ya no pertenece a una compra de importación.");
  let total = 0;
  for (const line of lines) {
    const s = states.find((x) => x.item.id === line.itemId)!;
    const title = catalog.products.find((p) => p.id === s.item.productId)?.title ?? s.item.productId;
    if (s.toMiami !== line.expectedPending) return conflict(`«${title}» de ${s.purchase.id} cambió: ahora quedan ${s.toMiami} para mandar a Miami. Revisá el resumen antes de guardar.`);
    if (line.quantity > s.toMiami) return conflict(`«${title}» de ${s.purchase.id} tiene ${s.toMiami} unidades sin despachar.`);
    if (!s.purchase.orderedAt) await tx.update(costPurchases).set({ orderedAt: s.purchase.purchasedAt }).where(eq(costPurchases.id, s.purchase.id));
    await tx.insert(importTransitParcels).values({ shipmentId: shipment.id, itemId: s.item.id, quantity: line.quantity, createdAt: now })
      .onConflictDoUpdate({ target: [importTransitParcels.shipmentId, importTransitParcels.itemId], set: { quantity: sql`${importTransitParcels.quantity} + excluded.quantity` } });
    total += line.quantity;
  }
  await tx.insert(importDispatchOperations).values({ operationKey, contentHash, shipmentId: shipment.id, quantity: total, createdAt: now, actorEmail: actor.email });
  await defaultDispatchBasis(tx,shipment.id,actor.email,now);
  return { shipmentId: shipment.id, quantity: total, replayed: false };
}

/** Corrige cuántas unidades de un renglón viajan en un envío a Miami mientras se arma (0 lo quita). */
export async function setTransitParcel(db: Db, body: unknown) {
  const v = parse(z.object({ shipmentId: ref, itemId: z.number().int().positive(), quantity: z.number().int().min(0).max(1_000_000) }), body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!shipment || shipment.leg !== "miami") return missing("El envío a Miami no existe.");
    if (shipment.status !== "preparando") return conflict("El envío a Miami ya salió: la cantidad queda fija.");
    const [item] = await tx.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, v.itemId));
    if (!item) return missing("El renglón no existe.");
    await lockKey(tx, `cost-purchase:${item.purchaseId}`);
    const [state] = await itemStates(tx, [v.itemId]);
    const [current] = await tx.select().from(importTransitParcels).where(and(eq(importTransitParcels.shipmentId, v.shipmentId), eq(importTransitParcels.itemId, v.itemId)));
    const max = (current?.quantity ?? 0) + (state?.toMiami ?? 0);
    if (v.quantity > max) return conflict(`Ese renglón tiene ${max} unidades para este envío.`);
    if (v.quantity === (current?.quantity ?? 0)) return { changed: false };
    if (v.quantity === 0) await tx.delete(importTransitParcels).where(eq(importTransitParcels.id, current!.id));
    else if (current) await tx.update(importTransitParcels).set({ quantity: v.quantity }).where(eq(importTransitParcels.id, current.id));
    else await tx.insert(importTransitParcels).values({ shipmentId: v.shipmentId, itemId: v.itemId, quantity: v.quantity, createdAt: Date.now() });
    return { changed: true };
  });
}

/** Crea el despacho y le suma los renglones elegidos en una sola transacción. La clave del despacho es también la clave de la operación. */
export async function createDispatchFromLines(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const v = parse(z.object({ label: z.string().trim().min(2, "Poné un nombre al despacho.").max(80), idempotencyKey: key, lines: LINES, leg: z.enum(["argentina", "miami"]).default("argentina"), fromLeg: ref.optional() }), body);
  return db.transaction(async (tx) => {
    const dispatch = await createShipment(tx, { label: v.label, idempotencyKey: v.idempotencyKey, leg: v.leg }, actor, now);
    const added = await addLinesToShipment(tx, { shipmentId: dispatch.id, operationKey: v.idempotencyKey, lines: v.lines, fromLeg: v.fromLeg }, actor, now);
    return { id: dispatch.id, quantity: added.quantity, replayed: added.replayed };
  });
}

/**
 * Recepción por renglón del despacho: cantidades que llegan AHORA en buen estado, dañadas o faltantes (se suman a lo ya revisado).
 * Lo que no se informa sigue pendiente. Cada tramo se registra con su propia clave: repetir la misma operación no cambia saldos ni stock.
 */
export async function receiveDispatchLines(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const qty = z.number().int().min(0).max(1_000_000);
  const v = parse(z.object({
    shipmentId: ref, operationKey: key, occurredAt: z.number().int().positive().max(4_102_444_800_000),
    reason: z.string().trim().max(160).optional(),
    lines: z.array(z.object({ parcelId: z.number().int().positive(), expectedRevision: qty, good: qty, damaged: qty, missing: qty })).min(1).max(200),
  }), body);
  const lines = v.lines.filter((l) => l.good + l.damaged + l.missing > 0);
  if (!lines.length) return conflict("Indicá al menos una unidad recibida, dañada o faltante.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!shipment) return missing("El despacho no existe.");
    if (shipment.status !== "recibido_argentina") {
      await updateShipmentStatus(tx, shipment.id, { status: "recibido_argentina", occurredAt: v.occurredAt, idempotencyKey: v.operationKey }, actor, now);
    }
    let changed = 0;
    for (const line of lines) {
      const receiptKey = sha(`dispatch-receipt:${v.operationKey}:${line.parcelId}`).slice(0, 48);
      const [done] = await tx.select({ key: importReceipts.operationKey }).from(importReceipts).where(eq(importReceipts.operationKey, receiptKey));
      if (done) continue;
      const [parcel] = await tx.select().from(importParcels).where(and(eq(importParcels.id, line.parcelId), eq(importParcels.shipmentId, shipment.id)));
      if (!parcel) return missing("Un renglón ya no está en este despacho. Actualizá la página.");
      if (parcel.revision !== line.expectedRevision) return conflict("Ya se registró otra recepción de este renglón. Actualizá la página y revisá las cantidades.");
      const pending = parcel.quantity - parcel.accepted - parcel.damaged - parcel.missing;
      if (line.good + line.damaged + line.missing > pending) return conflict(`Ese renglón tiene ${pending} unidades pendientes de revisar.`);
      await receiveParcel(tx, {
        parcelId: parcel.id, expectedRevision: parcel.revision,
        accepted: parcel.accepted + line.good, damaged: parcel.damaged + line.damaged, missing: parcel.missing + line.missing,
        occurredAt: Math.max(v.occurredAt, shipment.arrivedAt ?? 0), reason: v.reason || "Recepción parcial del despacho", idempotencyKey: receiptKey,
      }, actor, now);
      changed++;
    }
    return { changed, replayed: changed === 0 };
  });
}

/** Reparto de cada renglón de una compra entre despachos, con el estado de cada cantidad. */
// La asignación a reventa identifica el destino. Solo la recepción libera stock físico.
async function stockRows(db: Db | Tx, purchaseId: string, states: ItemState[]) {
  const suggestions = await db.select().from(importPurchaseSuggestions).where(and(
    eq(importPurchaseSuggestions.purchaseId, purchaseId), eq(importPurchaseSuggestions.status, "pendiente")));
  return states.filter((s) => !isInternalProduct(s.item.productId)).map((s) => {
    const own = s.allocations.filter((a) => a.destination === "reventa");
    const privateRows = own.filter((a) => a.visibility === "privado").map((a) => ({
      id: a.id, quantity: a.quantity - s.parcels.filter(({ parcel }) => parcel.allocationId === a.id)
        .reduce((n, { parcel }) => n + parcel.releasedStock + parcel.damaged + parcel.missing, 0),
    })).filter((a) => a.quantity > 0);
    const stock = own.reduce((n, a) => n + a.quantity, 0);
    const editable = own.find((a) => a.visibility === "proximamente");
    const suggested = suggestions.filter((r) => r.itemId === s.item.id).reduce((n, r) => n + r.quantity, 0);
    const min = stock - (editable ? Math.max(0, editable.quantity - s.shippedBy(editable.id)) : 0);
    const max = stock + Math.max(0, s.unassigned - suggested);
    return { itemId: s.item.id, productId: s.item.productId, purchased: s.item.quantity, stock, min, max,
      privateRows, other: s.item.quantity - s.unassigned - stock, suggested: Math.min(suggested, Math.max(0, s.unassigned)), editable };
  });
}

export async function stockAssignmentView(db: Db, purchaseId: string) {
  const rows = await stockRows(db, purchaseId, await itemStates(db, undefined, [purchaseId]));
  return rows.map(({ itemId, productId, purchased, stock, min, max, other, suggested, privateRows }) =>
    ({ itemId, productId, purchased, stock, min, max, other, suggested, privateRows }));
}

export async function assignOwnStock(db: Db, body: unknown) {
  const v = parse(z.object({ purchaseId: ref, lines: z.array(z.object({
    itemId: z.number().int().positive(), productId: ref, stock: z.number().int().nonnegative(),
    expected: z.number().int().nonnegative(), expectedMax: z.number().int().nonnegative(),
  })).min(1).max(100) }), body);
  if (new Set(v.lines.map((l) => l.itemId)).size !== v.lines.length) return conflict("Hay renglones repetidos.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `cost-purchase:${v.purchaseId}`);
    const states = await itemStates(tx, undefined, [v.purchaseId]);
    if (states[0]?.purchase.status !== "borrador" || await isRecordArchived(tx, "purchase", v.purchaseId))
      return conflict("La compra ya no está abierta.");
    const rows = await stockRows(tx, v.purchaseId, states);
    for (const line of v.lines) {
      const row = rows.find((r) => r.itemId === line.itemId && r.productId === line.productId);
      if (!row || line.stock < row.min || line.stock > row.max || row.max !== line.expectedMax)
        return conflict("Cambió la disponibilidad. Actualizá la compra y revisá las cantidades.");
      if (row.stock === line.stock) continue;
      if (row.stock !== line.expected) return conflict("Cambió la asignación. Actualizá la compra.");
      const quantity = (row.editable?.quantity ?? 0) + line.stock - row.stock;
      if (!row.editable) {
        await tx.insert(importAllocations).values({ itemId: row.itemId, destination: "reventa", visibility: "proximamente", quantity });
      } else if (!quantity) {
        await tx.delete(importAllocations).where(eq(importAllocations.id, row.editable.id));
      } else {
        await tx.update(importAllocations).set({ quantity }).where(eq(importAllocations.id, row.editable.id));
      }
    }
    return { id: v.purchaseId };
  });
}

export async function purchaseDistribution(db: Db, purchaseId: string) {
  const states = await itemStates(db, undefined, [purchaseId]);
  const saleIds = states.flatMap((s) => s.allocations.flatMap((a) => a.saleLineId ? [a.saleLineId] : []));
  const saleRefs = saleIds.length ? await db.select({ id: saleLines.id, saleId: saleLines.saleId, contact: sales.customerContact, status: sales.status }).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(inArray(saleLines.id, saleIds)) : [];
  const orderIds = states.flatMap((s) => s.allocations.flatMap((a) => a.orderLineId ? [a.orderLineId] : []));
  const orderRefs = orderIds.length ? await db.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId }).from(inquiryLines).where(inArray(inquiryLines.id, orderIds)) : [];
  return states.map((s: ItemState) => {
    const rows = s.parcels.map(({ parcel, shipment }) => {
      const a = s.allocations.find((x) => x.id === parcel.allocationId)!;
      const pending = parcel.quantity - parcel.accepted - parcel.damaged - parcel.missing;
      const sale = saleRefs.find((r) => r.id === a.saleLineId);
      const order = orderRefs.find((r) => r.id === a.orderLineId);
      return { parcel, shipment, destination: a.destination, sale, order, pending };
    });
    const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + f(r), 0);
    const preparing = sum((r) => r.shipment.status === "preparando" ? r.parcel.quantity : 0);
    const traveling = sum((r) => r.shipment.status !== "preparando" && r.shipment.status !== "recibido_argentina" ? r.pending : 0);
    const arrivedPending = sum((r) => r.shipment.status === "recibido_argentina" ? r.pending : 0);
    return {
      itemId: s.item.id, productId: s.item.productId, quantity: s.item.quantity, rows,
      totals: { unassigned: s.item.quantity - sum((r) => r.parcel.quantity), preparing, traveling, arrivedPending, good: sum((r) => r.parcel.accepted), damaged: sum((r) => r.parcel.damaged), missing: sum((r) => r.parcel.missing) },
    };
  });
}
