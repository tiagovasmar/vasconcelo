import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { averageCostSheet, type AverageRow } from "./average-sheet";
import type { CostLines } from "./cost-lines";
import { listProductCosts } from "./product-costs";
import { pair, type Pair } from "./pairs";

export type ProfitRow = {
  id: string; title: string; sku: string; single: boolean; image: string | null; stock: number | null; incoming: boolean;
  price: Pair | null; cost: Pair | null;
  /** De dónde sale el costo. «parcial» (solo cartas) = lo cargado hasta ahora: todavía le falta algún importe. */
  basis: "promedio" | "manual" | "parcial" | null; missing: string[];
  /** Lo cargado en las compras, concepto por concepto; null = sin compras. En una carta, solo su renglón. */
  bought: { lines: CostLines; total: Pair; complete: boolean } | null;
  /** Historial y promedio del producto, para el detalle. */
  average: AverageRow | null; href: string;
};

/**
 * Costo y precio de cada producto para «Costos y rentabilidad». El costo es el mismo promedio que muestra «Costos» cuando está completo; si no, el cargado
 * a mano; si tampoco hay, queda pendiente. Cada carta usa el costo de su propio renglón de compra.
 */
export async function profitProducts(db: Db): Promise<{ rate: number | null; rows: ProfitRow[] }> {
  const { products, fx, singles } = await adminProducts(db);
  const [sheet, manual] = await Promise.all([averageCostSheet(db), listProductCosts(db, products.map((p) => p.id))]);
  const rate = fx.rate10k;
  const inPesos = (usd: number): Pair => ({ usd, ars: rate ? usd * rate / 10_000 : 0 });
  const averages = new Map(sheet.rows.map((r) => [r.productId, r]));
  const own = products.map((p): ProfitRow => {
    const state = singles.states.get(p.id);
    const photo = state?.photos.find((x) => x.authorized) ?? state?.photos[0];
    const average = averages.get(state?.item?.productId ?? p.id);
    const bought = state ? average?.purchases.find((x) => x.itemId === state.item?.id) : average?.purchases.length ? average : undefined;
    const saved = manual.get(p.id)?.cost;
    const byHand = state ? state.item || state.row.manualCostUsdMinor === null ? null : inPesos(state.row.manualCostUsdMinor)
      : !saved ? null : saved.currency === "ARS" ? pair(saved.amountMinor, rate) : inPesos(saved.amountMinor);
    const goods = Boolean(bought && !bought.lines.goods.missing);
    const basis = bought?.complete ? "promedio" : byHand ? "manual" : state && goods ? "parcial" : null;
    return {
      id: p.id, title: p.title, sku: p.sku, single: p.single, stock: p.stock, incoming: state?.arrived === false,
      image: state ? photo ? photo.publicSrc ?? `/api/admin/singles/fotos?id=${photo.id}&modo=vista` : null : catalog.products.find((x) => x.id === p.id)?.images[0]?.src ?? null,
      price: p.usd !== null ? { usd: p.usd, ars: p.ars ?? inPesos(p.usd).ars } : p.ars !== null ? pair(p.ars, rate) : null,
      cost: basis === "manual" ? byHand : basis ? bought!.total : null, basis,
      missing: bought && !bought.complete ? [bought.lines.goods.missing && "cotización", bought.lines.freight.missing && "envío", bought.lines.customs.missing && "impuestos"].filter((v) => v !== false) : [],
      bought: bought ? { lines: bought.lines, total: bought.total, complete: bought.complete } : null, average: average ?? null,
      href: state ? `/admin/singles/${state.row.id}` : `/admin/productos/${p.id}`,
    };
  });
  // Lo comprado que no está a la venta: artículos internos, cartas sin ficha y productos retirados.
  const shown = new Set(own.map((r) => r.average?.productId));
  const rest = sheet.rows.filter((r) => !shown.has(r.productId)).map((r): ProfitRow => ({
    id: r.productId, title: r.title, sku: r.sku, single: r.group === "singles", stock: null, incoming: false, image: r.image, price: r.price,
    cost: r.complete ? r.total : r.manual, basis: r.complete ? "promedio" : r.manual ? "manual" : null, missing: r.missing,
    bought: r.purchases.length ? { lines: r.lines, total: r.total, complete: r.complete } : null, average: r, href: r.href,
  }));
  return { rate, rows: [...own, ...rest] };
}
