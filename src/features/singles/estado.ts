import { and, asc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { costPurchaseItems, costPurchases, importAllocations, importParcels, saleLines, sales, shipments, singlePhotos, singleUnits } from "@/db/schema";
import type { DisplayStatus, FieldMeta } from "./modelo";

type Q = Db | Tx;
export type SingleRow = typeof singleUnits.$inferSelect;
export type PhotoRow = typeof singlePhotos.$inferSelect;

export type SingleState = {
  row: SingleRow;
  meta: Record<string, FieldMeta | undefined>;
  photos: PhotoRow[];
  display: DisplayStatus;
  /** Está en manos del dueño en Argentina (recibida, sin seguimiento de despacho, creada desde fotos o marcada a mano). */
  arrived: boolean;
  /** Venta vigente (no anulada) del ejemplar, si la hay. */
  sale: { saleId: string; saleLineId: number; status: string; unitPriceMinor: number; createdAt: number } | null;
  purchase: { id: string; number: number; status: string; managedImport: boolean; supplier: string } | null;
  item: { id: number; productId: string; quantity: number } | null;
  /** Unidades del renglón comprometidas con pedidos/ventas/uso personal (no pueden ser stock propio). */
  committedElsewhere: number;
  /** Unidades del renglón asignadas a stock propio (reventa). */
  ownStockUnits: number;
  /** Despachos donde viajan unidades de stock propio de este renglón (seguimiento interno, solo panel). */
  tracking: Array<{ shipmentId: string; label: string; status: string; carrier: string | null; trackingNumber: string | null; leg: string }>;
};

const ACTIVE: readonly string[] = ["publicado", "reservado"];

/** Estado mostrado: excluido > vendido > reservado > publicado/próximamente (según llegada) > borrador. */
export function displayStatusOf(row: Pick<SingleRow, "status">, sold: boolean, arrived: boolean): DisplayStatus {
  if (row.status === "excluido") return "excluido";
  if (sold) return "vendido";
  if (row.status === "reservado") return "reservado";
  if (row.status === "publicado") return arrived ? "publicado" : "proximamente";
  return "borrador";
}

/**
 * Lee singles con todo lo derivado. Una sola pasada por tabla (singles, fotos, ventas, compras, asignaciones y tramos), sin consultas por fila.
 * La llegada se calcula por renglón: las unidades de stock propio aceptadas en la recepción se reparten entre los singles activos del renglón por número de unidad
 * (mismo criterio por renglón que el tramo a Miami; ver docs/SINGLES.md).
 */
export async function loadSingleStates(q: Q, filter: { ids?: string[]; productIds?: string[]; purchaseId?: string } = {}): Promise<SingleState[]> {
  const where = filter.ids ? inArray(singleUnits.id, filter.ids.length ? filter.ids : ["-"])
    : filter.productIds ? inArray(singleUnits.productId, filter.productIds.length ? filter.productIds : ["-"])
    : filter.purchaseId ? eq(singleUnits.purchaseId, filter.purchaseId) : undefined;
  const rows = await q.select().from(singleUnits).where(where).orderBy(asc(singleUnits.createdAt), asc(singleUnits.purchaseId), asc(singleUnits.itemId), asc(singleUnits.unitIndex), asc(singleUnits.id));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const productIds = rows.map((r) => r.productId);
  const photos = await q.select().from(singlePhotos).where(inArray(singlePhotos.singleId, ids)).orderBy(asc(singlePhotos.position), asc(singlePhotos.id));
  const sold = await q.select({ productId: saleLines.productId, saleId: sales.id, saleLineId: saleLines.id, status: sales.status, unitPriceMinor: saleLines.unitPriceMinor, createdAt: sales.createdAt })
    .from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(and(inArray(saleLines.productId, productIds), ne(sales.status, "anulada")));
  const purchaseIds = [...new Set(rows.flatMap((r) => (r.purchaseId ? [r.purchaseId] : [])))];
  const purchases = purchaseIds.length ? await q.select().from(costPurchases).where(inArray(costPurchases.id, purchaseIds)) : [];
  const itemIds = [...new Set(rows.flatMap((r) => (r.itemId ? [r.itemId] : [])))];
  const items = itemIds.length ? await q.select().from(costPurchaseItems).where(inArray(costPurchaseItems.id, itemIds)) : [];
  const allocations = itemIds.length ? await q.select().from(importAllocations).where(inArray(importAllocations.itemId, itemIds)) : [];
  const parcels = allocations.length ? await q.select({ parcel: importParcels, shipment: shipments }).from(importParcels)
    .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId)).where(inArray(importParcels.allocationId, allocations.map((a) => a.id))) : [];
  // Singles de TODO el renglón (aunque se pidan solo algunos), para repartir las llegadas con el mismo orden siempre.
  const siblings = itemIds.length ? await q.select({ id: singleUnits.id, itemId: singleUnits.itemId, unitIndex: singleUnits.unitIndex, status: singleUnits.status, productId: singleUnits.productId })
    .from(singleUnits).where(inArray(singleUnits.itemId, itemIds)) : [];
  const siblingSold = siblings.length ? new Set((await q.select({ productId: saleLines.productId }).from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(and(inArray(saleLines.productId, siblings.map((s) => s.productId)), ne(sales.status, "anulada")))).map((r) => r.productId)) : new Set<string>();

  return rows.map((row): SingleState => {
    const sale = sold.find((s) => s.productId === row.productId) ?? null;
    const purchase = purchases.find((p) => p.id === row.purchaseId) ?? null;
    const item = items.find((i) => i.id === row.itemId) ?? null;
    const mine = allocations.filter((a) => a.itemId === row.itemId);
    const committedElsewhere = mine.filter((a) => a.destination !== "reventa").reduce((n, a) => n + a.quantity, 0);
    const own = mine.filter((a) => a.destination === "reventa");
    const ownStockUnits = own.reduce((n, a) => n + a.quantity, 0);
    const ownParcels = parcels.filter(({ parcel }) => own.some((a) => a.id === parcel.allocationId));
    const acceptedOwn = ownParcels.reduce((n, { parcel }) => n + parcel.accepted, 0);
    let arrived: boolean;
    if (row.receivedAt !== null || row.source === "fotos" || !purchase || !purchase.managedImport) arrived = true;
    else {
      // Orden de llegada dentro del renglón: primero los activos/vendidos (por unidad), después el resto.
      const ranked = siblings.filter((s) => s.itemId === row.itemId && s.status !== "excluido")
        .sort((a, b) => Number(!(ACTIVE.includes(a.status) || siblingSold.has(a.productId))) - Number(!(ACTIVE.includes(b.status) || siblingSold.has(b.productId))) || (a.unitIndex ?? 0) - (b.unitIndex ?? 0));
      const rank = ranked.findIndex((s) => s.id === row.id) + 1;
      arrived = rank > 0 && acceptedOwn >= rank;
    }
    const tracking = [...new Map(ownParcels.map(({ shipment }) => [shipment.id, { shipmentId: shipment.id, label: shipment.label, status: shipment.status, carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, leg: shipment.leg }])).values()];
    return {
      row, meta: (row.fieldsMeta ?? {}) as Record<string, FieldMeta | undefined>, photos: photos.filter((p) => p.singleId === row.id),
      display: displayStatusOf(row, Boolean(sale), arrived), arrived,
      sale: sale ? { saleId: sale.saleId, saleLineId: sale.saleLineId, status: sale.status, unitPriceMinor: sale.unitPriceMinor, createdAt: sale.createdAt } : null,
      purchase: purchase ? { id: purchase.id, number: purchase.number, status: purchase.status, managedImport: purchase.managedImport, supplier: purchase.supplier } : null,
      item: item ? { id: item.id, productId: item.productId, quantity: item.quantity } : null,
      committedElsewhere, ownStockUnits, tracking,
    };
  });
}

/** Foto que va a la tienda: solo las preparadas (archivo público nuevo) y autorizadas. */
export const publicPhotos = (s: Pick<SingleState, "photos">) => s.photos.filter((p) => p.authorized && p.publicSrc);
