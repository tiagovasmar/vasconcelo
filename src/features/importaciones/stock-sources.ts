import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminRecordArchives, saleLines, sales, importAllocations, importParcels, importPurchaseSuggestions } from "@/db/schema";
import { weightRates } from "./weight-rates";
import { transitShares } from "./tracking";
import { dispatchStatusLabel, type DispatchLink } from "./order-dispatches";
import { trackingUrl } from "@/lib/tracking-url";
import { catalog } from "@/content/catalog";
import { SaleError } from "@/features/sales/errors";
import { itemStates } from "./dispatch-lines";
import { lockPurchaseFor } from "./order-assignments";
import { purchaseNames } from "./purchase-names";
import { purchaseTitle } from "./purchase-number";
import { isInternalProduct } from "./internal-articles";

type State = Awaited<ReturnType<typeof itemStates>>[number];
const pending = (p: State["parcels"][number]["parcel"]) => p.quantity - p.accepted - p.damaged - p.missing;

// Cada origen conserva su compra y, si ya está viajando, el despacho exacto.
async function sources(db: Db | Tx, states: State[], cards?: ReadonlySet<string>) {
  if (!states.length) return [];
  const suggestions = await db.select().from(importPurchaseSuggestions).where(and(
    eq(importPurchaseSuggestions.status, "pendiente"), inArray(importPurchaseSuggestions.itemId, states.map(s => s.item.id))));
  return states.flatMap(s => {
    if (isInternalProduct(s.item.productId) && !cards?.has(s.item.productId)) return [];
    let protectedQty = suggestions.filter(r => r.itemId === s.item.id).reduce((n, r) => n + r.quantity, 0);
    const legs = new Map<string | null, string>([[null, s.inMiami ? "En Miami" : s.inTransitMiami ? "Camino a Miami" : "Sin despacho a Argentina"]]);
    for (const { shipment } of s.parcels) legs.set(shipment.id, shipment.label);
    return [...legs].flatMap(([shipmentId, label]) => {
      const pieces = s.allocations.filter(a => a.destination === "reventa" && a.visibility !== "preventa").map(a => {
        const parcel = s.parcels.find(r => r.parcel.allocationId === a.id && r.shipment.id === shipmentId)?.parcel;
        const units = shipmentId === null ? a.quantity - s.shippedBy(a.id) : parcel ? pending(parcel) : 0;
        return { a, parcel, units };
      }).filter(r => r.units > 0);
      const stock = pieces.reduce((n, r) => n + (r.a.visibility === "proximamente" ? r.units : 0), 0);
      const unassigned = shipmentId === null ? Math.max(0, s.unassigned) : 0;
      const free = unassigned + pieces.reduce((n, r) => n + (r.a.visibility === "privado" ? r.units : 0), 0);
      const reserved = Math.min(free, protectedQty);
      protectedQty -= reserved;
      const committed = s.allocations.flatMap(a => {
        if (a.destination !== "vendido" || !a.saleLineId) return [];
        const parcel = s.parcels.find(r => r.parcel.allocationId === a.id && r.shipment.id === shipmentId)?.parcel;
        const units = shipmentId === null ? a.quantity - s.shippedBy(a.id) : parcel ? pending(parcel) : 0;
        return units > 0 ? [{ lineId: a.saleLineId, units }] : [];
      });
      if (free - reserved + stock === 0 && !committed.length) return [];
      return [{ itemId: s.item.id, productId: s.item.productId, shipmentId, label, stock, committed, free: free - reserved, pieces, unassigned, purchase: s.purchase, item: s.item }];
    });
  });
}

/** `cards`: artículos internos (cartas) que además se quieren ver; sin eso, solo productos del catálogo. */
export async function stockSources(db: Db, cards?: ReadonlySet<string>) {
  const archived = new Set((await db.select().from(adminRecordArchives).where(and(eq(adminRecordArchives.kind, "purchase"),
    sql`${adminRecordArchives.archivedAt} is not null`))).map(r => r.recordId));
  const states = (await itemStates(db)).filter(s => !archived.has(s.purchase.id));
  const rows = await sources(db, states, cards);
  const soldIds = rows.flatMap(r => r.committed.map(c => c.lineId));
  const sold = soldIds.length ? await db.select({ lineId: saleLines.id, id: sales.id, contact: sales.customerContact, note: sales.note })
    .from(saleLines).innerJoin(sales, eq(sales.id, saleLines.saleId)).where(and(inArray(saleLines.id, soldIds), eq(sales.status, "agendada"))) : [];
  const links = new Map<number, DispatchLink[]>();
  const active = states.filter(s => rows.some(r => r.itemId === s.item.id));
  const transit = active.some(s => s.legs.length) ? await transitShares(db, { itemIds: active.map(s => s.item.id) }) : [];
  const weights = await weightRates(db, [...new Set(active.flatMap(s => s.parcels.map(r => r.shipment.id)))]);
  for (const s of active) {
    const list: DispatchLink[] = [];
    const add = (sh: State["parcels"][number]["shipment"], units: number, via: boolean) => {
      if (!units) return;
      const miami = sh.leg === "miami";
      const byWeight = weights.has(sh.id);
      list.push({ shipmentId: sh.id, label: sh.label, leg: miami ? "miami" : "argentina",
        origin: via || byWeight ? "Miami" : s.purchase.currency === "JPY" ? "Japón" : s.purchase.currency === "RMB" ? "China" : "Exterior",
        destination: miami ? "Miami" : "Argentina", byWeight, units, lines: [],
        carrier: sh.carrier, trackingNumber: sh.trackingNumber, trackingUrl: trackingUrl(sh.carrier, sh.trackingNumber),
        transitAt: sh.transitAt, sentAt: sh.sentAt, arrivedAt: miami ? sh.originReceivedAt : sh.arrivedAt,
        createdAt: sh.createdAt, status: sh.status, statusLabel: dispatchStatusLabel(sh.leg, sh.status) });
    };
    const relevant = s.allocations.filter(a => a.destination === "reventa" || sold.some(r => r.lineId === a.saleLineId));
    const legs = transit.filter(t => t.itemId === s.item.id && (t.allocationId === null || relevant.some(a => a.id === t.allocationId)));
    for (const { shipment } of s.legs) add(shipment, legs.filter(t => t.shipmentId === shipment.id).reduce((n,t)=>n+t.units,0), false);
    for (const sh of new Map(s.parcels.map(r => [r.shipment.id, r.shipment])).values()) {
      const parts = s.parcels.filter(r => r.shipment.id === sh.id && relevant.some(a => a.id === r.parcel.allocationId));
      add(sh, parts.reduce((n,r)=>n+pending(r.parcel),0), parts.some(r => legs.some(t => t.allocationId === r.parcel.allocationId && t.units > 0)));
    }
    links.set(s.item.id, list);
  }
  const names = await purchaseNames(db, [...new Set(rows.map(r => r.purchase.id))]);
  return rows.map(({ itemId, productId, shipmentId, label, stock, free, purchase, item, committed }) => {
    const p = catalog.products.find(p => p.id === productId);
    const presales = committed.flatMap(c => {
      const sale = sold.find(r => r.lineId === c.lineId);
      return sale ? [{ id: sale.id, contact: sale.contact, units: c.units, reservation: sale.note === "Reserva de mercadería en camino" }] : [];
    });
    return { itemId, productId, shipmentId, label, stock, free, presales, tracking: links.get(itemId) ?? [], title: p?.title ?? productId, sku: p?.sku ?? "", image: p?.images[0]?.src,
      purchaseId: purchase.id, purchase: [purchaseTitle(purchase), names.get(purchase.id)].filter(Boolean).join(" · "),
      date: purchase.purchasedAt, currency: purchase.currency, unit: item.unitPriceOriginalMinor, bought: item.quantity };
  }).filter(r => r.free || r.stock || r.presales.length).sort((a,b) => b.date - a.date);
}

const count = z.number().int().min(0).max(1_000_000);
export async function assignStockSource(db: Db, body: unknown) {
  const parsed = z.object({ itemId: z.number().int().positive(), productId: z.string().min(1), shipmentId: z.string().nullable(),
    expected: count, free: count, target: count }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el origen y la cantidad.");
  const v = parsed.data;
  return db.transaction(async tx => {
    const { p } = await lockPurchaseFor(tx, v.itemId);
    const [s] = await itemStates(tx, [v.itemId]);
    const row = (await sources(tx, [s])).find(r => r.shipmentId === v.shipmentId && r.productId === v.productId);
    if (!row || row.stock !== v.expected || row.free !== v.free || v.target > row.stock + row.free)
      throw new SaleError(409, "stale", "La disponibilidad cambió. Actualizá la lista antes de asignar.");
    const adding = v.target > row.stock;
    let left = Math.abs(v.target - row.stock);
    if (!left) return { changed: false };
    const visibility = adding ? "proximamente" : "privado";
    const delta = left;
    if (adding) left -= Math.min(row.unassigned, left);
    for (const { a, parcel, units } of row.pieces) {
      if (!left || a.visibility === visibility) continue;
      const take = Math.min(left, units);
      if (parcel) await tx.update(importParcels).set({ quantity: parcel.quantity - take, revision: parcel.revision + 1 }).where(eq(importParcels.id, parcel.id));
      if (take === a.quantity && !s.parcels.some(r => r.parcel.allocationId === a.id)) {
        await tx.delete(importAllocations).where(eq(importAllocations.id, a.id));
      } else await tx.update(importAllocations).set({ quantity: a.quantity - take }).where(eq(importAllocations.id, a.id));
      left -= take;
    }
    if (left) throw new SaleError(409, "stale", "No quedan suficientes unidades.");
    if (adding || v.shipmentId || p.status !== "borrador") {
      const dest = s.allocations.find(a => a.destination === "reventa" && a.visibility === visibility);
      const [allocation] = dest
        ? await tx.update(importAllocations).set({ quantity: dest.quantity + delta }).where(eq(importAllocations.id, dest.id)).returning()
        : await tx.insert(importAllocations).values({ itemId: v.itemId, destination: "reventa", visibility, quantity: delta }).returning();
      if (v.shipmentId) await tx.insert(importParcels).values({ allocationId: allocation.id, shipmentId: v.shipmentId, quantity: delta })
        .onConflictDoUpdate({ target: [importParcels.shipmentId, importParcels.allocationId],
          set: { quantity: sql`${importParcels.quantity} + ${delta}`, revision: sql`${importParcels.revision} + 1` } });
    }
    return { changed: true };
  });
}
