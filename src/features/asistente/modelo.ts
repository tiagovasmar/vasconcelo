import { z } from "zod";

/** Contrato entre el chat del navegador y el servidor. Sin dependencias del servidor: lo usan los dos. */
export const MAX_MESSAGE = 500;
export const MAX_HISTORY = 10;
/** Preguntas por conversación antes de pasar a WhatsApp: evita charlas interminables con costo. */
export const MAX_QUESTIONS = 20;

export type AssistantMode = "chat" | "whatsapp";
export type AssistantProduct = { title: string; href: string; image: string; imageAlt: string; price: string; detail: string };
export type AssistantReply = { text: string; sig: string; products: AssistantProduct[]; handover: boolean; mode: AssistantMode };

export const ChatInput = z.object({
  conversation: z.uuid(),
  message: z.string().trim().min(1, "Escribí tu pregunta.").max(MAX_MESSAGE, `La pregunta puede tener hasta ${MAX_MESSAGE} caracteres.`),
  /** Las respuestas del asistente vuelven firmadas por el servidor: una respuesta inventada en el navegador se descarta. */
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(3000), sig: z.string().max(100).optional() }).strict()).max(MAX_HISTORY).default([]),
}).strict();
export type ChatInput = z.infer<typeof ChatInput>;

/** Mensaje que la persona manda a la tienda: lo que preguntó en el chat, para no tener que repetirlo. */
export function whatsappHref(number: string, questions: string[]): string {
  const asked = questions.slice(-4).map((q) => `- ${q.length > 160 ? `${q.slice(0, 157)}…` : q}`);
  const text = asked.length ? `¡Hola! Vengo del chat de la página. Pregunté:\n${asked.join("\n")}` : "¡Hola! Vengo de la página y tengo una consulta.";
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
