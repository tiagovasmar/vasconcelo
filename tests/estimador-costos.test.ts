import { describe, expect, it } from "vitest";
import { estimateCost, type EstimateSample } from "@/features/costos/estimador";

const sample = (over: Partial<EstimateSample>): EstimateSample => ({ productId: "a", kind: "box", language: "zh", size: 100, units: 10, goods: 1_000, commission: 50, other: 0, freight: 300, customs: 200, ...over });
const slim = { productId: "slim", kind: "box", language: "zh", size: 50 };

describe("calculadora de costo aproximado", () => {
  it("impuestos y comisión van en proporción al precio y el envío en proporción al tamaño", () => {
    const e = estimateCost(slim, 2_000, [sample({})]);
    expect(e.parts.commission!.amount).toBeCloseTo(100);
    expect(e.parts.customs!.amount).toBeCloseTo(400);
    expect(e.parts.freight!.amount).toBeCloseTo(150);
    expect(e.total).toBeCloseTo(2_650);
    expect(e.parts.freight!.basis).toBe("parecidos");
  });
  it("prefiere el mismo producto y, por concepto, el grupo más parecido que tenga datos", () => {
    const e = estimateCost(slim, 1_000, [sample({ productId: "slim", size: 50, freight: 80, customs: null }), sample({ kind: "kit", customs: 900 }), sample({ productId: "b", language: "ja", customs: 100 })]);
    expect(e.parts.freight).toMatchObject({ basis: "mismo", amount: 80 });
    expect(e.parts.customs).toMatchObject({ basis: "idioma" });
  });
  it("pondera por unidades y nunca reemplaza un concepto sin datos por cero", () => {
    const e = estimateCost(slim, 1_000, [sample({ units: 1, customs: 100 }), sample({ productId: "b", units: 3, customs: 300 })].map((s) => ({ ...s, freight: null })));
    expect(e.parts.customs!.amount).toBeCloseTo(250);
    expect(e.parts.freight).toBeNull();
    expect(e.missing).toEqual(["freight"]);
  });
});
