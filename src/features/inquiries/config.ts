import "server-only";
import { store } from "@/content/store";
import { savedStoreContentOnce } from "@/features/admin/storefront-content";
import { parseWhatsappNumber } from "./whatsapp-number";

export { parseWhatsappNumber };

/** Número del entorno o de src/content/store.ts (sin el panel). */
export function envWhatsappNumber(): string | null {
  return parseWhatsappNumber(process.env.WHATSAPP_NUMBER || store.whatsappNumber);
}

/**
 * Número único de atención y pedidos: el cargado en /admin/tienda (Contacto y ayuda) tiene prioridad;
 * si está vacío, la variable WHATSAPP_NUMBER o src/content/store.ts. null → modo demo.
 */
export async function getWhatsappNumber(): Promise<string | null> {
  try {
    const panel = parseWhatsappNumber((await savedStoreContentOnce()).contact.whatsappNumber);
    if (panel) return panel;
  } catch { /* sin base disponible: se usa el del entorno */ }
  return envWhatsappNumber();
}
