import { addPairs, timesPair, type Pair } from "./pairs";
import type { UnitBreakdown } from "./unit-costs";

export const COST_PARTS = ["goods", "commission", "other", "freight", "customs"] as const;
export type CostPart = (typeof COST_PARTS)[number];
export const PART_LABEL: Record<CostPart, string> = { goods: "Precio de compra", commission: "Comisión de compra", other: "Otros gastos", freight: "Envío", customs: "Impuestos" };
/** Un concepto por unidad. `value` null = no hay nada cargado; `missing` = a alguna unidad le falta; `estimated` = incluye un estimado. */
export type CostLine = { value: Pair | null; missing: boolean; estimated: boolean };
export type CostLines = Record<CostPart, CostLine>;
export type CostPiece = { units: number; cost: UnitBreakdown };
/** Estimados por unidad para lo que todavía no tiene importe. */
export type Guess = { freight: Pair | null; customs: Pair | null };

/** Lo cargado de una unidad, con el tramo a Miami dentro del envío. La referencia de envío cubre el viaje entero: no se suma a lo ya pagado a Miami. */
function partsOf({ cost: c }: CostPiece, guess: Guess): CostLines {
  const known = (value: Pair | null): CostLine => ({ value, missing: value === null, estimated: false });
  let freight: CostLine;
  if (c.freight) freight = { value: addPairs(c.freight, c.miami), missing: c.miamiPending, estimated: false };
  else if (guess.freight) freight = { value: guess.freight.ars >= c.miami.ars ? guess.freight : c.miami, missing: false, estimated: true };
  else freight = { value: c.miami.ars ? c.miami : null, missing: true, estimated: false };
  return { goods: known(c.goods), commission: known(c.commission), other: known(c.other), freight,
    customs: c.customs ? known(c.customs) : { value: guess.customs, missing: !guess.customs, estimated: Boolean(guess.customs) } };
}

/**
 * Promedio por unidad de cada concepto, ponderado por cantidad, sobre las unidades que lo tienen. `total` es siempre la suma de los conceptos;
 * con `complete` en false es lo que hay hasta ahora, no el costo final.
 */
export function averageLines(pieces: CostPiece[], guess: Guess = { freight: null, customs: null }): { lines: CostLines; total: Pair; complete: boolean } {
  const parts = pieces.map((p) => ({ units: p.units, lines: partsOf(p, guess) }));
  const lines = Object.fromEntries(COST_PARTS.map((part): [CostPart, CostLine] => {
    const loaded = parts.filter((p) => p.lines[part].value !== null);
    const units = loaded.reduce((n, p) => n + p.units, 0);
    return [part, { value: units ? timesPair(addPairs(...loaded.map((p) => timesPair(p.lines[part].value!, p.units))), 1 / units) : null,
      missing: parts.some((p) => p.lines[part].missing), estimated: parts.some((p) => p.lines[part].estimated) }];
  })) as CostLines;
  return { lines, total: addPairs(...COST_PARTS.flatMap((part) => lines[part].value ?? [])), complete: COST_PARTS.every((part) => !lines[part].missing) };
}
export const isComplete = (piece: CostPiece) => averageLines([piece]).complete;
