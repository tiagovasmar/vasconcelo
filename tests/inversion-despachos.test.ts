import { describe, expect, it } from "vitest";
import { activeAdminLink } from "@/features/admin/navigation";
import type { InvestRow } from "@/features/ventas/inversion";
import { investPlan, priceResult, priceSteps, sortInvest } from "@/features/ventas/inversion-model";

const row = (o: Partial<InvestRow>): InvestRow => ({ productId: "a", title: "A", units: 1, complete: 1, unitCostMinor: 8_837_300, merchMinor: 0, freightMinor: 0, customsMinor: 0, unitPriceMinor: 16_686_900, missing: [], beforeTaxMinor: null,
  image: null, profitMinor: 7_849_600, costMinor: 8_837_300, retailMinor: 20_000_000, sold: 9, perWeek: 9, stock: 9, incoming: 0, buy: 27, ...o });

describe("En qué invertir", () => {
  it("un millón compra unidades enteras y el resto no genera ganancia", () => {
    const plan = investPlan(100_000_000, row({}), 16_686_900);
    expect(plan).toMatchObject({ units: 11, spentMinor: 97_210_300, leftMinor: 2_789_700, profitMinor: 86_345_600, backMinor: 183_555_900 });
    expect(plan.weeks).toBeCloseTo(20 / 9); // primero se venden las 9 que ya hay
    expect(plan.backMinor - plan.spentMinor).toBe(plan.profitMinor);
  });
  it("si no alcanza para una unidad no promete ganancia", () => {
    expect(investPlan(5_000_000, row({}), 16_686_900)).toMatchObject({ units: 0, profitMinor: 0, weeks: null });
    expect(investPlan(0, row({}), 16_686_900).units).toBe(0);
  });
  it("distingue ganancia sobre el costo y margen sobre la venta", () => {
    expect(priceResult(10_000, 20_000)).toEqual({ profitMinor: 10_000, onCost: 100, margin: 50 });
    expect(priceResult(10_000, 8_000).profitMinor).toBe(-2_000);
  });
  it("los precios a comparar van de menor a mayor y el sugerido llega al 57 %", () => {
    const steps = priceSteps(row({}));
    expect(steps.map((s) => s.priceMinor)).toEqual(steps.map((s) => s.priceMinor).sort((a, b) => a - b));
    expect(steps.filter((s) => s.current).map((s) => s.priceMinor)).toEqual([16_686_900, 20_000_000]);
    expect(priceResult(8_837_300, steps.find((s) => s.label.includes("57"))!.priceMinor).margin).toBeGreaterThanOrEqual(57);
    expect(priceSteps(row({ retailMinor: null })).some((s) => s.label.includes("menor"))).toBe(false);
  });
  it("ordena según el monto y deja al final lo que no tiene precio", () => {
    const slow = row({ productId: "b", title: "B", costMinor: 1_000_000, unitPriceMinor: 3_000_000, perWeek: 0.5, retailMinor: null });
    expect(sortInvest([row({}), slow], "rinde", "mayor", 100_000_000).map((r) => r.productId)).toEqual(["b", "a"]);
    expect(sortInvest([slow, row({})], "semana", "mayor", 100_000_000).map((r) => r.productId)).toEqual(["a", "b"]);
    expect(sortInvest([slow, row({})], "rinde", "menor", 100_000_000).map((r) => r.productId)).toEqual(["a", "b"]);
  });
});

it("los enlaces viejos a Miami marcan «Despachos» en el menú", () => {
  for (const q of ["vista=despachos", "vista=miami&compra=1", "vista=despachos&tramo=miami"]) expect(activeAdminLink("/admin/compras", new URLSearchParams(q))?.link[1]).toBe("Despachos");
  expect(activeAdminLink("/admin/compras", new URLSearchParams("vista=stock"))?.link[1]).toBe("Stock propio");
  expect(activeAdminLink("/admin/compras", new URLSearchParams())?.link[1]).toBe("Compras");
});
