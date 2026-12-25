import type { Db } from "@/db/client";
import { profitReport } from "@/features/costos/service";
import { trackedCosts, type TrackedProduct } from "@/features/costos/tracked";
import { localDay } from "@/features/metricas/model";
import { DEFAULT_AMOUNT, sortInvest } from "./inversion-model";
import { topProducts } from "./mas-vendidos";

const DAY = 86_400_000;
/** Con menos días de historia, la velocidad se calcula igual sobre una semana para no inflarla. */
const MIN_DAYS = 7;
export type InvestRow = TrackedProduct & {
  image: string | null; profitMinor: number; costMinor: number;
  /** Precio por menor que cobra hoy la tienda; null = sin precio. */
  retailMinor: number | null;
  /** Unidades vendidas por mayor y por menor desde `since`, y por semana. */
  sold: number; perWeek: number;
  stock: number | null; incoming: number; buy: number;
};

/** Dónde conviene poner la plata: ganancia real por mayor (compras asignadas) × velocidad de venta desde que se asignan compras. Solo lee. */
export async function investRanking(db: Db, now = Date.now()) {
  const { since, products } = await trackedCosts(db);
  if (since === null) return { since, rows: [] as InvestRow[], pending: [] as (TrackedProduct & { image: string | null })[] };
  const history = await profitReport(db, {});
  const top = new Map((await topProducts(db, history, localDay(now), { from: localDay(since) })).map((p) => [p.productId, p]));
  const weeks = Math.max(MIN_DAYS, (now - since) / DAY) / 7;
  const rows: InvestRow[] = [], pending: (TrackedProduct & { image: string | null })[] = [];
  for (const p of products.values()) {
    const t = top.get(p.productId), image = t?.image ?? null, title = t?.title ?? p.title;
    if (p.unitCostMinor === null || p.unitPriceMinor === null || p.unitCostMinor <= 0) { pending.push({ ...p, title, image }); continue; }
    const sold = Math.max(t?.selected ?? 0, p.units);
    rows.push({ ...p, title, image, profitMinor: p.unitPriceMinor - p.unitCostMinor, costMinor: p.unitCostMinor, retailMinor: t?.priceMinor ?? null, sold, perWeek: sold / weeks,
      stock: t?.stock ?? null, incoming: t?.incoming ?? 0, buy: t?.buy ?? 0 });
  }
  pending.sort((a, b) => (b.beforeTaxMinor ?? -Infinity) - (a.beforeTaxMinor ?? -Infinity) || b.units - a.units || a.title.localeCompare(b.title, "es"));
  return { since, rows: sortInvest(rows, "semana", "mayor", DEFAULT_AMOUNT), pending };
}
