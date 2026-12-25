/**
 * Costo aproximado de un producto antes de comprarlo (25/12/2026): a partir del precio de compra, estima comisión, envío e impuestos con lo que ya se pagó
 * por otros productos. Sin dependencias de base: lo usa la pantalla mientras se escribe. Es un estimado, nunca un costo cargado.
 * - comisión, otros gastos e impuestos: porcentaje del precio de compra;
 * - envío: dólares por «carta» de tamaño (la misma medida con la que se reparte cada despacho).
 */
export type EstimateSample = { productId: string; kind: string; language: string; size: number; units: number; goods: number; commission: number | null; other: number | null; freight: number | null; customs: number | null };
export type EstimateTarget = { productId: string; kind: string; language: string; size: number };
export type EstimatePart = "commission" | "other" | "freight" | "customs";
export type EstimateBasis = "mismo" | "parecidos" | "idioma" | "todos";
export type EstimatedPart = { amount: number; basis: EstimateBasis; products: number; units: number; /** Porcentaje del precio de compra (no para el envío). */ pct: number | null } | null;
export type Estimate = { goods: number; parts: Record<EstimatePart, EstimatedPart>; total: number; missing: EstimatePart[] };

export const PARTS: EstimatePart[] = ["commission", "freight", "customs", "other"];
const scopes: Array<[EstimateBasis, (s: EstimateSample, t: EstimateTarget) => boolean]> = [
  ["mismo", (s, t) => s.productId === t.productId],
  ["parecidos", (s, t) => s.kind === t.kind && s.language === t.language],
  ["idioma", (s, t) => s.language === t.language],
  ["todos", () => true],
];

/** Importes en centavos de USD por unidad. Cada concepto usa el grupo más parecido que tenga datos. */
export function estimateCost(target: EstimateTarget, goods: number, samples: EstimateSample[]): Estimate {
  const part = (name: EstimatePart): EstimatedPart => {
    for (const [basis, match] of scopes) {
      const own = samples.filter((s) => s[name] !== null && s.units > 0 && match(s, target) && (name === "freight" ? s.size > 0 : s.goods > 0));
      if (!own.length) continue;
      const paid = own.reduce((n, s) => n + s[name]! * s.units, 0);
      const measure = own.reduce((n, s) => n + (name === "freight" ? s.size : s.goods) * s.units, 0);
      const ratio = paid / measure;
      return { amount: ratio * (name === "freight" ? target.size : goods), basis, products: own.length, units: own.reduce((n, s) => n + s.units, 0), pct: name === "freight" ? null : ratio * 100 };
    }
    return null;
  };
  const parts = Object.fromEntries(PARTS.map((p) => [p, part(p)])) as Record<EstimatePart, EstimatedPart>;
  return { goods, parts, total: goods + PARTS.reduce((n, p) => n + (parts[p]?.amount ?? 0), 0), missing: PARTS.filter((p) => !parts[p]) };
}
