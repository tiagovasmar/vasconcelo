/** Agrupa artículos repetidos por ampliaciones para que una venta tenga un solo renglón por producto.
 * Conserva cantidades y total neto al centavo, incluso si el agregado tiene otro precio. */
export function prefillSaleLines(lines: Array<{ productId: string; quantity: number; unitPriceMinor: number; comboDiscountMinor: number; transferDiscountMinor: number; promotionDiscountMinor: number }>) {
  const groups = new Map<string, { quantity: number; gross: number; discount: number }>();
  for (const line of lines) {
    const group = groups.get(line.productId) ?? { quantity: 0, gross: 0, discount: 0 };
    group.quantity += line.quantity;
    group.gross += line.unitPriceMinor * line.quantity;
    group.discount += line.comboDiscountMinor + line.transferDiscountMinor + line.promotionDiscountMinor;
    groups.set(line.productId, group);
  }
  return [...groups].map(([productId, group]) => {
    const unitPriceMinor = Math.ceil(group.gross / group.quantity);
    return { productId, quantity: group.quantity, unitPriceMinor, discountMinor: group.discount + unitPriceMinor * group.quantity - group.gross };
  });
}
