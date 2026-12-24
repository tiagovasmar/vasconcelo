import { arsFromUsd } from "./precios";
import type { PriceMode, StoryItem, StoryOffer } from "./tipos";

/**
 * Ofertas en las historias: SOLO imagen. El precio «antes» es siempre el vigente del catálogo (nunca se escribe a mano) y el precio de la
 * tienda no cambia. Con porcentaje, desde US$20 el precio queda en dólares enteros (hacia abajo). El descuento anunciado se calcula sobre los dos precios y se redondea hacia abajo: nunca se promete más de lo que es.
 */
export const OFFER_MAX_PCT = 90;

/** Producto con el precio de oferta como vigente y el del catálogo como anterior. Una oferta que no baja el precio no se aplica. */
export function applyOffer(item: StoryItem, offer: StoryOffer | undefined, rate10k: number | null): StoryItem {
  if (!offer || !(offer.value > 0)) return item;
  const { priceUsdMinor: usd, priceArsMinor: ars } = item;
  let nextUsd: number | null = null, nextArs: number | null = null;
  const pesos = (value: number) => Math.floor(value / 10_000) * 10_000;
  if (offer.mode === "pct") {
    if (offer.value > OFFER_MAX_PCT) return item;
    const k = (100 - offer.value) / 100;
    if (usd !== null) { nextUsd = Math.floor(usd * k + 1e-6); if (nextUsd >= 2000) nextUsd = Math.floor(nextUsd / 100) * 100; nextArs = ars === null ? null : arsFromUsd(nextUsd, rate10k); }
    else if (ars !== null) nextArs = pesos(ars * k + 1e-6);
  } else if (offer.mode === "usd") {
    if (usd === null) return item;
    nextUsd = offer.value; nextArs = ars === null ? null : arsFromUsd(offer.value, rate10k);
  } else {
    if (ars === null) return item;
    nextArs = offer.value; nextUsd = usd === null ? null : Math.round(usd * offer.value / ars);
  }
  const before = nextUsd !== null && usd !== null ? usd : ars, after = nextUsd ?? nextArs;
  if (before === null || after === null || after <= 0 || after >= before || nextArs === 0) return item;
  const pct = offer.mode === "pct" ? offer.value : offer.mode === "ars" && ars ? Math.floor((1 - offer.value / ars) * 100 + 1e-6) : Math.floor((1 - after / before) * 100 + 1e-6);
  return { ...item, priceUsdMinor: nextUsd, priceArsMinor: nextArs, previousPriceUsdMinor: usd, previousPriceArsMinor: ars, offerPct: pct };
}

/** Moneda en la que se escribe el precio de oferta de un producto (null = sin precio en el catálogo). */
export const offerCurrency = (item: StoryItem, mode: PriceMode): "usd" | "ars" | null =>
  mode === "ars" && item.priceArsMinor !== null ? "ars" : item.priceUsdMinor !== null ? "usd" : item.priceArsMinor !== null ? "ars" : null;

/** «45.000», «110,50» o «110.5» → centavos. */
export function parseOfferPrice(text: string): number | null {
  const clean = text.replace(/[^\d.,]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = Number(clean);
  return clean && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/** «2026-12-31» → «31/12». */
export const offerDate = (until: string | null | undefined) => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(until ?? ""); return m ? `${m[2]}/${m[1]}` : null; };
export const offerLabel = (until: string | null | undefined) => { const d = offerDate(until); return d ? `OFERTA HASTA EL ${d}` : "OFERTA"; };
