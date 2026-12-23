import { connection } from "next/server";
import { getDb } from "@/db/client";
import { publicMode } from "@/features/asistente/servicio";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { AssistantBubble } from "./assistant-bubble";

/** Asistente en las páginas de la tienda. Apagado no agrega nada. Si algo falla, la tienda sigue igual sin el chat. */
export async function StoreAssistant() {
  await connection();
  const state = await publicMode(getDb()).catch(() => null);
  return state ? <AssistantBubble mode={state} whatsapp={await getWhatsappNumber()} /> : null;
}
