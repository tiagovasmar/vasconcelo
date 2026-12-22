import { walletCheckout, walletConfig, releaseWalletOrders } from "@/features/inquiries/mercadopago";
import { encargoPausado } from "@/features/politicas/pausa-encargos";
import { captureMetaAttribution } from "@/features/meta/server";
import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { hasReceipts, openStockTransfer, openTracking } from "@/features/pedidos/service";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { createInquiry, hashToken, InquiryError, launchFor, newSessionToken } from "@/features/inquiries/service";
import { SESSION_COOKIE, errorJson, json, readJson, rateLimited, sameOrigin } from "@/server/http";
import { userFromRequest } from "@/server/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  if (await rateLimited(req, "consultas", Number(process.env.RATE_LIMIT_INQUIRIES_PER_HOUR || 60), 3600)) {
    return errorJson(429, "rate_limited", "Hiciste muchas consultas seguidas. Esperá un rato e intentá de nuevo.");
  }
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return errorJson(400, "invalid_input", "La solicitud no es válida.");
  }

  if (encargoPausado(body)) return errorJson(400, "invalid_input", "Los encargos están pausados.");
  const jar = await cookies();
  const existing = jar.get(SESSION_COOKIE)?.value;
  const hadSession = Boolean(existing && /^[A-Za-z0-9_-]{20,64}$/.test(existing));
  const token = hadSession ? existing! : newSessionToken();

  try {
    // El vínculo con una cuenta sale SIEMPRE de la sesión autenticada, nunca del body.
    const user = await userFromRequest(req);
    const { inquiry, replayed } = await createInquiry(getDb(), body, { sessionTokenHash: hashToken(token), userId: user?.id ?? null, sessionIsNew: !hadSession });
    // Un encargo es una solicitud: nace con su seguimiento en «Solicitud recibida». Si esto fallara, la consulta ya está guardada y el dueño puede abrirlo desde el panel.
    if (!replayed && inquiry.lines.some((l) => l.fulfillment === "encargo")) await openTracking(getDb(), inquiry.reference).catch(() => undefined);
    // Stock propio por transferencia: se abre el seguimiento con el importe del servidor para transferir y subir el comprobante enseguida (idempotente).
    const wallet = req.headers.get("x-checkout") === "wallet" ? walletConfig() : null;
    const amount = await openStockTransfer(getDb(), inquiry.reference, Date.now(), Boolean(wallet)).catch(() => null);
    // Pedido repetido (volvió atrás desde Mercado Pago y tocó «Pagar» otra vez): se da un enlace nuevo solo si no hay comprobantes ni un pago acreditado o en curso, y se cancela el enlace anterior.
    const paid = !wallet || !amount || !replayed ? "none" : await hasReceipts(getDb(), inquiry.reference) ? "exists" : await releaseWalletOrders(inquiry.reference, wallet);
    const checkoutUrl = amount && wallet && paid === "none"
      ? await walletCheckout(inquiry.reference, amount, wallet).catch(() => null) : null;
    await captureMetaAttribution(getDb(), inquiry.reference, req).catch(() => undefined);
    const number = await getWhatsappNumber();
    const launch = launchFor(inquiry, number);
    const res = json({
      reference: inquiry.reference,
      status: inquiry.status,
      ...(checkoutUrl ? { checkoutUrl } : {}),
      ...(paid === "exists" ? { alreadyPaying: true } : {}),
      replayed,
      whatsapp: { configured: Boolean(number), mode: launch.mode, url: launch.url, text: launch.text },
      message: inquiry.message,
      subtotalMinor: inquiry.subtotalMinor,
    }, replayed ? 200 : 201);
    res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
    return res;
  } catch (e) {
    if (e instanceof InquiryError) return errorJson(e.info.status, e.info.code, e.info.message, e.info.details);
    console.error("[consulta] error inesperado al preparar la consulta"); // sin contenido del pedido ni datos personales
    return errorJson(500, "persistence_error", "No pudimos guardar tu consulta. Intentá de nuevo.");
  }
}
