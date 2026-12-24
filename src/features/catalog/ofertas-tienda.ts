import type { Product } from "@/content/schema";
import type { ComboConfig } from "@/features/promos/combo";
import { usdToArsMinor } from "@/features/fx/convert";

/**
 * Ofertas que se COBRAN en la tienda minorista (las aplica el dueño desde el generador de historias). El precio del catálogo no se toca: la oferta se suma al
 * leer los productos y deja de regir sola al terminar el día `until` (hora de Buenos Aires), sin tareas programadas.
 *  - Una oferta que no baja el precio vigente del catálogo no se aplica.
 *  - No se acumula con el combo caja + sobres ni con cupones o descuentos automáticos (`comboWithoutOffers` y `noPromo` en el cálculo del carrito).
 *  - No toca los precios mayoristas (salen de sus tramos). Los pedidos ya creados conservan el importe guardado.
 */
export const STORE_OFFERS_KEY = "store_offers";
export type StoreOffer = {
  /** Moneda en la que queda fijo el precio: en dólares, los pesos siguen a la cotización. */
  currency: "usd" | "ars";
  priceMinor: number;
  /** Precio del catálogo (misma moneda) cuando se aplicó y descuento anunciado: valen mientras ese precio no cambie. */
  baseMinor: number;
  pct: number;
  /** Último día de la oferta, «AAAA-MM-DD». */
  until: string;
  at: number;
};
export type StoreOffers = Record<string, StoreOffer>;

export const OFFER_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const storeToday = (now = Date.now()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(now));
const positive = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

export function parseStoreOffers(value: string | null | undefined): StoreOffers {
  if (!value) return {};
  try {
    const raw = JSON.parse(value) as Record<string, StoreOffer> | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, o]) => o && (o.currency === "usd" || o.currency === "ars") && positive(o.priceMinor) && positive(o.baseMinor) && typeof o.until === "string" && OFFER_DAY.test(o.until)));
  } catch {
    return {};
  }
}

/** Productos con el precio de oferta como vigente y el del catálogo guardado en `offer`. Devuelve copias. */
export function applyStoreOffers(products: Product[], offers: StoreOffers, rate10k: number | null, now = Date.now()): Product[] {
  if (!Object.keys(offers).length) return products;
  const today = storeToday(now);
  return products.map((p) => {
    const o = Object.hasOwn(offers, p.id) ? offers[p.id] : undefined;
    if (!o || p.offer || o.until < today || p.priceMinor === null) return p;
    const usd = p.priceUsdMinor ?? null, ars = p.priceMinor;
    if (o.currency === "usd" && usd === null) return p;
    const nextUsd = o.currency === "usd" ? o.priceMinor : usd === null ? null : Math.round((usd * o.priceMinor) / ars);
    const nextArs = o.currency === "usd" ? (rate10k ? usdToArsMinor(o.priceMinor, rate10k) : null) : o.priceMinor;
    if (!nextArs || nextArs >= ars || (nextUsd !== null && (nextUsd <= 0 || nextUsd >= usd!))) return p;
    const base = o.currency === "usd" ? usd! : ars;
    const pct = base === o.baseMinor ? o.pct : Math.floor((1 - o.priceMinor / base) * 100 + 1e-6);
    return { ...p, priceUsdMinor: nextUsd, priceMinor: nextArs, offer: { previousMinor: ars, previousUsdMinor: usd, pct, until: o.until } };
  });
}

/** Precio del catálogo, sin la oferta (historias, novedades y todo lo que no es la venta minorista). */
export const catalogPrices = (products: Product[]): Product[] =>
  products.map((p) => {
    if (!p.offer) return p;
    const { offer, ...rest } = p;
    return { ...rest, priceMinor: offer.previousMinor, priceUsdMinor: offer.previousUsdMinor };
  });

/** Un producto en oferta no participa del combo caja + sobres: ni habilita cupos ni recibe el descuento. */
export function comboWithoutOffers(cfg: ComboConfig, products: Product[]): ComboConfig {
  const off = new Set(products.filter((p) => p.offer).map((p) => p.id));
  return off.size ? { ...cfg, boxIds: cfg.boxIds.filter((id) => !off.has(id)), boosterIds: cfg.boosterIds.filter((id) => !off.has(id)) } : cfg;
}
