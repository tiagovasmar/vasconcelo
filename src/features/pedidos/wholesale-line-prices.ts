import { formatUSD } from "@/features/fx/convert";

const formatARSWithCents = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

type SavedLinePrice = {
  quantity: number; unitPriceUsdMinor: number | null; unitPriceMinor: number; lineSubtotalMinor: number;
};

export function wholesaleLinePrice(line: SavedLinePrice) {
  if (line.unitPriceUsdMinor !== null && line.unitPriceUsdMinor > 0) {
    return { unit: line.unitPriceUsdMinor, subtotal: line.unitPriceUsdMinor * line.quantity, currency: "USD" as const };
  }
  if (line.unitPriceMinor > 0 && line.lineSubtotalMinor > 0) {
    return { unit: line.unitPriceMinor, subtotal: line.lineSubtotalMinor, currency: "ARS" as const };
  }
  return null;
}

export function formatWholesaleLinePrice(amount: number, currency: "USD" | "ARS") {
  return currency === "USD" ? formatUSD(amount) : `$${formatARSWithCents.format(amount / 100)} ARS`;
}

/** Lo que pidió el cliente en un pedido sin aprobar, sin mezclar monedas. Es una propuesta: el importe acordado lo confirma el dueño. */
export function wholesaleRequestQuote(
  order: { subtotalMinor: number; discountMinor: number; comboDiscountMinor: number; promotionDiscountMinor: number },
  lines: readonly SavedLinePrice[],
) {
  let productsUsd = 0, productsArs = 0;
  for (const line of lines) {
    const price = wholesaleLinePrice(line);
    if (price?.currency === "USD") productsUsd += price.subtotal;
    else if (price) productsArs += price.subtotal;
  }
  const quotedArs = order.subtotalMinor - order.discountMinor - order.comboDiscountMinor - order.promotionDiscountMinor;
  return {
    productsUsd, productsArs, quotedArs,
    /** Cotizado entero en dólares: se aprueba en USD y los pesos quedan como referencia. */
    usdQuoted: productsUsd > 0 && productsArs === 0,
    /** Total en USD que se propone al aprobar, con los descuentos del pedido ya aplicados. */
    approvalUsdMinor: order.subtotalMinor > 0 && productsUsd > 0 ? Math.round(productsUsd * quotedArs / order.subtotalMinor) : null,
  };
}
export type RequestQuote = ReturnType<typeof wholesaleRequestQuote>;
