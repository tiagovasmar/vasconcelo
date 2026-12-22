import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export type WalletApi = { token: string; origin: string };
const API = "https://api.mercadopago.com";

// Server only. A browser return never proves that funds have cleared.
export function walletConfig() {
  const token = process.env.MP_ACCESS_TOKEN?.trim();
  const site = process.env.MP_SITE_URL?.trim();
  const secret = process.env.MP_WEBHOOK_SECRET?.trim(); // sin ella no hay confirmación automática: el botón no se ofrece
  if (!token || !site || !secret || process.env.MP_WALLET_ENABLED !== "true") return null;
  try {
    const url = new URL(site);
    if (url.protocol === "https:" && !url.username && !url.password) return { token, secret, origin: url.origin };
  } catch { /* disabled until configured */ }
  return null;
}

/**
 * Firma de los avisos: HMAC-SHA256 de «id:…;request-id:…;ts:…;» con la clave secreta de la aplicación.
 * Los identificadores de order llevan letras y Mercado Pago los firma en minúscula; se acepta también tal como llegan (las dos formas exigen la clave).
 */
export function validWalletSignature(p: { signature: string | null; requestId: string | null; dataId: string }, secret: string): boolean {
  const parts = new Map((p.signature ?? "").split(",").map((x) => x.split("=", 2).map((v) => v?.trim() ?? "") as [string, string]));
  const ts = parts.get("ts"), v1 = parts.get("v1");
  if (!secret || !p.dataId || !ts || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  const given = Buffer.from(v1, "hex");
  return [p.dataId.toLowerCase(), p.dataId].some((id) =>
    timingSafeEqual(createHmac("sha256", secret).update(`id:${id};${p.requestId ? `request-id:${p.requestId};` : ""}ts:${ts};`).digest(), given));
}

/** Una order de Mercado Pago (Checkout Pro con la API de Orders) reducida a lo que decide la tienda. */
export type WalletPayment = {
  id: string; status: string; detail: string; reference: string | null; type: string; currency: string; live: boolean;
  amountMinor: number; refunded: boolean; approvedAt: number | null;
};
export const WALLET_ORDER_ID = /^ORD[A-Z0-9]{5,40}$/;
const list = (v: unknown): Record<string, unknown>[] => Array.isArray(v) ? v : [];
function parseOrder(d: unknown): WalletPayment {
  const x = (d ?? {}) as Record<string, unknown>;
  const id = String(x.id ?? ""), status = String(x.status ?? ""), detail = String(x.status_detail ?? "");
  if (!WALLET_ORDER_ID.test(id) || !status) throw new Error("Respuesta de order no reconocida.");
  const tx = (x.transactions ?? {}) as Record<string, unknown>;
  const paid = list(tx.payments).filter((p) => p.status === "processed");
  const isMoney = (p: Record<string, unknown>) => { const m = (p.payment_method ?? {}) as Record<string, unknown>; return m.id === "account_money" || m.type === "account_money"; };
  const total = Number(x.total_paid_amount ?? 0);
  const at = Date.parse(String(x.last_updated_date ?? ""));
  return {
    id, status, detail, reference: typeof x.external_reference === "string" && x.external_reference ? x.external_reference : null,
    type: paid.length > 0 && paid.every(isMoney) ? "account_money" : "otro", currency: String(x.currency ?? ""), live: !id.startsWith("ORDTST"),
    amountMinor: Number.isFinite(total) ? Math.round(total * 100) : 0,
    refunded: status === "refunded" || status === "charged_back" || detail === "partially_refunded" || list(tx.refunds).length > 0,
    approvedAt: Number.isFinite(at) ? at : null,
  };
}
const call = (path: string, config: WalletApi, post = false) => fetch(API + path, {
  method: post ? "POST" : "GET", headers: { Authorization: "Bearer " + config.token, ...(post ? { "X-Idempotency-Key": randomUUID() } : {}) }, signal: AbortSignal.timeout(5000), cache: "no-store",
});

/** La order según Mercado Pago. null = no existe para esta cuenta; lanza si no se pudo consultar. */
export async function fetchWalletPayment(id: string, config: WalletApi): Promise<WalletPayment | null> {
  const res = await call("/v1/orders/" + encodeURIComponent(id), config);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Mercado Pago respondió " + res.status);
  return parseOrder(await res.json());
}
/** Orders de un pedido en los últimos 29 días (la API exige un rango de hasta 30). */
export async function searchWalletPayments(reference: string, config: WalletApi, now = Date.now()): Promise<WalletPayment[]> {
  const q = new URLSearchParams({ begin_date: new Date(now - 29 * 86_400_000).toISOString(), end_date: new Date(now).toISOString(), external_reference: reference });
  const res = await call("/v1/orders?" + q, config);
  if (!res.ok) throw new Error("Mercado Pago respondió " + res.status);
  const body: { data?: unknown } = await res.json();
  if (!Array.isArray(body.data)) throw new Error("Respuesta de búsqueda no reconocida.");
  return body.data.map(parseOrder).filter((p) => p.reference === reference);
}

/**
 * Antes de volver a dar un enlace para el mismo pedido: cancela las orders sin pagar, para que un enlace viejo no permita pagar dos veces.
 *  "none" = quedó libre · "exists" = hay un pago acreditado o en curso (no ofrecer otro) · "unknown" = no se pudo comprobar o cancelar.
 */
export async function releaseWalletOrders(reference: string, config: WalletApi | null = walletConfig()): Promise<"none" | "exists" | "unknown"> {
  if (!config) return "unknown";
  try {
    const live = (await searchWalletPayments(reference, config)).filter((p) => p.status !== "canceled" && p.status !== "failed" && p.status !== "expired");
    const unpaid = (p: WalletPayment) => p.status === "created" || (p.status === "action_required" && p.detail === "waiting_payment");
    if (!live.every(unpaid)) return "exists";
    for (const p of live) if (!(await call(`/v1/orders/${encodeURIComponent(p.id)}/cancel`, config, true)).ok) return "unknown";
    return "none";
  } catch {
    return "unknown";
  }
}

/** Crea la order de Checkout Pro y devuelve su enlace. null si algo no coincide: nunca se redirige sin la restricción de medios confirmada. */
export async function walletCheckout(reference: string, minor: number, config: WalletApi | null = walletConfig()) {
  if (!config || !Number.isSafeInteger(minor) || minor <= 0) return null;
  const headers = { Authorization: "Bearer " + config.token, "Content-Type": "application/json" };
  const signal = AbortSignal.timeout(8500);
  const result = await fetch(API + "/v1/payment_methods", { headers, signal, cache: "no-store" });
  if (!result.ok) return null;
  const methods: { payment_type_id: string }[] = await result.json();
  if (!Array.isArray(methods) || !methods.length || methods.some((m) => !m?.payment_type_id)) return null;
  const excluded = new Set(["credit_card", "debit_card", "prepaid_card", "ticket", "atm", "bank_transfer", "digital_currency", "consumer_credits"]);
  // En la API de Orders las billeteras se excluyen con «wallet».
  for (const m of methods) if (m.payment_type_id !== "account_money") excluded.add(m.payment_type_id === "digital_wallet" ? "wallet" : m.payment_type_id);
  const back = config.origin + "/carrito/consulta/" + encodeURIComponent(reference);
  const amount = (minor / 100).toFixed(2);
  const res = await fetch(API + "/v1/orders", {
    method: "POST", headers: { ...headers, "X-Idempotency-Key": randomUUID() }, signal, cache: "no-store",
    body: JSON.stringify({
      type: "online", processing_mode: "manual", capture_mode: "automatic_async", total_amount: amount, external_reference: reference, expiration_time: "PT30M",
      items: [{ external_code: reference, title: "Vasconcelo TCG · Pedido " + reference, quantity: 1, unit_price: amount }],
      config: {
        online: { success_url: back + "?mp=regreso", pending_url: back + "?mp=regreso", failure_url: back + "?mp=fallo", auto_return: "approved" },
        payment_method: { max_installments: 1, not_allowed_types: [...excluded] },
      },
    }),
  });
  if (!res.ok) {
    console.error("[mercadopago] no se pudo crear la order: " + res.status); // sin datos del pedido
    return null;
  }
  const data = await res.json();
  const types = data.config?.payment_method?.not_allowed_types;
  if (!Array.isArray(types) || [...excluded].some((t) => !types.includes(t))) return null;
  const link = new URL(data.checkout_url);
  return link.origin === "https://www.mercadopago.com.ar" && !link.username && !link.password ? link.href : null;
}
