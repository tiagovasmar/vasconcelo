import { and, eq, sql } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { adminRecordArchives, costPurchaseItems, costPurchases, importAllocations, importParcels } from "@/db/schema";
import { adminProducts } from "@/features/admin/operations";
import { listInternalArticles } from "@/features/importaciones/internal-articles";
import { purchaseTitle } from "@/features/importaciones/purchase-number";
import { loadSingleStates } from "@/features/singles/estado";
import { titleOf } from "@/features/singles/productos";
import { costHistory, type CostHistory } from "./cost-history";
import { averageLines, isComplete, type CostLines, type CostPiece, type SamuraiLines } from "./cost-lines";
import { listProductCosts } from "./product-costs";
import { pair, type Pair } from "./pairs";
import { isSamurai, type CostOrigin } from "./samurai";
import { sourceKey, unitCosts } from "./unit-costs";

export type AveragePurchase = { id: string; itemId: number; title: string; at: number; units: number; lines: CostLines; total: Pair; complete: boolean; samurai: SamuraiLines | null };
export type AverageRow = {
  productId: string; title: string; sku: string; image: string | null; href: string; group: "sellados" | "singles" | "internos";
  units: number;
  /** Unidades con todos los importes. Si hay alguna, el promedio sale solo de esas; si no hay ninguna, es lo cargado hasta ahora. */
  completeUnits: number;
  lines: CostLines; total: Pair; complete: boolean; missing: string[];
  /** Ninguna unidad tiene pagado el envío a Argentina y se completó con el peso aproximado y la tarifa por kilo. */
  estimated: boolean;
  /** Reparto propio de Samurai; null si alguna unidad se compró en otro lado. */
  samurai: SamuraiLines | null;
  /** El producto también se compró en el otro grupo de proveedores (solo en las planillas divididas). */
  elsewhere: boolean;
  /** Costo cargado a mano en «Costos por producto»: solo se muestra, no entra en el promedio. */
  manual: Pair | null;
  price: Pair | null; profit: Pair | null; margin: number | null;
  purchases: AveragePurchase[];
  /** Una entrada por compra. En las cartas no se compara una compra con otra: cada ejemplar es distinto. */
  history: CostHistory;
};

export type AverageSheet = { rows: AverageRow[]; samurai: AverageRow[]; resto: AverageRow[]; rate10k: number | null };
/** Costo promedio de cada producto, ponderado por unidades, con todas las compras vigentes (abiertas o cerradas). `rows` junta todas las compras; `samurai` y `resto` promedian solo las de cada grupo. Solo lee: no cambia costos ni precios. */
export async function averageCostSheet(db: Db): Promise<AverageSheet> {
  const archived = new Set((await db.select({ id: adminRecordArchives.recordId }).from(adminRecordArchives)
    .where(and(eq(adminRecordArchives.kind, "purchase"), sql`${adminRecordArchives.archivedAt} is not null`))).map((r) => r.id));
  const bought = (await db.select({ item: costPurchaseItems, purchase: costPurchases }).from(costPurchaseItems)
    .innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId)).orderBy(costPurchaseItems.id)).filter((r) => !archived.has(r.purchase.id));
  const sent = await db.select({ itemId: importAllocations.itemId, shipmentId: importParcels.shipmentId, units: sql<number>`sum(${importParcels.quantity})`.mapWith(Number) })
    .from(importParcels).innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).groupBy(importAllocations.itemId, importParcels.shipmentId);
  const [{ products, fx }, articles, states] = await Promise.all([adminProducts(db), listInternalArticles(db), loadSingleStates(db)]);
  const rate10k = fx.rate10k;
  // Cada renglón de compra, partido según el despacho en el que viajó.
  const pieces = bought.flatMap(({ item, purchase }) => {
    const own = sent.filter((s) => s.itemId === item.id && s.units > 0);
    const rest = item.quantity - own.reduce((n, s) => n + s.units, 0);
    return [...own.map((s) => ({ shipmentId: s.shipmentId as string | null, units: s.units })), ...(rest > 0 ? [{ shipmentId: null, units: rest }] : [])]
      .map((s) => ({ ...s, itemId: item.id, purchaseId: purchase.id }));
  });
  const costs = await unitCosts(db, pieces, rate10k);
  const manual = await listProductCosts(db, products.map((p) => p.id));
  const build = (origin: CostOrigin | null) => {
  const kept = bought.filter((r) => origin === null || isSamurai(r.purchase.supplier) === (origin === "samurai"));
  const byProduct = Map.groupBy(kept, (r) => r.item.productId), everywhere = new Set(bought.filter((r) => !kept.includes(r)).map((r) => r.item.productId));
  const manualOnly = origin === "samurai" ? [] : products.filter((p) => !everywhere.has(p.id) && !byProduct.has(p.id) && manual.get(p.id)?.cost).map((p) => p.id);
  return [...byProduct.keys(), ...manualOnly].map((productId): AverageRow => {
    const own = byProduct.get(productId) ?? [];
    const piecesOf = (match: (r: (typeof pieces)[number]) => boolean): CostPiece[] => pieces.filter(match).map((r) => ({ units: r.units, cost: costs.get(sourceKey(r.itemId, r.shipmentId))! }));
    const itemIds = new Set(own.map((r) => r.item.id));
    const all = piecesOf((r) => itemIds.has(r.itemId)), done = all.filter(isComplete);
    const { lines, total, complete, samurai } = averageLines(done.length ? done : all, { freight: null, customs: null, perKilo: true });
    const estimated = own.length > 0 && !done.length && complete;
    const product = products.find((p) => p.id === productId), base = catalog.products.find((p) => p.id === productId);
    const article = articles.find((a) => a.id === productId);
    const cards = states.filter((s) => s.row.itemId !== null && itemIds.has(s.row.itemId) && s.row.status !== "excluido");
    const photo = cards[0]?.photos.find((p) => p.authorized) ?? cards[0]?.photos[0];
    // Varias cartas del mismo renglón con precios distintos no tienen un único precio de venta.
    const cardPrices = [...new Set(cards.map((s) => s.row.priceUsdMinor))];
    const usd = article ? cardPrices.length === 1 ? cardPrices[0] : null : product?.usd ?? null;
    const ars = article ? null : product?.ars ?? null;
    const price: Pair | null = usd !== null ? { usd, ars: ars ?? (rate10k ? usd * rate10k / 10_000 : 0) } : ars !== null ? pair(ars, rate10k) : null;
    const profit = own.length && complete && price ? { ars: price.ars - total.ars, usd: price.usd === null || total.usd === null ? null : price.usd - total.usd } : null;
    const cost = manual.get(productId)?.cost;
    const single = article?.category === "carta";
    const history = costHistory([...Map.groupBy(own, (r) => r.purchase.id).values()].map((list) => {
      const ids = new Set(list.map((r) => r.item.id)), purchase = list[0].purchase, sum = averageLines(piecesOf((r) => ids.has(r.itemId)));
      return { id: purchase.id, title: purchaseTitle(purchase), at: purchase.purchasedAt, units: list.reduce((n, r) => n + r.item.quantity, 0), /* En Samurai se compara lo pagado con todo incluido: una factura en yenes separa el envío y otra compra trae un solo precio. */ goods: sum.lines.goods.missing ? null : sum.samurai?.landed ?? sum.lines.goods.value, total: sum.total, complete: sum.complete };
    }), price);
    return {
      productId, title: cards.length === 1 ? titleOf(cards[0]) : product?.title ?? base?.title ?? article?.title ?? productId, sku: product?.sku ?? base?.sku ?? cards[0]?.row.sku ?? article?.code ?? "",
      image: cards.length ? photo ? photo.publicSrc ?? `/api/admin/singles/fotos?id=${photo.id}&modo=vista` : null : base?.images[0]?.src ?? null,
      href: product ? `/admin/productos/${productId}` : cards.length === 1 ? `/admin/singles/${cards[0].row.id}` : `/admin/compras/${own[0]?.purchase.id ?? ""}`,
      history: single ? { entries: history.entries.map((e) => ({ ...e, change: null })), trend: null, review: null } : history,
      group: !article ? "sellados" : single ? "singles" : "internos",
      units: all.reduce((n, p) => n + p.units, 0), completeUnits: done.reduce((n, p) => n + p.units, 0),
      lines, total, complete: done.length > 0, estimated, samurai, elsewhere: everywhere.has(productId),
      missing: own.length ? [lines.goods.missing && "cotización", (lines.freight.missing || estimated) && (samurai ? "envío a Argentina" : "envío"), lines.customs.missing && "impuestos"].filter((v) => v !== false) : [],
      manual: !cost ? null : cost.currency === "ARS" ? pair(cost.amountMinor, rate10k) : { usd: cost.amountMinor, ars: rate10k ? cost.amountMinor * rate10k / 10_000 : 0 },
      price, profit, margin: profit?.usd != null && price?.usd ? profit.usd / price.usd * 100 : null,
      purchases: own.map(({ item, purchase }) => ({ id: purchase.id, itemId: item.id, title: purchaseTitle(purchase), at: purchase.purchasedAt, units: item.quantity, ...averageLines(piecesOf((r) => r.itemId === item.id)) }))
        .sort((a, b) => b.at - a.at),
    };
  }).sort((a, b) => a.title.localeCompare(b.title, "es"));
  };
  return { rows: build(null), samurai: build("samurai"), resto: build("resto"), rate10k };
}
