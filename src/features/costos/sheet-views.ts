import { confirmedCost, limits } from "./insights";
import type { AverageRow } from "./average-sheet";
import { addPairs, timesPair, type Pair } from "./pairs";
import type { ProfitRow } from "./profit";
import { suggestedPrice } from "@/features/singles/modelo";

/** Filtros y cuentas de las planillas. Los usan la pantalla y la descarga en Excel, para que el archivo tenga lo mismo que se ve. */
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const matches = (query: string) => { const terms = normalize(query).split(/\s+/).filter(Boolean); return (text: string) => { const t = normalize(text); return terms.every((x) => t.includes(x)); }; };
type Params = Record<string, string | string[] | undefined>;
const text = (value: string | string[] | undefined) => typeof value === "string" ? value.trim().slice(0, 80) : "";

export const COST_VIEWS = { todos: "Todos", completos: "Costo completo", falta: "Falta un importe", subio: "Subió el costo", revisar: "Precio para revisar" } as const;
export type CostView = keyof typeof COST_VIEWS;
export function costParams(params: Params): { q: string; view: CostView } {
  const view = text(params.ver);
  return { q: text(params.q), view: Object.hasOwn(COST_VIEWS, view) ? view as CostView : "todos" };
}
export function filterCosts(rows: AverageRow[], { q, view }: { q: string; view: CostView }) {
  const found = matches(q);
  return rows.filter((r) => found(`${r.title} ${r.sku} ${r.productId}`) && (view === "todos" || (view === "completos" ? r.complete : view === "falta" ? r.missing.length > 0 : view === "subio" ? r.history.trend === "up" : r.history.review !== null)));
}

/** Importe en USD escrito por el dueño («3», «3,50»); vacío o inválido = sin estimado. */
export function usdParam(value: string | string[] | undefined) {
  const t = text(value).replace(",", ".");
  return /^\d{1,5}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}
export const incomingGuesses = (params: Params) => [
  { shippingUsdMinor: usdParam(params.envio), customsUsdMinor: usdParam(params.impuestos) },
  { shippingUsdMinor: usdParam(params.envioSingles), customsUsdMinor: usdParam(params.impuestosSingles) },
] as const;

export const PROFIT_VIEWS = { mios: "Con stock o comprados", stock: "Con stock", riesgo: "Márgenes peligrosos", todos: "Todos", costo: "Con costo", bajo: "Bajo el objetivo", perdida: "Con pérdida", pendiente: "Sin costo", falta: "Falta un importe", subio: "Subió el costo", revisar: "Precio para revisar" } as const;
export type ProfitMode = keyof typeof PROFIT_VIEWS;
export const profitMode = (value: string | string[] | undefined): ProfitMode => Object.hasOwn(PROFIT_VIEWS, text(value)) ? text(value) as ProfitMode : "mios";
const number = (value: string) => value.trim() ? Number(value.replace(",", ".")) : NaN;
/** Margen objetivo y descuento a probar, tal como se escriben. */
export function profitGoal(target: string, discount: string, threshold = "20") {
  const goal = number(target), off = number(discount);
  const risk = number(threshold);
  return { goal, off, risk, valid: risk > 0 && risk < 100 && goal > 0 && goal < 100 && off >= 0 && off < 100 };
}
export function profitView(rows: ProfitRow[], { q, mode, goal, off, valid, risk }: { q: string; mode: ProfitMode } & ReturnType<typeof profitGoal>) {
  const found = matches(q);
  return rows.map((r) => {
    const price = r.price && valid ? timesPair(r.price, (100 - off) / 100) : null;
    const profit: Pair | null = price && r.cost ? addPairs(price, timesPair(r.cost, -1)) : null;
    const confirmed = confirmedCost(r);
    return { ...r, confirmed, limits: valid ? limits(r.cost?.usd ?? null, r.price?.usd ?? null, goal) : null, hasPrice: r.price?.usd != null, price, profit, margin: profit?.usd != null && price?.usd ? profit.usd / price.usd * 100 : null,
      suggested: valid && r.cost?.usd ? suggestedPrice(Math.round(r.cost.usd), goal / 100) : null };
  }).filter((r) => found(`${r.title} ${r.sku}`) && (mode === "todos" || (mode === "mios" ? (r.stock ?? 0) > 0 || r.bought !== null : mode === "falta" ? r.missing.length > 0 : mode === "subio" ? r.average?.history.trend === "up" : mode === "revisar" ? Boolean(r.average?.history.review) : mode === "stock" ? (r.stock ?? 0) > 0 : mode === "bajo" ? r.margin !== null && r.margin < goal
    : mode === "riesgo" ? r.margin !== null && r.margin < risk : mode === "perdida" ? r.margin !== null && r.margin < 0 : mode === "pendiente" ? r.cost === null : r.cost !== null)))
    .sort((a, b) => ((mode === "riesgo" || mode === "perdida" || mode === "bajo") ? Number(b.confirmed) - Number(a.confirmed) : 0) || (a.margin ?? Infinity) - (b.margin ?? Infinity));
}
const list = new Intl.ListFormat("es");
export const costNote = (r: ProfitRow) => r.basis === "promedio" ? r.single ? "según su compra" : r.average && r.average.completeUnits < r.average.units ? `promedio de ${r.average.completeUnits} de ${r.average.units} unidades` : "promedio de compras" : r.basis === "estimado" ? "estimado: falta pagar el envío a Argentina" : r.basis === "manual" ? "cargado a mano" : `hasta ahora, falta ${list.format(r.missing)}`;
