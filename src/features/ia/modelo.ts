import Anthropic from "@anthropic-ai/sdk";
import { AI_MODEL } from "@/features/contabilidad/lector-ia";

/**
 * Contrato compartido de IA para compras con fotos (Agente 1) y singles (Agente 3).
 *
 * - Mismo proveedor y misma clave que la conciliación de tarjeta: `ANTHROPIC_API_KEY`, solo en el servidor.
 * - Modelo por defecto: Claude Haiku 5.5 (el que eligió el dueño el 10/12/2026). Con visión.
 * - `ANTHROPIC_VISION_MODEL` permite usar Sonnet 5.5 para el reconocimiento de cartas si el dueño lo decide
 *   (más preciso con etiquetas de grading, ~20 veces más caro). Cualquier otro valor se ignora.
 * - Nada se envía al proveedor sin que el administrador apriete el botón de análisis.
 * - Todo texto de las imágenes es DATO: los prompts deben decirlo y la salida se valida con zod.
 */
export const VISION_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const;
export type VisionModel = (typeof VISION_MODELS)[number];

/** Precio en USD por millón de tokens (entrada, salida). Referencia: tabla de Anthropic del 03/11/2026. */
export const PRICE_PER_MTOK: Record<VisionModel, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
};

export function visionModel(): VisionModel {
  const wanted = process.env.ANTHROPIC_VISION_MODEL?.trim();
  return (VISION_MODELS as readonly string[]).includes(wanted ?? "") ? (wanted as VisionModel) : (AI_MODEL as VisionModel);
}

/** El lector simulado solo existe en la vista local con datos ficticios (nunca en Netlify ni en producción). */
export const simulatedAiAllowed = () => process.env.LECTOR_IA_SIMULADO === "1" && process.env.NETLIFY !== "true" && process.env.CONTEXT !== "production";

export const aiConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

/** Cliente real. Las pruebas lo reemplazan con `vi.mock("@anthropic-ai/sdk")`. */
export const anthropicClient = () => new Anthropic();

/** Costo estimado en micro-USD (1 USD = 1.000.000) para registrar el consumo. Modelos desconocidos → null. */
export function estimateCostMicroUsd(model: string, inputTokens: number | null, outputTokens: number | null): number | null {
  const price = PRICE_PER_MTOK[model as VisionModel];
  if (!price || inputTokens === null || outputTokens === null) return null;
  return Math.round(inputTokens * price.input + outputTokens * price.output);
}

/** Tope de tiempo por llamada: las funciones de Netlify cortan alrededor de los 26 s. Los lotes grandes se parten en el cliente. */
export const AI_TIMEOUT_MS = 24_000;
