import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { costExpenses, costExpenseShares, costPurchaseItems, costPurchases, importAllocations, importParcels, importTransitParcels, shipments } from "@/db/schema";
import { loadSizes, sizeOf } from "@/features/costos/product-size";
import { estimatedGrams, isSamurai } from "@/features/costos/samurai";
import { samuraiLegs } from "@/features/costos/samurai-legs";
import { getKiloRate } from "@/features/costos/samurai-rate";
import { expenseShares, itemBaseCostMinor } from "@/features/costos/service";
import { RATE_SCALE } from "@/features/fx/convert";
import { addPairs, pair, type Pair } from "@/features/costos/pairs";
import { shipmentSplits } from "@/features/importaciones/order-assignments";

/** Costo por unidad desglosado. null = falta cargar el importe. */
export type UnitBreakdown = {
  goods: Pair | null; commission: Pair; other: Pair;
  /** Lo ya cargado del tramo a Miami (envío e impuestos), y si a ese tramo le falta el importe del envío. */
  miami: Pair; miamiPending: boolean;
  freight: Pair | null; customs: Pair | null;
  /** Compra a Samurai: `miami` y `customs` son el envío y los impuestos a EE.UU. ya incluidos en lo pagado, y `freight` es solo el envío a Argentina por kilo. */
  samurai?: { /** Envío a Argentina estimado: peso aproximado según el tamaño × tarifa por kilo. */ estimate: Pair; grams: number };
};
export const sourceKey = (itemId: number, shipmentId: string | null) => `${itemId}:${shipmentId ?? ""}`;

/**
 * Costo por unidad de cada renglón de compra según el despacho en el que viaja. Mismo criterio que el cierre de costos: si algún despacho de la compra tiene
 * importes, el envío y los impuestos salen de los despachos; si no, de los gastos de la compra. Solo lee.
 */
export async function unitCosts(db: Db, rows: { itemId: number; purchaseId: string; shipmentId: string | null }[], currentRate10k: number | null) {
  const out = new Map<string, UnitBreakdown>();
  const wanted = [...new Set(rows.map((r) => r.purchaseId))];
  if (!wanted.length) return out;
  const purchases = await db.select().from(costPurchases).where(inArray(costPurchases.id, wanted));
  const purchaseIds = wanted, kiloCents = await getKiloRate(db);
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

  const legRules = await samuraiLegs(db, splits.values());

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
    if (isSamurai(p.supplier)) {
      const goods = noRate ? null : unit(base[k]), commission = unit(spent.comisiones_compra), other = unit(spent.otros);
      const invoice = spent.envio === null ? null : unit(spent.envio);
      // Sin envío en la factura y con precio en otra moneda, el tramo a Miami es el envío a EE.UU.; con precio en dólares todo incluido, es el envío a Argentina.
      const legIsUs = legRules.legIsUs.has(p.id) || (invoice === null && p.currency !== "USD");
      const toMiami = legs.filter((l) => l.itemId === item.id).map((l) => ({ id: l.shipmentId, ...splitOf(l.shipmentId, item.id, "freightMinor") }));
      const counted = toMiami.filter((l) => l.loaded && l.units && (legIsUs || legRules.kilo.has(l.id))), countedUnits = counted.reduce((n, l) => n + l.units, 0);
      // Cada tramo pesa por las unidades que llevó: así varios tramos parciales no se suman como si todas hubieran pasado por todos.
      const legSum = addPairs(pair(0, rate), ...counted.map((l) => pair(l.ars / item.quantity, dispatchRate(l.id, "freightMinor", rate))));
      const usTaxes = spent.impuestos !== null ? unit(spent.impuestos) : addPairs(pair(0, rate), ...toMiami.map((l) => pair(splitOf(l.id, item.id, "customsMinor").ars / item.quantity, dispatchRate(l.id, "customsMinor", rate))));
      const miami = invoice ?? (legIsUs ? legSum : pair(0, rate)), miamiPending = legIsUs && countedUnits < item.quantity;
      const own = row.shipmentId ? share(row.shipmentId, item.id, "freightMinor", rate) : null;
      const ownUnits = ofItem.map((r) => splitOf(r.shipmentId, item.id, "freightMinor")).reduce((n, r) => n + (r.loaded ? r.units : 0), 0);
      const toArgentina = legIsUs || !counted.length ? own : own ? addPairs(legSum, own) : countedUnits + ownUnits >= item.quantity ? legSum : null;
      // Un despacho viejo a Argentina con impuestos propios los conserva: es plata pagada.
      const local = row.shipmentId ? share(row.shipmentId, item.id, "customsMinor", rate) : null;
      const customs = local ? addPairs(usTaxes, local) : usTaxes;
      const grams = estimatedGrams(sizeOf(item.productId, sizes)), usd = grams * kiloCents / 1000, today = currentRate10k ?? rate;
      out.set(sourceKey(row.itemId, row.shipmentId), { goods, commission, other, miami, miamiPending, customs, freight: toArgentina, samurai: { grams, estimate: { usd, ars: today ? usd * today / RATE_SCALE : 0 } } });
      continue;
    }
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
