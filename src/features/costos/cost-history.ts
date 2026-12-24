import { SUGGESTED_MARGIN, suggestedPrice } from "@/features/singles/modelo";
import type { Pair } from "./pairs";

export type HistoryPurchase = { id: string; title: string; at: number; units: number; goods: Pair | null; total: Pair; complete: boolean };
/** Cambio en dólares contra la compra anterior. «total» solo si las dos tienen todos los importes; si no, se compara el precio de compra. */
export type CostChange = { basis: "total" | "goods"; pct: number };
export type HistoryEntry = HistoryPurchase & { change: CostChange | null };
export type CostHistory = {
  /** De la más nueva a la más vieja. */
  entries: HistoryEntry[];
  trend: "up" | "down" | "same" | null;
  /** La última compra salió más cara y el precio de hoy no llega al margen objetivo con ese costo. Sin todos los importes, `margin` es el máximo posible y no hay sugerido. */
  review: { margin: number; suggestedUsdMinor: number | null; complete: boolean } | null;
};

/** Menos de 1 % es redondeo o cotización, no un cambio de costo. */
export const direction = (change: CostChange | null) => !change ? null : change.pct >= 1 ? "up" as const : change.pct <= -1 ? "down" as const : "same" as const;

export function costHistory(purchases: HistoryPurchase[], price: Pair | null): CostHistory {
  const sorted = [...purchases].sort((a, b) => b.at - a.at);
  const entries = sorted.map((p, i): HistoryEntry => {
    const before = sorted[i + 1];
    if (!before) return { ...p, change: null };
    const basis = p.complete && before.complete ? "total" as const : "goods" as const;
    const now = p[basis]?.usd, old = before[basis]?.usd;
    return { ...p, change: now != null && old ? { basis, pct: (now - old) / old * 100 } : null };
  });
  const last = entries[0], trend = direction(last?.change ?? null);
  const margin = last?.goods && last.total.usd !== null && price?.usd ? (price.usd - last.total.usd) / price.usd * 100 : null;
  return { entries, trend, review: trend === "up" && margin !== null && margin < SUGGESTED_MARGIN * 100
    ? { margin, complete: last.complete, suggestedUsdMinor: last.complete ? suggestedPrice(Math.round(last.total.usd!)) : null } : null };
}
