import { percentOf, roundToPeso } from "@/lib/money";
import { usdToArsExactMinor } from "@/features/fx/convert";
import { COMBO_OFF, priceCart, type Pricing, type PricingInput } from "./combo";
import { normalizeCoupon, type AppliedCampaign, type Campaign } from "./campaign-model";

export type CampaignPricing = Pricing & { promotionDiscountMinor: number; promotions: AppliedCampaign[]; couponNotice: string | null };
export const campaignIsCurrent = (rule: Campaign, now: number) => rule.enabled && (!rule.startsAt || now >= rule.startsAt) && (!rule.endsAt || now < rule.endsAt) && (rule.maxUses === null || rule.used < rule.maxUses);
const moneyInArs = (value: number, rule: Campaign, rate: number | null) => !value ? 0 : rule.currency === "ARS" ? roundToPeso(value) : rate ? roundToPeso(usdToArsExactMinor(value, rate)) : null;

/** Reparte por mayor resto: conserva pesos enteros cuando los precios los permiten; nunca pierde centavos. */
function shares(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (!sum || !total) return weights.map(() => 0);
  const step = total % 100 === 0 && weights.every((w) => w % 100 === 0) ? 100 : 1;
  const units = BigInt(total / step);
  const result = weights.map((w) => Number(units * BigInt(w) / sum) * step);
  let left = total - result.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => ({ i, rem: units * BigInt(w) % sum })).sort((a, b) => a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1);
  for (const row of order) if (left >= step) { result[row.i] += step; left -= step; }
  return result;
}

export function priceCampaigns(input: PricingInput[], base: Pricing, rules: Campaign[], opts: { channel: "minorista" | "mayorista"; couponCode?: string | null; rate10k: number | null; now: number }): { pricing: CampaignPricing; couponError: string | null } {
  const code = normalizeCoupon(opts.couponCode || "");
  // Los singles (cartas individuales) y los productos en oferta no participan de cupones ni descuentos automáticos: su precio ya es el final.
  const excluded = new Set(input.filter((l) => l.kind === "single" || l.noPromo).map((l) => l.productId));
  const forRules = excluded.size ? input.filter((l) => !excluded.has(l.productId)) : input;
  const fresh = (): CampaignPricing => ({ ...base, lines: base.lines.map((l) => ({ ...l, promotionDiscountMinor: 0 })), promotionDiscountMinor: 0, promotions: [], couponNotice: null });
  const eligible = (r: Campaign) => {
    if (!campaignIsCurrent(r, opts.now) || (r.channel !== "ambos" && r.channel !== opts.channel)) return "El cupón no está disponible para este pedido.";
    if (!forRules.length && input.some((l) => l.noPromo)) return "Los productos en oferta no suman cupones: ya tienen su descuento.";
    const selected = forRules.filter((l) => !r.productIds.length || r.productIds.includes(l.productId));
    if (!selected.length || selected.reduce((a, l) => a + l.quantity, 0) < r.minimumUnits) return "No se alcanza la cantidad mínima de productos del cupón.";
    if (r.requireAllProducts && r.productIds.some((id) => !selected.some((l) => l.productId === id))) return "Faltan productos de la combinación requerida por el cupón.";
    const minimum = moneyInArs(r.minimumMinor, r, opts.rate10k);
    if (minimum === null || (r.discountType === "fixed" && moneyInArs(r.value, r, opts.rate10k) === null)) return "Falta una cotización válida para aplicar el cupón.";
    if (selected.reduce((a, l) => a + l.unitPriceMinor * l.quantity, 0) < minimum) return "No se alcanza el importe mínimo del cupón en los productos participantes.";
    return null;
  };
  const coupon = code ? rules.find((r) => r.code === code) : undefined;
  if (code && !coupon) return { pricing: fresh(), couponError: "El cupón no existe o no está disponible." };
  if (coupon) { const error = eligible(coupon); if (error) return { pricing: fresh(), couponError: error }; }
  const selected = rules.filter((r) => (!r.code || r.code === code) && !eligible(r)).sort((a, b) => a.id.localeCompare(b.id));
  const apply = (current: CampaignPricing, rule: Campaign): CampaignPricing => {
    const weights = current.lines.map((l) => !excluded.has(l.productId) && (!rule.productIds.length || rule.productIds.includes(l.productId)) ? l.finalTotalMinor : 0);
    const available = weights.reduce((a, b) => a + b, 0);
    const off = Math.min(available, rule.discountType === "percentage" ? percentOf(available, rule.value) : moneyInArs(rule.value, rule, opts.rate10k) ?? 0);
    if (!off) return current;
    const allocation = shares(off, weights);
    return { ...current, lines: current.lines.map((l, i) => ({ ...l, promotionDiscountMinor: (l.promotionDiscountMinor ?? 0) + allocation[i], finalTotalMinor: l.finalTotalMinor - allocation[i] })),
      totalMinor: current.totalMinor - off, promotionDiscountMinor: current.promotionDiscountMinor + off,
      promotions: [...current.promotions, { id: rule.id, version: rule.version, name: rule.name, code: rule.code, discountMinor: off }] };
  };
  // Se compara el mejor beneficio no combinable con los beneficios que sí autorizan acumulación.
  let best = selected.filter((r) => r.stackable).reduce(apply, fresh());
  for (const rule of selected.filter((r) => !r.stackable)) {
    const standalone = { ...priceCart(input, COMBO_OFF), promotionDiscountMinor: 0, promotions: [], couponNotice: null } as CampaignPricing;
    const candidate = apply(standalone, rule);
    if (candidate.totalMinor < best.totalMinor) best = candidate;
  }
  if (coupon && !best.promotions.some((r) => r.id === coupon.id)) best.couponNotice = "Ya se aplicó un beneficio igual o mejor; este cupón no se acumula ni consume un uso.";
  return { pricing: best, couponError: null };
}
