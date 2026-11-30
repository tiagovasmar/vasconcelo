import { describe, expect, it } from "vitest";
import { CampaignConfig, type Campaign } from "@/features/promos/campaign-model";
import { priceCampaigns } from "@/features/promos/campaign-pricing";
import { COMBO_OFF, priceCart, type PricingInput } from "@/features/promos/combo";

const rule = (patch: Record<string, unknown> = {}): Campaign => ({ ...CampaignConfig.parse({ name: "Prueba diez", enabled: true, discountType: "percentage", value: 10, ...patch }), id: String(patch.id ?? "a"), version: 1, used: Number(patch.used ?? 0) });
const input: PricingInput[] = [{ productId: "box", kind: "box", quantity: 1, unitPriceMinor: 100000 }, { productId: "pack", kind: "booster", quantity: 2, unitPriceMinor: 10000 }];
const opts = { channel: "minorista" as const, rate10k: 15_000_000, now: 100 };
const calc = (rules: Campaign[], couponCode?: string) => priceCampaigns(input, priceCart(input, COMBO_OFF), rules, { ...opts, couponCode });

describe("promociones y cupones: importes exactos y restricciones", () => {
  it("normaliza el código y restringe el descuento a los productos seleccionados", () => {
    const result = calc([rule({ code: " hola10 ", productIds: ["pack"] })], " hola10 ");
    expect(result.couponError).toBeNull();
    expect(result.pricing).toMatchObject({ subtotalMinor: 120000, promotionDiscountMinor: 2000, totalMinor: 118000 });
    expect(result.pricing.lines[0].promotionDiscountMinor).toBe(0);
  });
  it("comprueba fechas, usos, mínimo, combinación y canal", () => {
    for (const patch of [{ enabled: false }, { startsAt: 101 }, { endsAt: 100 }, { maxUses: 1, used: 1 }, { minimumMinor: 10000, currency: "USD" }, { minimumUnits: 4 }, { productIds: ["box", "absent"], requireAllProducts: true }, { channel: "mayorista" }]) {
      const result = calc([rule({ ...patch, code: "TEST" })], "TEST");
      expect(result.couponError, JSON.stringify(patch)).toBeTruthy();
      expect(result.pricing.promotionDiscountMinor).toBe(0);
    }
    expect(calc([], "INEXISTENTE").couponError).toBeTruthy();
  });
  it("convierte descuento fijo USD, lo limita y no deja líneas negativas", () => {
    const r = calc([rule({ discountType: "fixed", currency: "USD", value: 100, productIds: ["pack"] })]).pricing;
    expect(r.promotionDiscountMinor).toBe(20000);
    expect(r.lines[1].finalTotalMinor).toBe(0);
    expect(r.totalMinor).toBe(100000);
  });
  it("elige el mejor beneficio no combinable sin gastar un cupón peor", () => {
    const r = calc([rule({ id: "auto", value: 20 }), rule({ id: "coupon", value: 10, code: "TEST" })], "TEST").pricing;
    expect(r.totalMinor).toBe(96000);
    expect(r.promotions.map((p) => p.id)).toEqual(["auto"]);
    expect(r.couponNotice).toContain("no se acumula");
  });
  it("acumula solo los descuentos autorizados, sobre el saldo restante", () => {
    const base = priceCart(input, { enabled: true, boxIds: ["box"], boosterIds: ["pack"] });
    const r = priceCampaigns(input, base, [rule({ id: "a", stackable: true }), rule({ id: "b", value: 50, stackable: true })], opts).pricing;
    expect(r.comboDiscountMinor).toBe(2000);
    expect(r.totalMinor).toBe(53100);
    expect(r.lines.reduce((sum, l) => sum + l.finalTotalMinor, 0)).toBe(r.totalMinor);
    expect(r.lines.reduce((sum, l) => sum + (l.promotionDiscountMinor ?? 0), 0)).toBe(r.promotionDiscountMinor);
  });
  it("ARS y porcentajes sin mínimo funcionan aunque no haya cotización USD", () => {
    for (const campaign of [rule(), rule({ discountType: "fixed", currency: "ARS", value: 10000 })]) {
      const r = priceCampaigns(input, priceCart(input, COMBO_OFF), [campaign], { ...opts, rate10k: null });
      expect(r.pricing.promotionDiscountMinor).toBeGreaterThan(0);
    }
    expect(priceCampaigns(input, priceCart(input, COMBO_OFF), [rule({ discountType: "fixed", code: "TEST", value: 100 })], { ...opts, couponCode: "TEST", rate10k: null }).couponError).toBeTruthy();
  });
  it("reparte sin perder centavos ni tocar productos excluidos, incluso al descontar 100%", () => {
    const mixed = [{ ...input[0], unitPriceMinor: 103 }, { ...input[1], unitPriceMinor: 201 }];
    for (const value of [1, 10, 50, 99, 100]) {
      const p = priceCampaigns(mixed, priceCart(mixed, COMBO_OFF), [rule({ value })], opts).pricing;
      expect(p.lines.reduce((n, l) => n + l.finalTotalMinor, 0)).toBe(p.totalMinor);
      expect(p.lines.every((l) => l.finalTotalMinor >= 0 && Number.isInteger(l.finalTotalMinor))).toBe(true);
    }
  });
});
