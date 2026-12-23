import type { Db } from "@/db/client";
import { profitReport } from "@/features/costos/service";
import { trackedCosts, type TrackedProduct } from "@/features/costos/tracked";
import { localDay } from "@/features/metricas/model";
import { topProducts } from "./mas-vendidos";

const DAY = 86_400_000;
/** Con menos días de historia, la velocidad se calcula igual sobre una semana para no inflarla. */
const MIN_DAYS = 7;
export const ORDERS = { semana: "Ganancia por semana", rinde: "Rinde por cada $100", rapido: "Se vende más rápido" } as const;
export type InvestOrder = keyof typeof ORDERS;
export type InvestRow = TrackedProduct & {
  image: string | null; profitMinor: number; costMinor: number;
  /** Ganancia por cada $100 puestos. */
  yield: number;
  /** Unidades vendidas por mayor y por menor desde `since`, y por semana. */
  sold: number; perWeek: number; weeklyProfitMinor: number;
  stock: number | null; incoming: number; buy: number;
};

/** Dónde conviene poner la plata: ganancia real por mayor (compras asignadas) × velocidad de venta desde que se asignan compras. Solo lee. */
export async function investRanking(db: Db, order: InvestOrder = "semana", now = Date.now()) {
  const { since, products } = await trackedCosts(db);
  if (since === null) return { since, weeks: 0, rows: [] as InvestRow[], pending: [] as (TrackedProduct & { image: string | null })[] };
  const history = await profitReport(db, {});
  const top = new Map((await topProducts(db, history, localDay(now), { from: localDay(since) })).map((p) => [p.productId, p]));
  const weeks = Math.max(MIN_DAYS, (now - since) / DAY) / 7;
  const rows: InvestRow[] = [], pending: (TrackedProduct & { image: string | null })[] = [];
  for (const p of products.values()) {
    const t = top.get(p.productId), image = t?.image ?? null, title = t?.title ?? p.title;
    if (p.unitCostMinor === null || p.unitPriceMinor === null || p.unitCostMinor <= 0) { pending.push({ ...p, title, image }); continue; }
    const profitMinor = p.unitPriceMinor - p.unitCostMinor, sold = Math.max(t?.selected ?? 0, p.units), perWeek = sold / weeks;
    rows.push({ ...p, title, image, profitMinor, costMinor: p.unitCostMinor, yield: profitMinor / p.unitCostMinor * 100, sold, perWeek, weeklyProfitMinor: Math.round(profitMinor * perWeek),
      stock: t?.stock ?? null, incoming: t?.incoming ?? 0, buy: t?.buy ?? 0 });
  }
  const value = (r: InvestRow) => order === "rinde" ? r.yield : order === "rapido" ? r.perWeek : r.weeklyProfitMinor;
  rows.sort((a, b) => value(b) - value(a) || b.weeklyProfitMinor - a.weeklyProfitMinor || a.title.localeCompare(b.title, "es"));
  pending.sort((a, b) => (b.beforeTaxMinor ?? -Infinity) - (a.beforeTaxMinor ?? -Infinity) || b.units - a.units || a.title.localeCompare(b.title, "es"));
  return { since, weeks, rows, pending };
}
