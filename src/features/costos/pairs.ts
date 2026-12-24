import { RATE_SCALE } from "@/features/fx/convert";

/** Un importe por unidad en centavos (con decimales; se redondea al mostrar). El dólar sale de la cotización con la que se pagó, no de la de hoy. */
export type Pair = { ars: number; usd: number | null };
export const pair = (ars: number, rate10k: number | null | undefined): Pair => ({ ars, usd: rate10k ? ars * RATE_SCALE / rate10k : null });
export const addPairs = (...list: Pair[]): Pair => list.reduce((a, b) => ({ ars: a.ars + b.ars, usd: a.usd === null || b.usd === null ? null : a.usd + b.usd }), { ars: 0, usd: 0 });
export const timesPair = (p: Pair, n: number): Pair => ({ ars: p.ars * n, usd: p.usd === null ? null : p.usd * n });
