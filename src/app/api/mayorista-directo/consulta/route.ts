import { getDb } from "@/db/client";
import { createDirectQuestion } from "@/features/mayorista/directo";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { SaleError } from "@/features/sales/errors";
import { errorJson, json, rateLimited, readJson, sameOrigin } from "@/server/http";
import { guestSession } from "@/server/guest-session";

export const runtime = "nodejs";

/** Consulta mayorista desde la landing directa: nombre, WhatsApp y pregunta, con el surtido armado si lo hay (sin exigir el mínimo). Queda en Admin → Consultas. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  if (await rateLimited(req, "consulta-mayorista-directo", 20, 3600)) return errorJson(429, "rate_limited", "Hiciste varias consultas seguidas. Esperá un rato o escribinos por WhatsApp.");
  let body: unknown;
  try { body = await readJson(req, 20_000); } catch { return errorJson(400, "invalid_input", "La solicitud no es válida."); }
  const session = await guestSession();
  try {
    const r = await createDirectQuestion(getDb(), body, { sessionTokenHash: session.sessionTokenHash });
    const number = await getWhatsappNumber();
    const whatsappUrl = number ? `https://wa.me/${number}?text=${encodeURIComponent(`Hola, les dejé una consulta mayorista (${r.reference}).`)}` : null;
    return session.attach(json({ reference: r.reference, replayed: r.replayed, whatsappUrl }, r.replayed ? 200 : 201));
  } catch (e) {
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details);
    console.error("[mayorista-directo] error inesperado al guardar la consulta");
    return errorJson(500, "persistence_error", "No pudimos guardar tu consulta. Volvé a intentar.");
  }
}
