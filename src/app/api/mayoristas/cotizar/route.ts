import { getDb } from "@/db/client";
import { quoteWholesalePromotions } from "@/features/mayorista/precios";
import { SaleError } from "@/features/sales/errors";
import { errorJson, json, rateLimited, readJson, sameOrigin } from "@/server/http";
import { userFromRequest } from "@/server/session";

export const runtime = "nodejs";
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const user = await userFromRequest(req);
  if (!user) return errorJson(401, "unauthorized", "Ingresá con tu cuenta para cotizar.");
  if (await rateLimited(req, "cotizar-mayorista", 120, 60)) return errorJson(429, "rate_limited", "Esperá un momento y volvé a intentar.");
  let body: unknown;
  try { body = await readJson(req, 20_000); } catch { return errorJson(400, "invalid_input", "La solicitud no es válida."); }
  try { return json(await quoteWholesalePromotions(getDb(), user.id, body)); }
  catch (e) { if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details); throw e; }
}
