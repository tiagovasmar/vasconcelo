import { describe, expect, it } from "vitest";
import { wholesaleRequestQuote } from "@/features/pedidos/wholesale-line-prices";

const order = { subtotalMinor: 45_000_000, discountMinor: 0, comboDiscountMinor: 0, promotionDiscountMinor: 0 };
const usd = { quantity: 3, unitPriceUsdMinor: 10_000, unitPriceMinor: 15_000_000, lineSubtotalMinor: 45_000_000 };
const ars = { quantity: 2, unitPriceUsdMinor: null, unitPriceMinor: 1_000_000, lineSubtotalMinor: 2_000_000 };

describe("Importe propuesto de un pedido mayorista sin aprobar", () => {
  it("cotizado en dólares: propone el total en USD", () => {
    expect(wholesaleRequestQuote(order, [usd])).toEqual({ productsUsd: 30_000, productsArs: 0, quotedArs: 45_000_000, usdQuoted: true, approvalUsdMinor: 30_000 });
  });
  it("aplica al total en USD el descuento que ya tenía el pedido", () => {
    expect(wholesaleRequestQuote({ ...order, promotionDiscountMinor: 4_500_000 }, [usd])).toMatchObject({ quotedArs: 40_500_000, approvalUsdMinor: 27_000 });
  });
  it("no mezcla monedas: con una línea en pesos se aprueba en pesos", () => {
    expect(wholesaleRequestQuote({ ...order, subtotalMinor: 47_000_000 }, [usd, ars])).toMatchObject({ productsUsd: 30_000, productsArs: 2_000_000, usdQuoted: false });
  });
  it("sin precios no propone ningún importe", () => {
    expect(wholesaleRequestQuote({ ...order, subtotalMinor: 0 }, [{ ...ars, unitPriceMinor: 0, lineSubtotalMinor: 0 }])).toMatchObject({ quotedArs: 0, usdQuoted: false, approvalUsdMinor: null });
  });
});
