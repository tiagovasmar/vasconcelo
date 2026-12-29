import { storefrontOnce } from "@/features/admin/storefront";
import { getDb } from "@/db/client";
import { publicMode } from "@/features/asistente/servicio";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { AssistantBubble } from "./assistant-bubble";

/** Asistente en las páginas de la tienda. Apagado no agrega nada. Si algo falla, la tienda sigue igual sin el chat. */
export async function StoreAssistant() {
  const state = await publicMode(getDb()).catch(() => null);
  if (!state) return null;
  const [whatsapp, settings] = await Promise.all([getWhatsappNumber(), storefrontOnce()]);
  return <AssistantBubble whatsapp={whatsapp} group={settings.homeSections.community ? settings.whatsappGroupUrl : null} />;
}
