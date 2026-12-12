import { getDb } from "@/db/client";
import { captureMetaAttribution } from "@/features/meta/server";
import { createDirectOrder, directOrderWhatsappText } from "@/features/mayorista/directo";
import { readWholesaleWhatsapp } from "@/features/mayorista/whatsapp";
import { sha } from "@/features/pedidos/service";
import { SaleError } from "@/features/sales/errors";
import { errorJson, json, rateLimited, readJson, sameOrigin } from "@/server/http";
import { guestSession } from "@/server/guest-session";

export const runtime = "nodejs";

/**
 * Pedido mayorista de un INVITADO desde la landing directa. El servidor valida la apertura del catálogo, los tramos publicados, el mínimo y el total esperado
 * (si cambió, responde 409 `stale` con la cotización nueva). Idempotente por clave y sesión: un doble toque devuelve el mismo pedido y el mismo enlace.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  if (await rateLimited(req, "pedido-mayorista-directo", 20, 3600)) return errorJson(429, "rate_limited", "Hiciste varios pedidos seguidos. Esperá un rato o escribinos por WhatsApp.");
  let body: unknown;
  try { body = await readJson(req, 20_000); } catch { return errorJson(400, "invalid_input", "La solicitud no es válida."); }
  const session = await guestSession();
  try {
    const db = getDb();
    // «¿Ya compraste?» es opcional en el servidor (urgencia del dueño, 12/12/2026): una pestaña abierta antes del 06/12 (por ejemplo, el navegador
    // de Instagram) manda el formulario viejo sin esa respuesta, y rechazarlo dejaba a esos mayoristas sin poder pedir. Sin la respuesta, el pedido
    // sigue el circuito anterior (se guarda, avisa al dueño por correo y abre WhatsApp). Un valor inválido sí se rechaza.
    const customerType = (body as { customerType?: unknown } | null)?.customerType;
    if (customerType != null && customerType !== "" && customerType !== "primero" && customerType !== "habitual") return errorJson(400, "invalid_input", "Elegí si es tu primer pedido o si ya pediste anteriormente.");
    if (customerType === "" && body && typeof body === "object") delete (body as { customerType?: unknown }).customerType;
    const number = await readWholesaleWhatsapp(db).catch(() => null);
    if (!number) return errorJson(503, "unavailable", "El WhatsApp mayorista no está disponible ahora. Conservamos tu carrito para que vuelvas a intentar.");
    const r = await createDirectOrder(db, body, { sessionTokenHash: session.sessionTokenHash });
    if (!r.replayed) await captureMetaAttribution(db, r.reference, req).catch(() => undefined);
    const message = await directOrderWhatsappText(db, r.reference).catch(() => null);
    const whatsappText = message ?? `Hola, dejé un pedido mayorista con la referencia ${r.reference}.`;
    const whatsappUrl = number ? `https://wa.me/${number}?text=${encodeURIComponent(whatsappText)}` : null;
    return session.attach(json({
      reference: r.reference, replayed: r.replayed, trackingPath: r.trackingPath, totalArsMinor: r.quote?.totalArsMinor ?? null,
      whatsappUrl, whatsappEventId: whatsappUrl ? sha(`wholesale-whatsapp:${r.reference}`) : null,
    }, r.replayed ? 200 : 201));
  } catch (e) {
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details);
    console.error("[mayorista-directo] error inesperado al guardar el pedido"); // sin datos personales
    return errorJson(500, "persistence_error", "No pudimos guardar tu pedido. Tu surtido sigue armado: volvé a intentar.");
  }
}
