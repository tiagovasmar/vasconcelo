import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { listProductLogistics } from "@/features/costos/product-logistics";
import { averageLines, type CostLines } from "@/features/costos/cost-lines";
import { addPairs, pair, timesPair, type Pair } from "@/features/costos/pairs";
import { sourceKey, unitCosts, type UnitBreakdown } from "@/features/costos/unit-costs";
import { usdToArsExactMinor, usdToArsMinor } from "@/features/fx/convert";
import { suggestedPrice } from "@/features/singles/modelo";
import { titleOf } from "@/features/singles/productos";
import { loadSingleStates } from "@/features/singles/estado";
import { localDay } from "@/features/metricas/model";
import { listInternalArticles } from "./internal-articles";
import { getIncomingSince, getRemovedPurchases } from "./incoming-since";
import { stockSources } from "./stock-sources";
import { transitShares, type TransitShare } from "./tracking";

/** Margen sobre la venta con el que el dueño calcula sus precios (17/12/2026). */
const TARGET = 0.57;

/** Dónde están las unidades de una compra. «viaja» = ya salió y no llegó; «preparando» = tiene despacho pero no salió. */
export type IncomingTrip = {
  state: "sin_despacho" | "preparando" | "viaja" | "en_miami" | "llego"; units: number;
  dispatch: { id: string; label: string; leg: "miami" | "argentina"; carrier: string | null; trackingNumber: string | null; trackingUrl: string | null } | null;
};
export type IncomingSource = { itemId: number; shipmentId: string | null; purchaseId: string; purchase: string; units: number; trips: IncomingTrip[]; cost: UnitBreakdown };
export type IncomingProfit = {
  /** Carta individual (single): una fila por ejemplar. `singleId` null = carta comprada que todavía no tiene publicación. */
  card: { singleId: string | null } | null;
  productId: string; title: string; sku: string; image: string | null; units: number;
  /** Lo ya cargado, por unidad (promedio de sus compras). null = la compra no tiene cotización. */
  soFarMinor: number | null; soFarUsdMinor: number | null;
  /** Costo final por unidad: lo cargado y, donde falta envío o impuestos, la referencia por formato. null = no hay con qué completarlo. */
  estimatedMinor: number | null;
  /** Desglose por unidad en USD y pesos, con los estimados. `cost` = la suma; es el costo final solo si `complete`. */
  lines: CostLines; cost: Pair; complete: boolean;
  missing: Array<"envío" | "impuestos" | "cotización">;
  /** Algún importe que falta se completó con un estimado (el que probó el dueño o la referencia por formato). */
  usesReference: boolean;
  priceMinor: number | null; priceUsdMinor: number | null; suggestedUsdMinor: number | null;
  profitMinor: number | null; profitUsdMinor: number | null; /** Sobre la venta, en dólares. */ margin: number | null;
  sources: IncomingSource[];
};

/**
 * Stock propio que todavía no llegó (unidades libres o destinadas a la tienda; nunca las de pedidos o ventas), con el costo que lleva acumulado y la
 * ganancia que dejaría al precio actual. `assumed` completa solo lo que todavía no tiene importe. Sigue el mismo criterio que el cierre de costos: si algún despacho de la compra tiene importes, el envío y los
 * impuestos salen de los despachos; si no, de los gastos de la compra. Solo lee: no fija costos ni precios.
 * Los singles se compran como artículos internos: cada unidad se muestra como su carta, con su propio precio (`assumedCards` es su estimado aparte).
 */
export async function incomingProfit(db: Db, assumed: Assumed = {}, assumedCards: Assumed = {}) {
  const since = await getIncomingSince(db);
  const articles = new Map((await listInternalArticles(db)).filter((a) => a.category === "carta").map((a) => [a.id, a]));
  const found = (await stockSources(db, new Set(articles.keys()))).filter((r) => r.stock + r.free > 0);
  const legs = found.length ? await transitShares(db, { itemIds: [...new Set(found.map((r) => r.itemId))] }) : [];
  const all = await splitCards(db, found, articles, legs);
  const removed = await getRemovedPurchases(db);
  const pieces = all.filter(({ row: r }) => localDay(r.date) >= since && !removed.has(r.purchaseId));
  // Todas las compras con stock propio por llegar. «anterior» (a la fecha) y «quitada» (por el dueño) se informan y no suman en ningún total.
  const purchases = new Map<string, { id: string; title: string; day: string; units: number; status: "cuenta" | "quitada" | "anterior" }>();
  for (const { row: r, units } of all) {
    const day = localDay(r.date);
    const p = purchases.get(r.purchaseId) ?? { id: r.purchaseId, title: r.purchase, day, units: 0, status: day < since ? "anterior" as const : removed.has(r.purchaseId) ? "quitada" as const : "cuenta" as const };
    p.units += units;
    purchases.set(r.purchaseId, p);
  }
  const { products, fx } = await adminProducts(db);
  const costs = await unitCosts(db, pieces.map((p) => p.row), fx.rate10k);
  const logistics = await listProductLogistics(db);
  const groups = new Map<string, Piece[]>();
  for (const p of pieces) { const key = p.card?.key ?? p.row.productId; groups.set(key, [...(groups.get(key) ?? []), p]); }
  const list = [...groups].map(([productId, own]): IncomingProfit => {
    const product = products.find((p) => p.id === productId);
    const base = catalog.products.find((p) => p.id === productId);
    const card = own[0].card, first = own[0].row, guess = card ? assumedCards : assumed;
    const ref = card ? logistics.get("single") : base ? logistics.get(base.kind) : undefined;
    // Lo que el dueño prueba en pantalla vale antes que la referencia guardada por formato.
    const reference = (usd: number | null | undefined): Pair | null => usd == null || !fx.rate10k ? null : { ars: usdToArsExactMinor(usd, fx.rate10k), usd };
    const units = own.reduce((n, p) => n + p.units, 0);
    const missing = new Set<IncomingProfit["missing"][number]>();
    let invested: Pair | null = pair(0, 1);
    const sources = own.map(({ row: r, units: n, trips: at }): IncomingSource => {
      const cost = costs.get(sourceKey(r.itemId, r.shipmentId))!;
      if (cost.goods === null) missing.add("cotización");
      if (cost.freight === null || cost.miamiPending) missing.add("envío");
      if (cost.customs === null) missing.add("impuestos");
      const loaded = cost.goods && [cost.goods, cost.commission, cost.other, cost.miami, cost.freight, cost.customs].filter((v) => v !== null);
      invested = invested && loaded && addPairs(invested, timesPair(addPairs(...loaded), n));
      return { itemId: r.itemId, purchaseId: r.purchaseId, purchase: r.purchase, shipmentId: r.shipmentId, units: n, trips: at, cost };
    });
    const { lines, total: cost, complete } = averageLines(sources, { freight: reference(guess.shippingUsdMinor ?? ref?.shippingMinor), customs: reference(guess.customsUsdMinor ?? ref?.customsMinor), perKilo: guess.shippingUsdMinor == null });
    const usesReference = lines.freight.estimated || lines.customs.estimated;
    const investedTotal = invested as Pair | null;
    const soFarMinor = investedTotal && Math.round(investedTotal.ars / units), estimatedMinor = complete ? Math.round(cost.ars) : null;
    const priceUsdMinor = product?.usd ?? card?.priceUsdMinor ?? null;
    const priceMinor = product?.ars ?? (priceUsdMinor !== null && fx.rate10k ? usdToArsMinor(priceUsdMinor, fx.rate10k) : null);
    const profitMinor = priceMinor === null || estimatedMinor === null ? null : priceMinor - estimatedMinor;
    // Productos con precio fijo en pesos: su equivalente en dólares de hoy.
    const saleUsd = priceUsdMinor ?? (priceMinor === null ? null : pair(priceMinor, fx.rate10k).usd);
    const profitUsdMinor = !complete || saleUsd === null || cost.usd === null ? null : Math.round(saleUsd - cost.usd);
    return { card: card && { singleId: card.singleId }, productId, title: product?.title ?? card?.title ?? first.title, sku: card?.sku ?? first.sku, image: card ? card.image : first.image ?? null, units, soFarMinor, soFarUsdMinor: investedTotal?.usd == null ? null : Math.round(investedTotal.usd / units), estimatedMinor, lines, cost, complete, missing: [...missing], usesReference,
      priceMinor, priceUsdMinor: saleUsd === null ? null : Math.round(saleUsd), suggestedUsdMinor: complete && cost.usd ? suggestedPrice(Math.round(cost.usd), TARGET) : null,
      profitMinor, profitUsdMinor, margin: profitUsdMinor !== null && saleUsd ? profitUsdMinor / saleUsd * 100 : null, sources };
  }).sort((a, b) => (b.profitMinor ?? -Infinity) * b.units - (a.profitMinor ?? -Infinity) * a.units || a.title.localeCompare(b.title, "es"));
  const priced = list.filter((p) => p.profitMinor !== null);
  const sum = (items: IncomingProfit[], f: (p: IncomingProfit) => number) => items.reduce((n, p) => n + f(p) * p.units, 0);
  return { since, purchases: [...purchases.values()], rows: list, rate10k: fx.rate10k, totals: {
    units: list.reduce((n, p) => n + p.units, 0), investedMinor: sum(list, (p) => p.soFarMinor ?? 0), investedUsdMinor: sum(list, (p) => p.soFarUsdMinor ?? 0),
    /** Solo productos con precio y costo final estimable. */
    revenueMinor: sum(priced, (p) => p.priceMinor!), costMinor: sum(priced, (p) => p.estimatedMinor!), profitMinor: sum(priced, (p) => p.profitMinor!),
    revenueUsdMinor: sum(priced, (p) => p.priceUsdMinor ?? 0), costUsdMinor: sum(priced, (p) => p.cost.usd ?? 0), profitUsdMinor: sum(priced, (p) => p.profitUsdMinor ?? 0),
    withoutProfit: list.length - priced.length,
  } };
}

type Assumed = { shippingUsdMinor?: number | null; customsUsdMinor?: number | null };
type Source = Awaited<ReturnType<typeof stockSources>>[number];
type Card = { key: string; singleId: string | null; title: string; sku: string; image: string | null; priceUsdMinor: number | null };
/** Unidades propias de un origen. En las cartas, `card` dice qué ejemplar es. */
type Piece = { row: Source; units: number; trips: IncomingTrip[]; card: Card | null };

/**
 * Pasa las unidades de cada renglón de cartas a sus ejemplares, por número de unidad. No cuenta los ya vendidos, excluidos ni recibidos.
 * Las unidades sin single creado quedan juntas con el nombre del artículo de la compra.
 */
async function splitCards(db: Db, rows: Source[], articles: Map<string, { title: string; code: string | null }>, legs: TransitShare[]): Promise<Piece[]> {
  const states = rows.some((r) => articles.has(r.productId)) ? await loadSingleStates(db) : [];
  const queue = new Map<number, Card[]>(), loose = new Map<number, number>();
  return rows.flatMap((row): Piece[] => {
    const n = row.stock + row.free, article = articles.get(row.productId);
    if (!article) return [{ row, units: n, trips: trips(row, n, legs), card: null }];
    if (!queue.has(row.itemId)) {
      const own = states.filter((s) => s.row.itemId === row.itemId);
      queue.set(row.itemId, own.filter((s) => !s.sale && !s.arrived && s.row.status !== "excluido").map((s) => {
        const photo = s.photos.find((p) => p.authorized) ?? s.photos[0];
        return { key: s.row.productId, singleId: s.row.id, title: titleOf(s), sku: s.row.sku, image: photo ? photo.publicSrc ?? `/api/admin/singles/fotos?id=${photo.id}&modo=vista` : null, priceUsdMinor: s.row.priceUsdMinor };
      }));
      loose.set(row.itemId, Math.max(0, row.bought - own.length));
    }
    // Un viaje por unidad, para que cada carta muestre el suyo.
    const each = trips(row, n, legs).flatMap((t) => Array.from({ length: t.units }, () => ({ ...t, units: 1 })));
    const cards = queue.get(row.itemId)!.splice(0, n);
    const rest = Math.min(n - cards.length, loose.get(row.itemId)!);
    loose.set(row.itemId, loose.get(row.itemId)! - rest);
    const out: Piece[] = cards.map((card, i) => ({ row, units: 1, trips: [each[i]], card }));
    if (rest) {
      const merged: IncomingTrip[] = [];
      for (const t of each.slice(cards.length, cards.length + rest)) {
        const same = merged.find((m) => m.state === t.state && m.dispatch?.id === t.dispatch?.id);
        if (same) same.units++; else merged.push({ ...t });
      }
      out.push({ row, units: rest, trips: merged, card: { key: row.productId, singleId: null, title: article.title, sku: article.code ?? "", image: null, priceUsdMinor: null } });
    }
    return out;
  });
}

/** Reparte las unidades de un origen según dónde están: en su despacho a Argentina, en un envío a Miami o todavía sin despacho. */
function trips(row: Source, units: number, legs: TransitShare[]): IncomingTrip[] {
  const trip = (id: string, count: number): IncomingTrip => {
    const d = row.tracking.find((t) => t.shipmentId === id);
    if (!d) return { state: "sin_despacho", units: count, dispatch: null };
    const miami = d.leg === "miami";
    const state = miami && d.status === "recibido_origen" ? "en_miami" : d.status === "recibido_argentina" || d.status === "pendiente_revision" ? "llego"
      : d.status === "preparando" && (miami ? d.sentAt : d.transitAt) == null ? "preparando" : "viaja";
    return { state, units: count, dispatch: { id, label: d.label, leg: d.leg, carrier: d.carrier, trackingNumber: d.trackingNumber, trackingUrl: d.trackingUrl } };
  };
  if (row.shipmentId) return [trip(row.shipmentId, units)];
  const waiting = new Map<string, number>();
  for (const l of legs) if (l.itemId === row.itemId && l.waiting > 0 && (l.allocationId === null || l.destination === "reventa")) waiting.set(l.shipmentId, (waiting.get(l.shipmentId) ?? 0) + l.waiting);
  let left = units;
  const out: IncomingTrip[] = [];
  for (const [id, count] of waiting) {
    const n = Math.min(left, count);
    if (n > 0) out.push(trip(id, n));
    left -= n;
  }
  return left > 0 ? [...out, { state: "sin_despacho", units: left, dispatch: null }] : out;
}
