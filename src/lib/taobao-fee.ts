/** El porcentaje se expresa en centésimas y se redondea una sola vez sobre la mercadería. */
export function taobaoFee(minor: number, bps: number) {
  return Number((BigInt(minor) * BigInt(bps) + 5000n) / 10000n);
}
export function savedTaobaoRate(description?: string | null) {
  const match = /^Taobao · (\d+(?:\.\d{1,2})?)%$/.exec(description ?? "");
  return match ? match[1] : null;
}
