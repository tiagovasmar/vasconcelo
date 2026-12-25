import type { InvestRow } from "./inversion";

/** Cuentas de «En qué invertir». Todo en centavos de pesos; solo simula, no cambia precios ni registra compras. */
export const ORDERS = { semana: "Ganancia por semana", rinde: "Más ganancia con tu plata", rapido: "Se vende más rápido" } as const;
export type InvestOrder = keyof typeof ORDERS;
export const BASES = { mayor: "Por mayor (lo que cobraste)", menor: "Por menor (precio de la tienda)" } as const;
export type PriceBasis = keyof typeof BASES;
export const DEFAULT_AMOUNT = 100_000_000;
/** Margen sobre la venta que busca el dueño (regla del 17/12/2026: costo ÷ 0,43). */
const TARGET_MARGIN = 57;

export const basisPrice = (r: InvestRow, basis: PriceBasis) => basis === "mayor" ? r.unitPriceMinor : r.retailMinor;

/** `onCost` = ganancia sobre lo que pagaste; `margin` = ganancia sobre el precio de venta (el «Margen» de Precios y rentabilidad). */
export function priceResult(costMinor: number, priceMinor: number) {
  const profitMinor = priceMinor - costMinor;
  return { profitMinor, onCost: profitMinor / costMinor * 100, margin: priceMinor > 0 ? profitMinor / priceMinor * 100 : 0 };
}

/** Lo que se compra con el monto son unidades enteras: el resto queda sin usar y no genera ganancia. */
export function investPlan(amountMinor: number, r: Pick<InvestRow, "costMinor" | "perWeek" | "stock" | "incoming">, priceMinor: number) {
  const units = Math.floor(amountMinor / r.costMinor), spentMinor = units * r.costMinor;
  const ahead = Math.max(0, r.stock ?? 0) + r.incoming;
  return { units, spentMinor, leftMinor: amountMinor - spentMinor, profitMinor: units * (priceMinor - r.costMinor), backMinor: units * priceMinor,
    /** Semanas hasta vender lo que ya hay, lo que viene y lo nuevo, al ritmo actual. */
    weeks: units > 0 && r.perWeek > 0 ? (ahead + units) / r.perWeek : null };
}

export type PriceStep = { label: string; priceMinor: number; current: boolean };
/** Precios para comparar, de menor a mayor. Los que se calculan se redondean a $100. */
export function priceSteps(r: InvestRow): PriceStep[] {
  const round = (minor: number) => Math.round(minor / 10_000) * 10_000;
  const steps: PriceStep[] = [{ label: "Sin ganar ni perder", priceMinor: r.costMinor, current: false }];
  if (r.unitPriceMinor) {
    for (const pct of [-10, -5, 5, 10]) steps.push({ label: `Por mayor ${pct > 0 ? "+" : "−"}${Math.abs(pct)} %`, priceMinor: round(r.unitPriceMinor * (100 + pct) / 100), current: false });
    steps.push({ label: "Por mayor, lo que cobraste", priceMinor: r.unitPriceMinor, current: true });
  }
  if (r.retailMinor) steps.push({ label: "Por menor, precio de la tienda", priceMinor: r.retailMinor, current: true });
  steps.push({ label: `Para un margen del ${TARGET_MARGIN} %`, priceMinor: Math.ceil(r.costMinor / (1 - TARGET_MARGIN / 100) / 10_000) * 10_000, current: false });
  return steps.sort((a, b) => a.priceMinor - b.priceMinor);
}

/** Un producto sin precio en la opción elegida va al final: no se le inventa una ganancia. */
export function sortInvest(rows: InvestRow[], order: InvestOrder, basis: PriceBasis, amountMinor: number): InvestRow[] {
  const value = (r: InvestRow) => {
    const price = basisPrice(r, basis);
    if (price === null) return -Infinity;
    return order === "rapido" ? r.perWeek : order === "rinde" ? investPlan(amountMinor, r, price).profitMinor : (price - r.costMinor) * r.perWeek;
  };
  const keyed = rows.map((r) => ({ r, v: value(r) }));
  return keyed.sort((a, b) => (a.v === b.v ? 0 : b.v > a.v ? 1 : -1) || b.r.perWeek - a.r.perWeek || a.r.title.localeCompare(b.r.title, "es")).map((k) => k.r);
}
