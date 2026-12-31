import { gameLabel } from "@/content/games";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { averageCostSheet, type AverageRow } from "./average-sheet";
import type { CostLines, SamuraiLines } from "./cost-lines";
import { listProductCosts } from "./product-costs";
import { pair, type Pair } from "./pairs";

export type ProfitRow = {
  id: string; title: string; sku: string; single: boolean; image: string | null; stock: number | null; incoming: boolean;
  group?: string; collection?: string; idle?: number | null; offerUntil?: string; price: Pair | null; cost: Pair | null;
  /** De dónde sale el costo. «estimado» (Samurai) = solo falta pagar el envío a Argentina y se calculó con el peso aproximado y la tarifa por kilo. «parcial» (solo cartas) = lo cargado hasta ahora: todavía le falta algún importe. */
  basis: "promedio" | "estimado" | "manual" | "parcial" | null; missing: string[];
  /** Lo cargado en las compras, concepto por concepto; null = sin compras. En una carta, solo su renglón. */
  bought: { lines: CostLines; total: Pair; complete: boolean; samurai: SamuraiLines | null } | null;
  /** Historial y promedio del producto, para el detalle. */
  average: AverageRow | null; href: string;
};

/**
 * Costo y precio de cada producto para «Costos y rentabilidad». El costo es el mismo promedio que muestra «Costos» cuando está completo; si no, el cargado
 * a mano; si tampoco hay, queda pendiente. Cada carta usa el costo de su propio renglón de compra.
 * `rows` tiene una fila por producto. `samurai` y `resto` son las dos planillas: un producto comprado en los dos lados figura en ambas, con el costo de cada uno.
 */
export async function profitProducts(db: Db): Promise<{ rate: number | null; rows: ProfitRow[]; samurai: ProfitRow[]; resto: ProfitRow[] }> {
  const { products, fx, singles } = await adminProducts(db, true);
  const [sheet, manual] = await Promise.all([averageCostSheet(db), listProductCosts(db, products.map((p) => p.id))]);
  const rate = fx.rate10k;
  const inPesos = (usd: number): Pair => ({ usd, ars: rate ? usd * rate / 10_000 : 0 });
  const base = new Map(catalog.products.map(p => [p.id,p]));
  const sets = new Map(catalog.expansions.map(e => [e.id,e.name]));
  const build = (source: AverageRow[]) => {
  const averages = new Map(source.map((r) => [r.productId, r]));
  const own = products.map((p): ProfitRow => {
    const state = singles.states.get(p.id);
    const product = base.get(p.id);
    const group = state ? "Cartas individuales" : product ? gameLabel[product.game ?? "pokemon"] : "Otros";
    const set = state ? state.row.setName || state.row.setCode : product?.expansionIds.map(id => sets.get(id)).filter(Boolean).join(" + ");
    const photo = state?.photos.find((x) => x.authorized) ?? state?.photos[0];
    const average = averages.get(state?.item?.productId ?? p.id);
    const bought = state ? average?.purchases.find((x) => x.itemId === state.item?.id) : average?.purchases.length ? average : undefined;
    const saved = manual.get(p.id)?.cost;
    const byHand = state ? state.item || state.row.manualCostUsdMinor === null ? null : inPesos(state.row.manualCostUsdMinor)
      : !saved ? null : saved.currency === "ARS" ? pair(saved.amountMinor, rate) : inPesos(saved.amountMinor);
    const goods = Boolean(bought && !bought.lines.goods.missing);
    const estimated = !state && Boolean(average?.estimated);
    const basis = bought?.complete ? "promedio" : estimated ? "estimado" : byHand ? "manual" : state && goods ? "parcial" : null;
    return {
      id: p.id, group, collection: group + " · " + (set || "Sin colección"), offerUntil: p.offerUntil, title: p.title, sku: p.sku, single: p.single, stock: p.stock, incoming: state?.arrived === false,
      image: state ? photo ? photo.publicSrc ?? `/api/admin/singles/fotos?id=${photo.id}&modo=vista` : null : product?.images[0]?.src ?? null,
      price: p.usd !== null ? { usd: p.usd, ars: p.ars ?? inPesos(p.usd).ars } : p.ars !== null ? pair(p.ars, rate) : null,
      cost: basis === "manual" ? byHand : basis ? bought!.total : null, basis,
      missing: bought && !bought.complete ? [bought.lines.goods.missing && "cotización", (bought.lines.freight.missing || estimated) && (bought.samurai ? "envío a Argentina" : "envío"), bought.lines.customs.missing && "impuestos"].filter((v) => v !== false) : [],
      bought: bought ? { lines: bought.lines, total: bought.total, complete: bought.complete, samurai: bought.samurai } : null, average: average ?? null,
      href: state ? `/admin/singles/${state.row.id}` : `/admin/productos/${p.id}`,
    };
  });
  // Lo comprado que no está a la venta: artículos internos, cartas sin ficha y productos retirados.
  const shown = new Set(own.map((r) => r.average?.productId));
  const rest = source.filter((r) => !shown.has(r.productId)).map((r): ProfitRow => ({
    id: r.productId, title: r.title, sku: r.sku, single: r.group === "singles", stock: null, incoming: false, image: r.image, price: r.price,
    cost: r.complete || r.estimated ? r.total : r.manual, basis: r.complete ? "promedio" : r.estimated ? "estimado" : r.manual ? "manual" : null, missing: r.missing,
    bought: r.purchases.length ? { lines: r.lines, total: r.total, complete: r.complete, samurai: r.samurai } : null, average: r, href: r.href,
  }));
  return [...own, ...rest];
  };
  const samurai = build(sheet.samurai).filter((r) => r.bought), there = new Set(samurai.map((r) => r.id));
  return { rate, rows: build(sheet.rows), samurai, resto: build(sheet.resto).filter((r) => r.bought || !there.has(r.id)) };
}
