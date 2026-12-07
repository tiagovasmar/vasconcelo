import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { importAllocations, importParcels, importTransitParcels, inquiryLines, shipments } from "@/db/schema";

export function importShipmentItems(q: Db | Tx, filters: { shipmentId?: string; lineIds?: number[] }) {
  return q.select({
    lineId: inquiryLines.id, inquiryId: inquiryLines.inquiryId, title: inquiryLines.title, sku: inquiryLines.sku,
    qty: importParcels.quantity, accepted: importParcels.accepted, pending: sql<number>`(${importParcels.quantity} - ${importParcels.accepted} - ${importParcels.missing} - ${importParcels.damaged})::int`,
    id: shipments.id, label: sql<string>`'Envío internacional'`, status: shipments.status,
  }).from(importParcels).innerJoin(importAllocations, eq(importParcels.allocationId, importAllocations.id))
    .innerJoin(inquiryLines, eq(importAllocations.orderLineId, inquiryLines.id)).innerJoin(shipments, eq(importParcels.shipmentId, shipments.id))
    .where(and(
      inArray(inquiryLines.fulfillment, ["encargo", "mayorista"]),
      filters.shipmentId ? eq(shipments.id, filters.shipmentId) : undefined,
      filters.lineIds ? inArray(inquiryLines.id, filters.lineIds) : undefined,
    ));
}

/* ---------- Tramo Japón → Miami ---------- */

/** Etiquetas del tramo a Miami (usa los mismos estados que un despacho: preparando → enviado por el proveedor → recibido en origen = Miami). */
export const MIAMI_LABEL: Record<string, string> = { preparando: "Armando el envío a Miami", enviado_proveedor: "Salió hacia Miami", recibido_origen: "Llegó a Miami" };
export const MIAMI_STATUSES = ["enviado_proveedor", "recibido_origen"] as const;

const PRIORITY: Record<string, number> = { vendido: 0, encargo: 1, reventa: 2, personal: 3 };

export type TransitShare = {
  itemId: number; shipmentId: string; label: string; status: string; createdAt: number;
  /** Destino al que se atribuyen estas unidades (null = unidades sin destino de una compra abierta, cuentan como stock propio). */
  allocationId: number | null; destination: string | null; orderLineId: number | null; saleLineId: number | null;
  /** Unidades que viajaron en este tramo (para repartir su costo). */
  units: number;
  /** De esas, las que todavía no salieron de Miami hacia Argentina (para el seguimiento). */
  waiting: number;
};

/**
 * Atribuye las unidades de cada tramo a Miami a los destinos del renglón de compra. Los tramos se cuentan por renglón (los destinos pueden cambiar mientras
 * viajan), así que se reparten primero a ventas y pedidos y después al stock propio, igual que al despachar a Argentina. Es determinista: misma base → mismo resultado.
 */
export async function transitShares(q: Db | Tx, filters: { itemIds?: number[]; shipmentIds?: string[] } = {}): Promise<TransitShare[]> {
  let itemIds = filters.itemIds;
  if (!itemIds && filters.shipmentIds) {
    if (!filters.shipmentIds.length) return [];
    itemIds = [...new Set((await q.select({ id: importTransitParcels.itemId }).from(importTransitParcels).where(inArray(importTransitParcels.shipmentId, filters.shipmentIds))).map((r) => r.id))];
  }
  if (itemIds && !itemIds.length) return [];
  const legs = await q.select({ t: importTransitParcels, s: shipments }).from(importTransitParcels).innerJoin(shipments, eq(shipments.id, importTransitParcels.shipmentId))
    .where(itemIds ? inArray(importTransitParcels.itemId, itemIds) : undefined).orderBy(shipments.createdAt, shipments.id);
  if (!legs.length) return [];
  const ids = [...new Set(legs.map((r) => r.t.itemId))];
  const allocations = await q.select().from(importAllocations).where(inArray(importAllocations.itemId, ids)).orderBy(importAllocations.id);
  const parcels = allocations.length ? await q.select({ allocationId: importParcels.allocationId, quantity: importParcels.quantity }).from(importParcels)
    .where(inArray(importParcels.allocationId, allocations.map((a) => a.id))) : [];
  const out: TransitShare[] = [];
  for (const itemId of ids) {
    const own = allocations.filter((a) => a.itemId === itemId && a.quantity > 0)
      .sort((a, b) => (PRIORITY[a.destination] ?? 9) - (PRIORITY[b.destination] ?? 9) || a.id - b.id);
    const shipped = (id: number) => parcels.filter((p) => p.allocationId === id).reduce((n, p) => n + p.quantity, 0);
    const costRoom = new Map(own.map((a) => [a.id, a.quantity]));
    const waitRoom = new Map(own.map((a) => [a.id, Math.max(0, a.quantity - shipped(a.id))]));
    for (const { t, s } of legs.filter((r) => r.t.itemId === itemId)) {
      const parts = new Map<number | null, { units: number; waiting: number }>();
      const take = (room: Map<number, number>, total: number, field: "units" | "waiting") => {
        let left = total;
        for (const a of own) {
          if (!left) break;
          const n = Math.min(left, room.get(a.id) ?? 0);
          if (!n) continue;
          room.set(a.id, (room.get(a.id) ?? 0) - n);
          const part = parts.get(a.id) ?? { units: 0, waiting: 0 };
          part[field] += n;
          parts.set(a.id, part);
          left -= n;
        }
        if (left) { const part = parts.get(null) ?? { units: 0, waiting: 0 }; part[field] += left; parts.set(null, part); }
      };
      take(costRoom, t.quantity, "units");
      take(waitRoom, t.quantity - t.forwarded, "waiting");
      for (const [allocationId, part] of parts) {
        const a = own.find((x) => x.id === allocationId);
        out.push({ itemId, shipmentId: s.id, label: s.label, status: s.status, createdAt: s.createdAt, allocationId, destination: a?.destination ?? null,
          orderLineId: a?.orderLineId ?? null, saleLineId: a?.saleLineId ?? null, units: part.units, waiting: part.waiting });
      }
    }
  }
  return out;
}

/** Unidades de líneas de pedido que viajan a Miami y todavía no salieron hacia Argentina: para el avance del pedido («En camino»). */
export async function transitRowsForLines(q: Db | Tx, lineIds: number[]) {
  if (!lineIds.length) return [];
  const items = await q.selectDistinct({ id: importAllocations.itemId }).from(importAllocations).where(inArray(importAllocations.orderLineId, lineIds));
  if (!items.length) return [];
  const shares = await transitShares(q, { itemIds: items.map((r) => r.id) });
  return shares.filter((r) => r.orderLineId !== null && lineIds.includes(r.orderLineId) && r.waiting > 0)
    .map((r) => ({ lineId: r.orderLineId!, qty: r.waiting, id: r.shipmentId, label: MIAMI_LABEL[r.status] ?? r.label, status: r.status === "preparando" ? "preparando" : r.status }));
}
