"use client";

import { MoneyField } from "@/components/money-field";
import Link from "next/link";
import { AdminCustomerPicker, type CustomerSelection } from "./admin-customer-picker";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { newKey, parseMoney } from "./admin-form";
import { formatRate, parseRateInput, parseUsdInput, toRate10k } from "@/features/fx/convert";

type Item = { id: number; title: string; available: number };
const input = "block min-h-11 w-full rounded border border-ink/40 bg-white px-2";

export function ImportCustomerSale({ purchaseId, items, defaultRate10k, stockSource }: { stockSource?: { shipmentId: string | null; productId: string }; purchaseId: string; items: Item[]; defaultRate10k: number | null }) {
  const router = useRouter();
  const group = useId();
  const operation = useRef(newKey());
  const signature = useRef("");
  const [customer, setCustomer] = useState<CustomerSelection>({});
  const [contact, setContact] = useState("");
  const [kind, setKind] = useState<"reservation" | "sale">("reservation");
  const [currency, setCurrency] = useState<"ARS" | "USD">("ARS");
  const [rateText, setRateText] = useState(defaultRate10k ? formatRate(defaultRate10k) : "");
  const [selected, setSelected] = useState<Record<number, { quantity: string; price: string }>>(stockSource && items.length ? { [items[0].id]: {quantity:"1", price:""} } : {});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const chosen = items.filter((item) => selected[item.id]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !chosen.length) return;
    const usdRate10k = currency === "USD" ? toRate10k(parseRateInput(rateText)) : null;
    if (currency === "USD" && !usdRate10k) { setError("Ingresá una cotización válida en pesos por dólar."); return; }
    const parsePrice = currency === "USD" ? parseUsdInput : parseMoney;
    const lines = chosen.map((item) => ({
      itemId: item.id, quantity: Number(selected[item.id].quantity), unitPriceMinor: parsePrice(selected[item.id].price),
    }));
    const clientContact = contact.trim() || [customer.customer?.name, customer.customer?.phone].filter(Boolean).join(" · ");
    const payload = { action: "customer_sale", purchaseId, stockSource, kind, customerContact: clientContact, ...(customer.customerId ? { customerId: customer.customerId } : customer.customer?.name?.trim() ? { customer: customer.customer } : {}), items: lines, usdRate10k: usdRate10k ?? undefined };
    const nextSignature = JSON.stringify(payload); if (signature.current !== nextSignature) { signature.current = nextSignature; operation.current = newKey(); }
    if (lines.some((line) => !line.unitPriceMinor)) {
      setError("Ingresá un precio por unidad en cada producto seleccionado.");
      return;
    }
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const res = await fetch("/api/admin/compras", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, idempotencyKey: operation.current }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo guardar la operación."); return; }
      setSaved(data.id);
      setSelected({});
      setContact("");
      setCustomer({});
      operation.current = newKey();
      router.refresh();
    } catch { setError("Se cortó la conexión. Podés reintentar con los mismos datos."); }
    finally { setBusy(false); }
  }

  return <details className="rounded-lg border border-ink/15 p-3">
    <summary className="cursor-pointer font-semibold">{stockSource ? "Prevender o reservar" : "Reservar o vender antes de que llegue"}</summary>
    <form className="mt-3 space-y-3" onSubmit={submit}>
      <p className="text-sm">Asigná las unidades al cliente con el precio acordado. Quedan apartadas de la mercadería libre y se gestionan desde Ventas.</p>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block max-w-md text-sm font-semibold">Operación
          <select className={input} value={kind} onChange={(event) => setKind(event.target.value === "sale" ? "sale" : "reservation")}>
            <option value="reservation">Reservar para un cliente</option>
            <option value="sale">Registrar venta pendiente de entrega</option>
          </select>
        </label>
        <AdminCustomerPicker value={customer} onChange={setCustomer} />
        <label className="text-sm font-semibold">Referencia de contacto adicional (opcional)
          <input className={input} value={contact} onChange={(e) => setContact(e.target.value)} maxLength={150} />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-sm font-semibold">Moneda de la venta
            <select className={input} value={currency} onChange={(event) => {
              setCurrency(event.target.value === "USD" ? "USD" : "ARS");
              setSelected((current) => Object.fromEntries(Object.entries(current).map(([id, line]) => [id, { ...line, price: "" }])));
            }}>
              <option value="ARS">Pesos (ARS)</option><option value="USD">Dólares (USD)</option>
            </select>
          </label>
          {currency === "USD" && <label className="text-sm font-semibold">Cotización (ARS por USD)
            <MoneyField currency="ARS"><input className={input} inputMode="decimal" required value={rateText} onChange={(event) => setRateText(event.target.value)} /></MoneyField>
          </label>}
        </div>
        {items.map((item) => {
          const draft = selected[item.id];
          return <div key={item.id} className="rounded border border-ink/15 p-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(draft)} onChange={(e) => {
              const checked = e.target.checked;
              setSelected((current) => {
                if (checked) return { ...current, [item.id]: { quantity: "1", price: "" } };
                const next = { ...current }; delete next[item.id]; return next;
              });
            }} />{item.title} · {item.available} libres</label>
            {draft && <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="text-xs" htmlFor={`${group}-qty-${item.id}`}>Cantidad
                <input id={`${group}-qty-${item.id}`} className={input} type="number" min={1} max={item.available} required value={draft.quantity}
                  onChange={(e) => setSelected({ ...selected, [item.id]: { ...draft, quantity: e.target.value } })} />
              </label>
              <label className="text-xs" htmlFor={`${group}-price-${item.id}`}>Precio por unidad ({currency})
                <MoneyField currency={currency}><input id={`${group}-price-${item.id}`} className={input} inputMode="decimal" required value={draft.price}
                  onChange={(e) => setSelected({ ...selected, [item.id]: { ...draft, price: e.target.value } })} /></MoneyField>
              </label>
            </div>}
          </div>;
        })}
      </fieldset>
      <button disabled={!chosen.length || busy} className="min-h-11 rounded bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : kind === "reservation" ? "Guardar reserva" : "Registrar venta"}</button>
      {error && <p role="alert" className="text-sm text-vermilion">{error}</p>}
      {saved && <p role="status" className="text-sm">Unidades apartadas. <Link href={`/admin/ventas/${saved}`} className="underline">Ver {saved}</Link></p>}
    </form>
  </details>;
}
