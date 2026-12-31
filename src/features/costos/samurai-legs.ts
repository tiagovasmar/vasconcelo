import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { costExpenses, costPurchaseItems, costPurchases } from "@/db/schema";
import type { ShipmentSplit } from "@/features/importaciones/order-assignments";
import { loadSizes } from "./product-size";
import { isSamurai, repeatsInvoice } from "./samurai";
import { expenseShares, itemBaseCostMinor } from "./service";

export type SamuraiLegs = {
  /** Compras de Samurai que viajan en estos despachos. */
  purchases: Set<string>;
  /** Con impuestos en la factura: los del tramo a Miami no se suman otra vez. */
  taxed: Set<string>;
  /** Sin envío en la factura y en otra moneda: el tramo a Miami es el envío a EE. UU., no el envío por kilo. */
  legIsUs: Set<string>;
  /** Tramos a Miami cuyo importe es el envío por kilo a Argentina. Los que repiten la factura o están en 0 no figuran. */
  kilo: Set<string>;
};

/**
 * Qué representa el envío cargado en cada tramo a Miami para las compras de Samurai. Se compara el TOTAL del tramo con lo facturado por todas las unidades de
 * Samurai que viajan en él: por renglón no sirve, porque la factura y el tramo pueden repartir distinto (por tamaño, por volumen o entre varias compras).
 */
export async function samuraiLegs(q: Db | Tx, splits: Iterable<ShipmentSplit>): Promise<SamuraiLegs> {
  const out: SamuraiLegs = { purchases: new Set(), taxed: new Set(), legIsUs: new Set(), kilo: new Set() };
  const all = [...splits];
  const ids = [...new Set(all.flatMap((s) => s.rows.flatMap((r) => r.purchaseId ? [r.purchaseId] : [])))];
  const purchases = ids.length ? (await q.select().from(costPurchases).where(inArray(costPurchases.id, ids))).filter((p) => isSamurai(p.supplier)) : [];
  if (!purchases.length) return out;
  const own = purchases.map((p) => p.id);
  const [items, expenses, sizes] = await Promise.all([
    q.select().from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, own)).orderBy(costPurchaseItems.id),
    q.select().from(costExpenses).where(inArray(costExpenses.purchaseId, own)).orderBy(costExpenses.id), loadSizes(q)]);
  const invoiced = new Map<number, number>();
  for (const p of purchases) {
    out.purchases.add(p.id);
    const list = items.filter((i) => i.purchaseId === p.id), freight = expenses.filter((e) => e.purchaseId === p.id && e.kind === "envio");
    if (expenses.some((e) => e.purchaseId === p.id && e.kind === "impuestos")) out.taxed.add(p.id);
    if (!freight.length && p.currency !== "USD") out.legIsUs.add(p.id);
    const base = list.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
    for (const e of freight) expenseShares(list, base, e, sizes).forEach((share, k) => invoiced.set(list[k].id, (invoiced.get(list[k].id) ?? 0) + share / list[k].quantity));
  }
  for (const s of all) {
    if (s.leg !== "miami" || !s.freightMinor) continue;
    const rows = s.rows.filter((r) => r.purchaseId && out.purchases.has(r.purchaseId) && !out.legIsUs.has(r.purchaseId));
    const loaded = rows.reduce((n, r) => n + (r.freightMinor ?? 0), 0);
    if (loaded > 0 && !repeatsInvoice(loaded, rows.reduce((n, r) => n + (invoiced.get(r.itemId!) ?? 0) * r.quantity, 0))) out.kilo.add(s.shipmentId);
  }
  return out;
}
