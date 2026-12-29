import { getDb } from "@/db/client";
import { ChatInput } from "@/features/asistente/modelo";
import { ask, publicMode } from "@/features/asistente/servicio";
import { SaleError } from "@/features/sales/errors";
import { isAdmin } from "@/server/admin";
import { errorJson, json, rateLimited, readJson, sameOrigin } from "@/server/http";
import { userFromRequest } from "@/server/session";

export const maxDuration = 26;

// La clave del Worker y el saldo actual pueden diferir de los del momento de compilación.
export async function GET(req: Request) {
  if (await rateLimited(req, "asistente-estado", 20, 60)) return json({ mode: "whatsapp" });
  return Response.json({ mode: await publicMode(getDb()).catch(() => "whatsapp") }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  if (!sameOrigin(req) || !req.headers.get("origin") || !req.headers.get("content-type")?.startsWith("application/json")) return errorJson(403, "forbidden", "Origen no permitido.");
  if (await rateLimited(req, "asistente", 8, 60) || await rateLimited(req, "asistente-dia", 60, 86_400)) return errorJson(429, "rate_limited", "Hiciste muchas preguntas seguidas. Esperá un momento o escribinos por WhatsApp.");
  const input = ChatInput.safeParse(await readJson(req, 40_000).catch(() => null));
  if (!input.success) return errorJson(400, "invalid_input", input.error.issues[0]?.message ?? "La pregunta no es válida.");
  try {
    // El dueño puede probarlo desde el panel aunque esté apagado; sus preguntas no se mezclan con las de los clientes.
    return json(await ask(getDb(), input.data, { admin: isAdmin(await userFromRequest(req)) }));
  } catch (e) {
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message);
    throw e;
  }
}
