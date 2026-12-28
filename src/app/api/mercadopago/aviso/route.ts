import { getDb } from "@/db/client";
import { flushQuietly } from "@/features/avisos/outbox";
import { validWalletSignature, WALLET_ORDER_ID, walletConfig } from "@/features/inquiries/mercadopago";
import { settleWalletPayment } from "@/features/pedidos/pago-mercadopago";
import { errorJson, json } from "@/server/http";
import { renewStorefront } from "@/server/paginas";

export const runtime = "nodejs";

/** Avisos (webhooks) de Mercado Pago. Con firma válida se consulta la order en su API; un error responde 500 para que Mercado Pago reintente. */
export async function POST(req: Request) {
  const config = walletConfig();
  if (!config) return errorJson(404, "not_found", "No disponible.");
  const query = new URL(req.url).searchParams;
  const dataId = query.get("data.id") ?? "";
  if (!validWalletSignature({ signature: req.headers.get("x-signature"), requestId: req.headers.get("x-request-id"), dataId }, config.secret)) {
    return errorJson(401, "unauthorized", "Firma no válida.");
  }
  if (query.get("type") !== "order" || !WALLET_ORDER_ID.test(dataId)) return json({ ok: true });
  try {
    const outcome = await settleWalletPayment(getDb(), dataId, config);
    renewStorefront(); // un pago acreditado descuenta stock
    if (outcome === "confirmado" || outcome === "revisar") await flushQuietly(getDb());
    return json({ ok: true });
  } catch {
    console.error("[mercadopago] no se pudo procesar un aviso"); // sin datos del pago
    return errorJson(500, "persistence_error", "No se pudo procesar el aviso.");
  }
}
