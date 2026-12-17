import "server-only";
import { CampaignError } from "@/features/marketing/campanas";
import { adminFromRequest } from "@/server/admin";
import type { SessionUser } from "@/server/session";
import { errorJson, rateLimited, readJson, sameOrigin } from "@/server/http";

/** Mismo control que el resto de /admin: mismo origen, sesión del dueño (ADMIN_EMAIL) y límite de pedidos. */
export async function guard(req: Request, action: string, limit = 60): Promise<{ user: SessionUser } | { response: Response }> {
  if (!sameOrigin(req)) return { response: errorJson(403, "forbidden", "Origen no permitido.") };
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return { response: errorJson(auth.status, auth.code, auth.message) };
  if (req.method !== "GET" && (await rateLimited(req, `marketing-${action}`, limit, 60))) return { response: errorJson(429, "rate_limited", "Demasiados pedidos seguidos. Esperá un momento.") };
  return { user: auth.user };
}

export async function body(req: Request, max = 200_000): Promise<unknown | Response> {
  try {
    return await readJson(req, max);
  } catch {
    return errorJson(400, "invalid_input", "La solicitud no es válida.");
  }
}

export function failure(e: unknown): Response {
  if (e instanceof CampaignError) return errorJson(e.status, e.code, e.message);
  console.error("[marketing]", e instanceof Error ? e.message : e);
  return errorJson(500, "server_error", "No se pudo completar la operación.");
}
