// Server only. A browser return never proves that funds have cleared.
export function walletConfig() {
  const token = process.env.MP_ACCESS_TOKEN?.trim();
  const site = process.env.MP_SITE_URL?.trim();
  if (!token || !site || process.env.MP_WALLET_ENABLED !== "true") return null;
  try {
    const url = new URL(site);
    if (url.protocol === "https:" && !url.username && !url.password) return { token, origin: url.origin };
  } catch { /* disabled until configured */ }
  return null;
}

export async function walletCheckout(reference: string, minor: number, config = walletConfig()) {
  if (!config || !Number.isSafeInteger(minor) || minor <= 0) return null;
  const headers = { Authorization: "Bearer " + config.token, "Content-Type": "application/json" };
  const signal = AbortSignal.timeout(8500);
  const base = "https://api.mercadopago.com";
  const result = await fetch(base + "/v1/payment_methods", { headers, signal, cache: "no-store" });
  if (!result.ok) return null;
  const methods: { payment_type_id: string }[] = await result.json();
  if (!Array.isArray(methods) || !methods.length || methods.some(m => !m?.payment_type_id)) return null;
  const excluded = new Set(["credit_card", "debit_card", "prepaid_card", "ticket", "atm", "bank_transfer", "digital_currency", "consumer_credits"]);
  for (const m of methods) if (m.payment_type_id !== "account_money") excluded.add(m.payment_type_id);
  const back = config.origin + "/carrito/consulta/" + encodeURIComponent(reference);
  const now = Date.now();
  const pref = await fetch(base + "/checkout/preferences", {
    method: "POST", headers, signal, cache: "no-store",
    body: JSON.stringify({
      external_reference: reference,
      items: [{ id: reference, title: "Vasconcelo TCG · Pedido " + reference, quantity: 1, currency_id: "ARS", unit_price: minor / 100 }],
      expires: true, expiration_date_from: new Date(now).toISOString(), expiration_date_to: new Date(now + 1800000).toISOString(),
      back_urls: { success: back + "?mp=regreso", pending: back + "?mp=regreso", failure: back + "?mp=fallo" },
      auto_return: "approved",
      payment_methods: { installments: 1, excluded_payment_types: Array.from(excluded, id => ({ id })) }
    })
  });
  if (!pref.ok) return null;
  const data = await pref.json();
  const types = data.payment_methods?.excluded_payment_types;
  if (!Array.isArray(types) || [...excluded].some(id => !types.some(t => t.id === id))) return null;
  const link = new URL(data.init_point);
  return link.origin === "https://www.mercadopago.com.ar" && !link.username && !link.password ? link.href : null;
}
