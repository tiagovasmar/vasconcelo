import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { costPurchaseItems, costPurchases, importAllocations, importParcels, inquiryLines, shipmentItems, shipments } from "@/db/schema";
import { trackingUrl } from "@/lib/tracking-url";
import { MIAMI_LABEL, transitShares } from "./tracking";

/**
 * «Despachos vinculados» de cada pedido (información interna del panel; el cliente no la ve).
 *
 * Recorrido: compra → renglón → asignación al pedido (`import_allocations.order_line_id`) → despacho → seguimiento.
 * - Tramo a Argentina: las unidades viajan en `import_parcels`, que apuntan a la ASIGNACIÓN concreta del pedido; dos clientes con el mismo producto
 *   nunca comparten una fila, así que cada uno ve solo los despachos donde viajan sus unidades.
 * - Tramo Japón → Miami: se registra por renglón de compra (`import_transit_parcels`) y se atribuye a las asignaciones con la misma regla determinista que
 *   usa el reparto de costos (`transitShares`: ventas, pedidos en orden de asignación, stock propio, uso personal).
 * - Envíos anteriores por línea de pedido (`shipment_items`) se siguen mostrando.
 * Nada se copia: empresa, número, fechas y estado se leen del despacho en cada visita, así un cambio en Despachos se ve al instante en todos los pedidos.
 */
export type DispatchLink = {
  shipmentId: string; label: string; leg: "argentina" | "miami";
  origin: string; destination: "Argentina" | "Miami";
  carrier: string | null; trackingNumber: string | null; trackingUrl: string | null;
  sentAt: number | null; arrivedAt: number | null; createdAt: number;
  status: string; statusLabel: string;
  units: number;
  lines: Array<{ lineId: number; title: string; quantity: number }>;
};

type Q = Db | Tx;
// Origen deducido de la moneda de la compra: solo RMB y JPY lo indican con certeza; una compra en dólares puede venir de cualquier país.
const ORIGIN_BY_CURRENCY: Record<string, string> = { RMB: "China", JPY: "Japón" };

const SHORT_STATUS: Record<string, string> = {
  preparando: "Armando el despacho",
  enviado_proveedor: "En camino",
  recibido_origen: "En depósito de origen",
  en_transito: "En camino",
  pendiente_revision: "En Argentina · por revisar",
  recibido_argentina: "Recibido en Argentina",
};
export function dispatchStatusLabel(leg: string, status: string): string {
  if (leg === "miami") return status === "enviado_proveedor" ? "En camino a Miami" : MIAMI_LABEL[status] ?? status;
  return SHORT_STATUS[status] ?? status;
}

export async function orderDispatchLinks(q: Q, inquiryIds: string[]): Promise<Map<string, DispatchLink[]>> {
  const out = new Map<string, DispatchLink[]>();
  if (!inquiryIds.length) return out;
  const lines = await q.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId, title: inquiryLines.title }).from(inquiryLines).where(inArray(inquiryLines.inquiryId, inquiryIds));
  if (!lines.length) return out;
  const lineIds = lines.map((l) => l.id);
  const lineOf = new Map(lines.map((l) => [l.id, l]));
  const allocations = await q.select({ id: importAllocations.id, itemId: importAllocations.itemId, orderLineId: importAllocations.orderLineId, currency: costPurchases.currency })
    .from(importAllocations).innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId)).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(and(inArray(importAllocations.orderLineId, lineIds), sql`${importAllocations.quantity} > 0`));
  const [parcels, legacy, transit] = await Promise.all([
    allocations.length ? q.select({ allocationId: importParcels.allocationId, quantity: importParcels.quantity, shipment: shipments }).from(importParcels)
      .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(and(inArray(importParcels.allocationId, allocations.map((a) => a.id)), sql`${importParcels.quantity} > 0`)) : [],
    q.select({ lineId: shipmentItems.lineId, quantity: shipmentItems.quantity, shipment: shipments }).from(shipmentItems)
      .innerJoin(shipments, eq(shipments.id, shipmentItems.shipmentId)).where(inArray(shipmentItems.lineId, lineIds)),
    allocations.length ? transitShares(q, { itemIds: [...new Set(allocations.map((a) => a.itemId))] }) : [],
  ]);
  const allocation = new Map(allocations.map((a) => [a.id, a]));
  const viaMiami = new Set(transit.filter((t) => t.allocationId !== null && t.units > 0).map((t) => t.allocationId!));
  const transitShipments = transit.length ? await q.select().from(shipments).where(inArray(shipments.id, [...new Set(transit.map((t) => t.shipmentId))])) : [];
  const shipmentOf = new Map(transitShipments.map((s) => [s.id, s]));

  type Acc = { link: DispatchLink; origins: Set<string>; byLine: Map<number, number> };
  const acc = new Map<string, Acc>(); // clave: pedido|despacho
  const add = (inquiryId: string, s: typeof shipments.$inferSelect, lineId: number, quantity: number, origin: string) => {
    const k = `${inquiryId}|${s.id}`;
    let entry = acc.get(k);
    if (!entry) {
      const leg = s.leg === "miami" ? "miami" : "argentina";
      entry = {
        link: {
          shipmentId: s.id, label: s.label, leg, origin: "", destination: leg === "miami" ? "Miami" : "Argentina",
          carrier: s.carrier, trackingNumber: s.trackingNumber, trackingUrl: trackingUrl(s.carrier, s.trackingNumber),
          sentAt: s.sentAt, arrivedAt: leg === "miami" ? s.originReceivedAt : s.arrivedAt, createdAt: s.createdAt,
          status: s.status, statusLabel: dispatchStatusLabel(leg, s.status), units: 0, lines: [],
        },
        origins: new Set(), byLine: new Map(),
      };
      acc.set(k, entry);
    }
    entry.origins.add(origin);
    entry.byLine.set(lineId, (entry.byLine.get(lineId) ?? 0) + quantity);
    entry.link.units += quantity;
  };

  for (const p of parcels) {
    const a = allocation.get(p.allocationId);
    const line = a?.orderLineId ? lineOf.get(a.orderLineId) : undefined;
    if (!a || !line) continue;
    add(line.inquiryId, p.shipment, line.id, p.quantity, viaMiami.has(a.id) ? "Miami" : ORIGIN_BY_CURRENCY[a.currency] ?? "Exterior");
  }
  for (const t of transit) {
    if (!t.orderLineId || t.units <= 0 || t.allocationId === null) continue;
    const line = lineOf.get(t.orderLineId);
    const a = allocation.get(t.allocationId);
    const s = shipmentOf.get(t.shipmentId);
    if (!line || !a || !s) continue;
    add(line.inquiryId, s, line.id, t.units, ORIGIN_BY_CURRENCY[a.currency] ?? "Japón");
  }
  for (const r of legacy) {
    const line = lineOf.get(r.lineId);
    if (line) add(line.inquiryId, r.shipment, line.id, r.quantity, "Exterior");
  }

  for (const [k, entry] of acc) {
    const inquiryId = k.slice(0, k.indexOf("|"));
    entry.link.origin = [...entry.origins].sort().join(" y ");
    entry.link.lines = [...entry.byLine].map(([lineId, quantity]) => ({ lineId, title: lineOf.get(lineId)?.title ?? `Artículo ${lineId}`, quantity }));
    const list = out.get(inquiryId) ?? [];
    list.push(entry.link);
    out.set(inquiryId, list);
  }
  // Orden del viaje: primero lo que salió antes (el tramo a Miami queda antes que el despacho a Argentina que lo continúa).
  for (const list of out.values()) list.sort((a, b) => (a.sentAt ?? Infinity) - (b.sentAt ?? Infinity) || a.createdAt - b.createdAt || a.shipmentId.localeCompare(b.shipmentId));
  return out;
}
