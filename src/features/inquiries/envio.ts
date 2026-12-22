import type { Delivery, provinces } from "./delivery";

/**
 * Envío por Correo Argentino (decisión del dueño, 22/12/2026): el cliente paga la MITAD de un costo aproximado por zona y la tienda cubre la otra mitad.
 * Sin dependencias: el pedido lo usa para mostrar el importe y el servidor para fijarlo. El importe que vale es siempre el del servidor.
 *
 * Punto de partida: tarifa de lista de MiCorreo, servicio Clásico a domicilio, paquete de hasta 1 kg, vigente desde el 1/12/2026
 * (tabla de zendaenvios.com, medida contra la API de MiCorreo; consultada el 22/12/2026). El dueño la actualiza en /admin/tienda.
 */
export type ShippingRates = { zone1Minor: number; zone2Minor: number; zone3Minor: number };
export const DEFAULT_SHIPPING_RATES: ShippingRates = { zone1Minor: 1_084_100, zone2Minor: 1_180_800, zone3Minor: 1_189_400 };

type Province = (typeof provinces)[number];
const ZONE_1: Province[] = ["Ciudad Autónoma de Buenos Aires", "Buenos Aires", "Córdoba", "Entre Ríos", "La Pampa", "Santa Fe"];
const ZONE_3: Province[] = ["Chubut", "Jujuy", "Salta", "Santa Cruz", "Tierra del Fuego"];
export const zoneOf = (province: Province): 1 | 2 | 3 => (ZONE_1.includes(province) ? 1 : ZONE_3.includes(province) ? 3 : 2);

export type ShippingQuote = { costMinor: number; customerMinor: number };
/** Mitad del cliente, redondeada a $100. */
export function quoteShipping(province: Province, rates: ShippingRates): ShippingQuote {
  const costMinor = [rates.zone1Minor, rates.zone2Minor, rates.zone3Minor][zoneOf(province) - 1];
  return { costMinor, customerMinor: Math.round(costMinor / 2 / 10_000) * 10_000 };
}

/** Lo que guarda la consulta en su JSON de entrega: queda fijo aunque después cambie la tarifa. */
export type SavedShipping = { customerShippingMinor?: number; estimatedShippingMinor?: number };

/** Dirección completa para despachar. Solo para el panel y para quien hizo la compra: no va en el mensaje de WhatsApp. */
export function streetAddress(d: Delivery | { method: string }): string | null {
  if (!("street" in d) || !d.street) return null;
  return `${d.street} ${d.number}${d.unit ? `, ${d.unit}` : ""}`;
}
