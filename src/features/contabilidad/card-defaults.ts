import type { ChargeKind } from "./card-parse";

export const costKinds: ChargeKind[] = ["consumo", "cuota", "impuesto", "comision"];
export function cardDefaults(p: { kind: ChargeKind; amountMinor: number | null; description: string; merchant: string | null; suggestedCategory: string | null; similarExpense: string | null }) {
  const vendor = [p.merchant, p.description].join(" ").toLowerCase().replace(/[^a-z0-9]/g, "");
  const business = costKinds.includes(p.kind) && (p.amountMinor === null || p.amountMinor > 0);
  // PayPal sólo identifica el medio de pago. Respetar al comercio cuando aparezcan ambos.
  const category = p.kind === "impuesto" || vendor.includes("fedex") ? "impuestos"
    : vendor.includes("taobao") || vendor.includes("tmall") ? "mercaderia"
    : vendor.includes("alibaba") ? "envio"
    : /metaads|facebookads|googleads/.test(vendor) ? "publicidad"
    : p.suggestedCategory || "general";
  return { business: business ? "si" as const : "no" as const, inCosts: business && !p.similarExpense, category };
}
