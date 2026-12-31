import { getLowStock, isLowStock } from "@/features/admin/settings";
import "server-only";
import { getDb } from "@/db/client";
import { storefrontOnce } from "@/features/admin/storefront";
import { freeIncomingProducts } from "./free-incoming";
import { arrivalEstimate } from "@/content/incoming-arrivals";

const dayLabel = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });

export function upcomingArrivalLabel(id: string, availableAt?: number | null) {
  return availableAt ? `Llegada estimada el ${dayLabel.format(availableAt)}` : arrivalEstimate(id) ?? "Fecha de ingreso a confirmar.";
}

export async function publicUpcoming(productId?: string) {
  const settings = await storefrontOnce();
  const result = new Map<string, { low:boolean; traveling: boolean; fromPurchase: boolean; availableAt?: number | null }>();
  if (!settings.upcomingEnabled) return result;
  const [items,stock]=await Promise.all([freeIncomingProducts(getDb(), productId),getLowStock(getDb())]);
  for (const [id, incoming] of items) {
    if (settings.products[id] !== "ocultar") result.set(id, { low:isLowStock(incoming.quantity,false,stock.threshold), traveling: incoming.traveling > 0, fromPurchase: true, availableAt: incoming.availableAt });
  }
  return result;
}
