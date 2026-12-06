import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminRecordArchives, costPurchaseItems, costPurchases, importAllocations, importDisbursements, importParcels, importReservations, importTransitParcels, inquiryLines, saleLines, shipments } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";

/**
 * Eliminar una compra: sin dependencias va a «Eliminadas» y se puede restaurar. Si tiene reservas, ventas, asignaciones a pedidos, costos contabilizados,
 * pagos vinculados, despachos o stock recibido, se muestran y solo se ofrece ARCHIVARLA: sale de la lista principal y conserva todos sus movimientos.
 * Ninguna de las dos opciones borra hechos: no se anulan ventas, no se toca el stock ni la contabilidad.
 */
export type PurchaseDependency = { kind: "reserva" | "venta" | "pedido" | "costos" | "pago" | "despacho" | "stock"; text: string; href?: string };

export async function purchaseDependencies(q: Db | Tx, purchaseIds: string[]): Promise<Map<string, PurchaseDependency[]>> {
  const out = new Map<string, PurchaseDependency[]>(purchaseIds.map((id) => [id, []]));
  if (!purchaseIds.length) return out;
  const [purchases, allocations, payments] = await Promise.all([
    q.select({ id: costPurchases.id, status: costPurchases.status }).from(costPurchases).where(inArray(costPurchases.id, purchaseIds)),
    q.select({ a: importAllocations, purchaseId: costPurchaseItems.purchaseId, inquiryId: inquiryLines.inquiryId, saleId: saleLines.saleId }).from(importAllocations)
      .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .leftJoin(inquiryLines, eq(inquiryLines.id, importAllocations.orderLineId)).leftJoin(saleLines, eq(saleLines.id, importAllocations.saleLineId))
      .where(and(inArray(costPurchaseItems.purchaseId, purchaseIds), sql`${importAllocations.quantity} > 0`)),
    q.select({ purchaseId: importDisbursements.purchaseId, n: sql<number>`count(*)::int` }).from(importDisbursements).where(inArray(importDisbursements.purchaseId, purchaseIds)).groupBy(importDisbursements.purchaseId),
  ]);
  const parcels = allocations.length ? await q.select({ parcel: importParcels, shipment: shipments }).from(importParcels).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
    .where(inArray(importParcels.allocationId, allocations.map((r) => r.a.id))) : [];
  const legs = await q.select({ purchaseId: costPurchaseItems.purchaseId, shipment: shipments }).from(importTransitParcels)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importTransitParcels.itemId)).innerJoin(shipments, eq(shipments.id, importTransitParcels.shipmentId))
    .where(inArray(costPurchaseItems.purchaseId, purchaseIds));
  const reservations = parcels.length ? await q.select().from(importReservations).where(inArray(importReservations.sourceParcelId, parcels.map((r) => r.parcel.id))) : [];
  for (const id of purchaseIds) {
    const deps = out.get(id)!;
    if (purchases.find((p) => p.id === id)?.status === "confirmada") deps.push({ kind: "costos", text: "Costos cerrados y contabilizados" });
    const n = payments.find((p) => p.purchaseId === id)?.n ?? 0;
    if (n) deps.push({ kind: "pago", text: `${n} ${n === 1 ? "egreso pagado vinculado" : "egresos pagados vinculados"}` });
    const own = allocations.filter((r) => r.purchaseId === id);
    for (const order of [...new Set(own.flatMap((r) => r.inquiryId ? [r.inquiryId] : []))]) {
      const units = own.filter((r) => r.inquiryId === order).reduce((s, r) => s + r.a.quantity, 0);
      deps.push({ kind: "pedido", text: `${units} u. asignadas al pedido ${order}`, href: `/admin/pedidos/${order}` });
    }
    for (const sale of [...new Set(own.flatMap((r) => r.saleId ? [r.saleId] : []))]) {
      const units = own.filter((r) => r.saleId === sale).reduce((s, r) => s + r.a.quantity, 0);
      deps.push({ kind: "venta", text: `${units} u. apartadas para la venta ${sale}`, href: `/admin/ventas/${sale}` });
    }
    const mine = parcels.filter((r) => own.some((x) => x.a.id === r.parcel.allocationId) && r.parcel.quantity > 0);
    const held = reservations.filter((r) => mine.some((p) => p.parcel.id === r.sourceParcelId) && r.releasedAt === null);
    if (held.length) deps.push({ kind: "reserva", text: `${held.length} ${held.length === 1 ? "reserva de preventa" : "reservas de preventa"}` });
    const received = mine.reduce((s, r) => s + r.parcel.accepted, 0);
    if (received) deps.push({ kind: "stock", text: `${received} u. recibidas en stock` });
    for (const shipment of [...new Map(mine.map((r) => [r.shipment.id, r.shipment])).values()]) {
      deps.push({ kind: "despacho", text: `En el despacho «${shipment.label}»`, href: `/admin/compras?vista=despachos#${shipment.id}` });
    }
    for (const shipment of [...new Map(legs.filter((r) => r.purchaseId === id).map((r) => [r.shipment.id, r.shipment])).values()]) {
      deps.push({ kind: "despacho", text: `En el envío a Miami «${shipment.label}»`, href: `/admin/compras?vista=miami#${shipment.id}` });
    }
  }
  return out;
}

const Input = z.object({ purchaseId: z.string().trim().min(1).max(80), mode: z.enum(["eliminar", "archivar"]) });

export async function deletePurchase(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Input.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí una compra válida.");
  const { purchaseId, mode } = parsed.data;
  return db.transaction(async (tx) => {
    await lockKey(tx, `cost-purchase:${purchaseId}`);
    const [p] = await tx.select({ id: costPurchases.id }).from(costPurchases).where(eq(costPurchases.id, purchaseId));
    if (!p) throw new SaleError(404, "not_found", "La compra no existe.");
    const deps = (await purchaseDependencies(tx, [purchaseId])).get(purchaseId)!;
    if (mode === "eliminar" && deps.length) {
      throw new SaleError(409, "order_rule", `La compra tiene movimientos: ${deps.map((d) => d.text).join("; ")}. Podés archivarla: sale de la lista y se conservan.`, deps);
    }
    const where = and(eq(adminRecordArchives.kind, "purchase"), eq(adminRecordArchives.recordId, purchaseId));
    const [current] = await tx.select().from(adminRecordArchives).where(where);
    const values = { archivedAt: now, mode: mode === "archivar" ? "archivada" : "eliminada", updatedAt: now, updatedByEmail: actor.email };
    if (current?.archivedAt != null && current.mode === values.mode) return { changed: false, mode: values.mode };
    await tx.insert(adminRecordArchives).values({ kind: "purchase", recordId: purchaseId, ...values })
      .onConflictDoUpdate({ target: [adminRecordArchives.kind, adminRecordArchives.recordId], set: values });
    return { changed: true, mode: values.mode };
  });
}

export async function purchaseArchiveModes(q: Db, purchaseIds: string[]) {
  if (!purchaseIds.length) return new Map<string, string>();
  const rows = await q.select().from(adminRecordArchives).where(and(eq(adminRecordArchives.kind, "purchase"), inArray(adminRecordArchives.recordId, purchaseIds)));
  return new Map(rows.filter((r) => r.archivedAt != null).map((r) => [r.recordId, r.mode]));
}
