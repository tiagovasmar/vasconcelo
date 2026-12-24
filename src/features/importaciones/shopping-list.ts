import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings, costPurchases, importAllocations, importPurchaseSuggestions, inquiries, inquiryLines, inquirySales, lineDeliveries, orderTracks, saleLines, sales, shipmentItems } from "@/db/schema";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { catalog } from "@/content/catalog";

/**
 * Lista de compra: qué falta comprar de los pedidos con mercadería por encargo (mayoristas aprobados y encargos).
 * Solo LEE. Armar la lista o abrir el borrador no marca nada como comprado ni asigna unidades.
 *
 * Para cada línea:
 *  - cubierto = unidades asignadas desde compras (`import_allocations`) + unidades de envíos anteriores por pedido (`shipment_items`)
 *    + unidades de ventas vigentes vinculadas al pedido (stock propio ya entregado o descontado);
 *  - en compra sin asignar = sugerencias pendientes de compras guardadas desde una lista anterior (ya compradas, falta confirmar la asignación);
 *  - faltante = cantidad − cubierto − en compra sin asignar (nunca negativo);
 *  - las unidades asignadas desde una compra ya están pedidas (cuentan en `covered`); una marca manual anterior «Pedido al proveedor» también se respeta.
 *  - las unidades ya entregadas al cliente nunca figuran como faltantes.
 * Se excluyen pedidos entregados, cancelados o rechazados, eliminados del panel y solicitudes mayoristas todavía sin aprobar.
 */
export type ShoppingLine = {
  lineId: number; inquiryId: string; productId: string; sku: string; title: string;
  quantity: number; covered: number; inPurchase: number; missing: number;
  /** Marcada «Pedido al proveedor» en la ficha del pedido mayorista. */
  ordered: boolean;
  inPurchaseRefs: Array<{ purchaseId: string; quantity: number }>;
};
export type ShoppingOrder = { inquiryId: string; kind: "mayorista" | "encargo"; name: string | null; createdAt: number; lines: ShoppingLine[]; missing: number };

export async function shoppingListOrders(db: Db | Tx, onlyIds?: string[]): Promise<ShoppingOrder[]> {
  const rows = await db.select({ line: inquiryLines, track: orderTracks, name: inquiries.contactName, source: inquiries.source })
    .from(inquiryLines).innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiryLines.inquiryId)).innerJoin(inquiries, eq(inquiries.id, inquiryLines.inquiryId))
    .where(and(
      inArray(orderTracks.kind, ["mayorista", "encargo"]), inArray(inquiryLines.fulfillment, ["mayorista", "encargo"]),
      sql`${orderTracks.cancelledAt} is null`, recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`),
      // Una solicitud web sin importe ni avance todavía no es un pedido aprobado.
      sql`not (${inquiries.source} = 'web' and ${orderTracks.stage} = 'solicitud_recibida' and ${orderTracks.agreedMinor} is null)`,
      // Entregado: por la etapa o por la casilla «Pedido entregado al cliente», que es independiente de la etapa.
      sql`${orderTracks.stage} <> 'entregado'`, sql`${orderTracks.customerDeliveredAt} is null`,
      onlyIds ? inArray(orderTracks.inquiryId, onlyIds.length ? onlyIds : ["-"]) : undefined,
    )).orderBy(orderTracks.createdAt, inquiryLines.id);
  if (!rows.length) return [];
  const lineIds = rows.map((r) => r.line.id);
  const inquiryIds = [...new Set(rows.map((r) => r.line.inquiryId))];
  const [allocated, legacy, sold, suggested, checks, delivered] = await Promise.all([
    db.select({ lineId: importAllocations.orderLineId, n: sql<number>`sum(${importAllocations.quantity})::int` }).from(importAllocations)
      .where(inArray(importAllocations.orderLineId, lineIds)).groupBy(importAllocations.orderLineId),
    db.select({ lineId: shipmentItems.lineId, n: sql<number>`sum(${shipmentItems.quantity})::int` }).from(shipmentItems)
      .where(inArray(shipmentItems.lineId, lineIds)).groupBy(shipmentItems.lineId),
    db.select({ inquiryId: inquirySales.inquiryId, productId: saleLines.productId, n: sql<number>`sum(${saleLines.quantity})::int` }).from(inquirySales)
      .innerJoin(sales, eq(sales.id, inquirySales.saleId)).innerJoin(saleLines, eq(saleLines.saleId, sales.id))
      .where(and(inArray(inquirySales.inquiryId, inquiryIds), eq(inquirySales.active, true), sql`${sales.status} <> 'anulada'`))
      .groupBy(inquirySales.inquiryId, saleLines.productId),
    db.select({ lineId: importPurchaseSuggestions.orderLineId, purchaseId: importPurchaseSuggestions.purchaseId, n: importPurchaseSuggestions.quantity }).from(importPurchaseSuggestions)
      .innerJoin(costPurchases, eq(costPurchases.id, importPurchaseSuggestions.purchaseId))
      .where(and(inArray(importPurchaseSuggestions.orderLineId, lineIds), eq(importPurchaseSuggestions.status, "pendiente"), recordArchiveFilter("purchase", sql`${costPurchases.id}`))),
    // Marca manual anterior «Pedido al proveedor» (la casilla ya no existe; la marca nueva sale de las unidades asignadas, que ya cuentan en `covered`).
    db.select({ key: adminSettings.key, value: adminSettings.value }).from(adminSettings).where(inArray(adminSettings.key, lineIds.map((id) => `wholesale_line_check:${id}`))),
    db.select({ lineId: lineDeliveries.lineId, n: sql<number>`sum(${lineDeliveries.quantity})::int` }).from(lineDeliveries)
      .where(inArray(lineDeliveries.lineId, lineIds)).groupBy(lineDeliveries.lineId),
  ]);
  const orderedLines = new Set(checks.filter((c) => { try { return (JSON.parse(c.value) as { ordered?: unknown }).ordered === true; } catch { return false; } })
    .map((c) => Number(c.key.slice("wholesale_line_check:".length))));
  // Las ventas vinculadas cubren por producto: se reparten entre las líneas del mismo producto en orden.
  const saleLeft = new Map(sold.map((s) => [`${s.inquiryId}|${s.productId}`, s.n]));
  const orders = new Map<string, ShoppingOrder>();
  for (const { line, track, name } of rows) {
    const bySale = (() => {
      const k = `${line.inquiryId}|${line.productId}`;
      const take = Math.min(saleLeft.get(k) ?? 0, line.quantity);
      if (take) saleLeft.set(k, (saleLeft.get(k) ?? 0) - take);
      return take;
    })();
    // Lo ya entregado no se compra de nuevo, aunque nunca se haya asignado desde una compra (no se suma: suelen ser las mismas unidades).
    const covered = Math.min(line.quantity, Math.max(delivered.find((d) => d.lineId === line.id)?.n ?? 0, (allocated.find((a) => a.lineId === line.id)?.n ?? 0) + (legacy.find((a) => a.lineId === line.id)?.n ?? 0) + bySale));
    const refs = suggested.filter((x) => x.lineId === line.id).map((x) => ({ purchaseId: x.purchaseId, quantity: x.n }));
    const inPurchase = Math.min(line.quantity - covered, refs.reduce((n, x) => n + x.quantity, 0));
    const ordered = orderedLines.has(line.id);
    const missing = ordered ? 0 : Math.max(0, line.quantity - covered - inPurchase);
    const order = orders.get(line.inquiryId) ?? { inquiryId: line.inquiryId, kind: track.kind as "mayorista" | "encargo", name, createdAt: track.createdAt, lines: [], missing: 0 };
    order.lines.push({ lineId: line.id, inquiryId: line.inquiryId, productId: line.productId, sku: line.sku, title: line.title, quantity: line.quantity, covered, inPurchase, missing, ordered, inPurchaseRefs: refs });
    order.missing += missing;
    orders.set(line.inquiryId, order);
  }
  return [...orders.values()];
}

export type ShoppingProduct = {
  productId: string; sku: string; title: string; total: number;
  orders: Array<{ inquiryId: string; name: string | null; lineId: number; missing: number; quantity: number; covered: number; inPurchase: number }>;
};

/** Agrupa por producto y SKU solo el faltante de los pedidos elegidos (las líneas ya cubiertas no aparecen). */
export function groupShoppingList(orders: ShoppingOrder[]): ShoppingProduct[] {
  const products = new Map<string, ShoppingProduct>();
  for (const order of orders) for (const line of order.lines) {
    if (line.missing <= 0) continue;
    const product = catalog.products.find((p) => p.id === line.productId);
    const entry = products.get(line.productId) ?? { productId: line.productId, sku: product?.sku ?? line.sku, title: product?.title ?? line.title, total: 0, orders: [] };
    entry.total += line.missing;
    entry.orders.push({ inquiryId: order.inquiryId, name: order.name, lineId: line.lineId, missing: line.missing, quantity: line.quantity, covered: line.covered, inPurchase: line.inPurchase });
    products.set(line.productId, entry);
  }
  return [...products.values()].sort((a, b) => a.title.localeCompare(b.title, "es"));
}
