import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { costExpenses, costExpenseShares, costPurchaseItems, costPurchases, importAllocations, importParcels, importTransitParcels, shipments } from "@/db/schema";
import { loadSizes } from "@/features/costos/product-size";
import { expenseShares, itemBaseCostMinor } from "@/features/costos/service";
import { RATE_SCALE } from "@/features/fx/convert";
import { shipmentSplits } from "@/features/importaciones/order-assignments";

/** Un importe por unidad en centavos (con decimales; se redondea al mostrar). El dólar sale de la cotización con la que se pagó, no de la de hoy. */
export type Pair = { ars: number; usd: number | null };
export const pair = (ars: number, rate10k: number | null | undefined): Pair => ({ ars, usd: rate10k ? ars * RATE_SCALE / rate10k : null });
export const addPairs = (...list: Pair[]): Pair => list.reduce((a, b) => ({ ars: a.ars + b.ars, usd: a.usd === null || b.usd === null ? null : a.usd + b.usd }), { ars: 0, usd: 0 });
export const timesPair = (p: Pair, n: number): Pair => ({ ars: p.ars * n, usd: p.usd === null ? null : p.usd * n });

/** Costo por unidad desglosado. null = falta cargar el importe. */
export type UnitBreakdown = {
  goods: Pair | null; commission: Pair; other: Pair;
  /** Lo ya cargado del tramo a Miami (envío e impuestos), y si a ese tramo le falta el importe del envío. */
  miami: Pair; miamiPending: boolean;
  freight: Pair | null; customs: Pair | null;
};
export const sourceKey = (itemId: number, shipmentId: string | null) => `${itemId}:${shipmentId ?? ""}`;

/**
 * Costo por unidad de cada renglón de compra según el despacho en el que viaja. Mismo criterio que el cierre de costos: si algún despacho de la compra tiene
 * importes, el envío y los impuestos salen de los despachos; si no, de los gastos de la compra. Solo lee.
 */
export async function unitCosts(db: Db, rows: { itemId: number; purchaseId: string; shipmentId: string | null }[], currentRate10k: number | null) {
  const out = new Map<string, UnitBreakdown>();
  const purchaseIds = [...new Set(rows.map((r) => r.purchaseId))];
  if (!purchaseIds.length) return out;
  const purchases = await db.select().from(costPurchases).where(inArray(costPurchases.id, purchaseIds));
  const items = await db.select().from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, purchaseIds)).orderBy(costPurchaseItems.id);
  const expenses = await db.select().from(costExpenses).where(inArray(costExpenses.purchaseId, purchaseIds)).orderBy(costExpenses.id);
  const shares = expenses.length ? await db.select().from(costExpenseShares).where(inArray(costExpenseShares.expenseId, expenses.map((e) => e.id))) : [];
  const sizes = await loadSizes(db);
  const itemIds = items.map((i) => i.id);
  const parcels = await db.selectDistinct({ itemId: importAllocations.itemId, shipmentId: importParcels.shipmentId }).from(importParcels)
    .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).where(inArray(importAllocations.itemId, itemIds));
  const legs = await db.selectDistinct({ itemId: importTransitParcels.itemId, shipmentId: importTransitParcels.shipmentId }).from(importTransitParcels).where(inArray(importTransitParcels.itemId, itemIds));
  const shipmentIds = [...new Set([...parcels, ...legs].map((r) => r.shipmentId))];
  const splits = await shipmentSplits(db, shipmentIds);
  const dispatches = new Map((shipmentIds.length ? await db.select().from(shipments).where(inArray(shipments.id, shipmentIds)) : []).map((s) => [s.id, s]));

  /** Pesos por dólar con los que se pagó cada parte del despacho; sin ese dato, la del otro importe del mismo despacho o la de la compra. */
  const dispatchRate = (id: string, field: "freightMinor" | "customsMinor", fallback: number | null) => {
    const s = dispatches.get(id);
    if (!s) return fallback;
    const freight = s.freightMinor && s.freightUsdMinor ? s.freightMinor * RATE_SCALE / s.freightUsdMinor : null;
    const customs = s.customsCurrency === "USD" && s.customsMinor && s.customsOriginalMinor ? s.customsMinor * RATE_SCALE / s.customsOriginalMinor : null;
    return (field === "freightMinor" ? freight ?? customs : customs ?? freight) ?? fallback;
  };
  const splitOf = (shipmentId: string, itemId: number, field: "freightMinor" | "customsMinor") => {
    const s = splits.get(shipmentId);
    const own = s?.rows.filter((r) => r.itemId === itemId) ?? [];
    return { loaded: Boolean(s && s[field] !== null), units: own.reduce((n, r) => n + r.quantity, 0), ars: own.reduce((n, r) => n + (r[field] ?? 0), 0) };
  };
  /** Parte por unidad de un despacho para un renglón de compra. */
  const share = (shipmentId: string, itemId: number, field: "freightMinor" | "customsMinor", fallback: number | null) => {
    const s = splitOf(shipmentId, itemId, field);
    return s.loaded && s.units ? pair(s.ars / s.units, dispatchRate(shipmentId, field, fallback)) : null;
  };

  for (const row of rows) {
    const p = purchases.find((x) => x.id === row.purchaseId)!;
    const own = items.filter((i) => i.purchaseId === p.id);
    const k = own.findIndex((i) => i.id === row.itemId), item = own[k];
    const rate = (p.currency === "USD" ? p.rateToArs10k : p.usdToArs10k) ?? currentRate10k;
    const noRate = p.currency !== "ARS" && !p.rateToArs10k;
    const base = own.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
    const spent = { comisiones_compra: 0, otros: 0, envio: null as number | null, impuestos: null as number | null };
    for (const e of expenses.filter((x) => x.purchaseId === p.id)) {
      const saved = shares.filter((s) => s.expenseId === e.id);
      const amount = e.amountMinor === null ? null : saved.length ? saved.find((s) => s.itemId === item.id)?.shareMinor ?? 0 : noRate && e.allocation === "valor" ? null : expenseShares(own, base, e, sizes)[k];
      if (amount === null) continue;
      if (e.kind === "envio" || e.kind === "impuestos") spent[e.kind] = (spent[e.kind] ?? 0) + amount;
      else spent[e.kind === "comisiones_compra" ? "comisiones_compra" : "otros"] += amount;
    }
    const unit = (n: number) => pair(n / item.quantity, rate);
    const ofItem = parcels.filter((r) => r.itemId === item.id);
    const inDispatch = parcels.some((r) => own.some((i) => i.id === r.itemId) && [splits.get(r.shipmentId)?.freightMinor, splits.get(r.shipmentId)?.customsMinor].some((v) => v != null));
    let miami = pair(0, rate), miamiPending = false;
    for (const leg of legs.filter((l) => l.itemId === item.id)) {
      const freight = splitOf(leg.shipmentId, item.id, "freightMinor"), customs = splitOf(leg.shipmentId, item.id, "customsMinor");
      if (!freight.loaded) miamiPending = true;
      miami = addPairs(miami, pair(freight.ars / item.quantity, dispatchRate(leg.shipmentId, "freightMinor", rate)), pair(customs.ars / item.quantity, dispatchRate(leg.shipmentId, "customsMinor", rate)));
    }
    const goods = noRate ? null : unit(base[k]), commission = unit(spent.comisiones_compra), other = unit(spent.otros);
    let freight = spent.envio === null ? null : unit(spent.envio), customs = spent.impuestos === null ? null : unit(spent.impuestos);
    if (p.status === "confirmada" && item.totalCostMinor !== null && goods) {
      // Compra cerrada: el total está congelado. Los impuestos salen del reparto y el envío es lo que resta, así el desglose siempre suma ese total.
      if (inDispatch) customs = addPairs(pair(0, rate), ...ofItem.map((r) => pair(splitOf(r.shipmentId, item.id, "customsMinor").ars / item.quantity, dispatchRate(r.shipmentId, "customsMinor", rate))));
      customs ??= pair(0, rate);
      const rest = item.totalCostMinor / item.quantity - goods.ars - commission.ars - other.ars - customs.ars - miami.ars;
      freight = pair(rest, ofItem.length && inDispatch ? dispatchRate(ofItem[0].shipmentId, "freightMinor", rate) : rate);
      miamiPending = false;
    } else if (inDispatch) {
      freight = row.shipmentId ? share(row.shipmentId, item.id, "freightMinor", rate) : null;
      customs = row.shipmentId ? share(row.shipmentId, item.id, "customsMinor", rate) : null;
    }
    out.set(sourceKey(row.itemId, row.shipmentId), { goods, commission, other, miami, miamiPending, freight, customs });
  }
  return out;
}
