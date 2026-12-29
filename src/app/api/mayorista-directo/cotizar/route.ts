import { getDb } from "@/db/client";
import { quoteDirect } from "@/features/mayorista/directo";
import { SaleError } from "@/features/sales/errors";
import { guestSession } from "@/server/guest-session";
import { errorJson, json, rateLimited, readJson, sameOrigin } from "@/server/http";

export const runtime = "nodejs";

/** Cotización de la landing mayorista directa (sin cuenta). Solo tramos publicados y con el catálogo abierto; los importes del navegador no cuentan.
 * También entrega la sesión de invitado: el botón de pedir se habilita recién con esta respuesta, así un doble toque ya comparte la misma cookie. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  if (await rateLimited(req, "cotizar-mayorista-directo", 120, 60)) return errorJson(429, "rate_limited", "Esperá un momento y volvé a intentar.");
  let body: unknown;
  try { body = await readJson(req, 20_000); } catch { return errorJson(400, "invalid_input", "La solicitud no es válida."); }
  try { return (await guestSession()).attach(json(await quoteDirect(getDb(), body))); }
  catch (e) { if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details); throw e; }
}
