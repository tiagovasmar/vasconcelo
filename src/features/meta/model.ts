export const META_SETTING_KEY = "meta_ads";
export const META_CONSENT_COOKIE = "vas-meta-consent";
export const META_BROWSER_COOKIE = "vas-meta-browser";
export const META_BROWSER_PATTERN = /^[a-f0-9-]{36}$/i;
export const META_PIXEL_PATTERN = /^\d{5,25}$/;
export const publicMetaPath = (path: string) => path === "/" || /^\/(sellados|productos|expansiones|como-comprar|mayoristas|mayorista-directo|proximamente)(\/|$)/.test(path) || path === "/carrito";
export type MetaConfig = { enabled: boolean; pixelId: string };
export const DEFAULT_META_CONFIG: MetaConfig = { enabled: false, pixelId: "" };
export type MetaStandardEvent = "PageView" | "ViewContent" | "Search" | "AddToCart" | "InitiateCheckout" | "Lead" | "Contact";
/** Eventos personalizados (se envían con `trackSingleCustom`). */
export type MetaCustomEvent = "WholesaleOrderSubmitClick" | "WholesaleOrderSubmitted" | "WholesaleWhatsAppClick";
export type MetaEventName = MetaStandardEvent | MetaCustomEvent;
export const META_CUSTOM_EVENTS: ReadonlySet<MetaEventName> = new Set<MetaCustomEvent>(["WholesaleOrderSubmitClick", "WholesaleOrderSubmitted", "WholesaleWhatsAppClick"]);
export type WholesaleChannel = "cuenta" | "directo";
export type MetaEventData = { content_ids?: string[]; content_type?: "product"; contents?: Array<{ id: string; quantity: number; item_price?: number }>; value?: number; currency?: "ARS" | "USD"; num_items?: number; search_string?: string; channel?: WholesaleChannel };

/**
 * Parámetros de los eventos mayoristas: SOLO canal, cantidad total e IDs de producto.
 * Nunca nombres, teléfonos, direcciones, notas, referencias de pedido ni comprobantes.
 */
export function wholesaleMetaData(channel: WholesaleChannel, lines: ReadonlyArray<{ productId: string; quantity: number }>): MetaEventData {
  const valid = lines.filter((l) => typeof l.productId === "string" && Number.isInteger(l.quantity) && l.quantity > 0);
  return { channel, num_items: valid.reduce((n, l) => n + l.quantity, 0), content_ids: [...new Set(valid.map((l) => l.productId))] };
}

/** Nunca incluir correos, teléfonos, mensajes o referencias privadas en la búsqueda enviada a Meta. */
export function safeMetaSearch(value: string) {
  const text = value.trim().slice(0, 80);
  return !text || /@|https?:|\d{7,}|\+\d/.test(text) ? null : text;
}

/** El SDK lee la URL del navegador: tampoco se carga en URLs con datos de contacto o tokens. */
export function publicMetaLocation(path: string, search: string) {
  if (!publicMetaPath(path)) return false;
  const params = new URLSearchParams(search);
  for (const [key, value] of params) {
    if (/email|phone|telefono|token|password|session|access|secret/i.test(key)) return false;
    if (/@/.test(value) || (key === "q" && !safeMetaSearch(value))) return false;
  }
  return true;
}
