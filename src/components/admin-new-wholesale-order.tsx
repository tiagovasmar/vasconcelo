"use client";

import { tierFor, type Tier } from "@/features/mayorista/calc";
import { formatUSD } from "@/features/fx/convert";
import { MoneyField } from "@/components/money-field";
import { AdminCustomerPicker, type CustomerSelection } from "./admin-customer-picker";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { newKey, parseMoney } from "./admin-form";

type Product = { id: string; title: string; sku: string; tiers: Tier[] };
const decimal = (minor: number) => (minor / 100).toFixed(2).replace(".", ",");
const input = "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-ink/40 bg-white px-3 text-base";
const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function NewWholesaleOrder({ products, rate }: { products: Product[]; rate: string }) {
  const router = useRouter();
  const [customer, setCustomer] = useState<CustomerSelection>({});
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Array<{ product: Product; quantity: string; manual?: string }>>([]);
  const [agreed, setAgreed] = useState<string | null>(null);
  const priced = lines.map(line => {
    const tier = tierFor(line.product.tiers, Number(line.quantity));
    const unit = line.manual === undefined ? tier?.unitPriceUsdMinor ?? null : parseMoney(line.manual);
    return { ...line, tier, unit, subtotal: unit && Number(line.quantity) > 0 ? unit * Number(line.quantity) : null };
  });
  const complete = priced.length > 0 && priced.every(l => l.subtotal !== null);
  const sum = priced.reduce((n,l) => n + (l.subtotal ?? 0), 0);
  function changePrice(id: string, manual?: string) {
    setLines(current => current.map(l => l.product.id === id ? {...l, manual} : l));
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  const matches = terms.length ? products.filter((p) => !lines.some((l) => l.product.id === p.id) && terms.every((term) => normalize(`${p.title} ${p.sku}`).includes(term))).slice(0, 8) : [];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const amountUsdMinor = parseMoney(field("amount"));
    const rateMinor = parseMoney(field("rate"));
    if ((field("amount") && !amountUsdMinor) || (field("rate") && !rateMinor)) return setError("Revisá el importe en USD y la cotización.");
    if (!lines.length || lines.some((line) => !/^\d{1,3}$/.test(line.quantity) || Number(line.quantity) === 0)) return setError("Agregá productos con cantidades de 1 a 999.");
    if (priced.some(l => l.manual !== undefined && (!l.unit || l.unit > 100_000_000))) return setError("Revisá los precios unitarios en USD.");
    const data = { ...customer, contactName: customer.customer?.name ?? "", contactPhone: customer.customer?.phone || null, note: field("note") || null, amountUsdMinor, rateMinor, lines: priced.map(l => ({ productId: l.product.id, quantity: Number(l.quantity), unitPriceUsdMinor: l.unit })) };
    const payload = JSON.stringify(data);
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: newKey() };
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/pedidos/mayoristas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...data, idempotencyKey: attempt.current.key }) });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "No se pudo guardar el pedido.");
        pending.current = false;
        setBusy(false);
        return;
      }
      router.push(`/admin/pedidos/${result.reference}`);
    } catch {
      setError("No se pudo confirmar el guardado. Volvé a intentar con los mismos datos.");
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-5" aria-label="Cargar pedido mayorista">
      <fieldset disabled={busy} className="grid min-w-0 gap-4 rounded-xl border border-ink/15 bg-white p-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><AdminCustomerPicker value={customer} onChange={setCustomer} /></div>
        <div>
          <label className="text-sm font-semibold">Total acordado en USD (opcional)<MoneyField currency="USD"><input name="amount" inputMode="decimal" className={input} value={agreed ?? (complete ? decimal(sum) : "")} onChange={e=>setAgreed(e.target.value)} /></MoneyField></label>
          {agreed !== null ? <button type="button" className="min-h-10 text-sm font-semibold underline" onClick={()=>setAgreed(null)}>Total manual · Volver al automático</button> :
            <p className="mt-1 text-xs">Se calcula por producto según la cantidad. Podés editarlo.</p>}
        </div>
        <label className="text-sm font-semibold">Cotización (ARS por USD)<MoneyField currency="ARS"><input name="rate" inputMode="decimal" defaultValue={rate} className={input} /></MoneyField></label>
        <div className="sm:col-span-2">
          <label className="block text-sm font-semibold">Buscar producto por nombre o SKU<input type="search" className={input} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          {terms.length > 0 && <ul className="mt-2 divide-y divide-ink/10 rounded-md border border-ink/15">
            {matches.map((p) => <li key={p.id}><button type="button" className="min-h-11 w-full px-3 text-left text-sm hover:bg-paper-2" onClick={() => { setLines((current) => [...current, { product: p, quantity: "1" }]); setQuery(""); }}>{p.title} · {p.sku}</button></li>)}
            {!matches.length && <li className="p-3 text-sm">No encontramos productos disponibles para agregar.</li>}
          </ul>}
          <ul className="mt-3 space-y-2">
            {priced.map(({ product, quantity, tier, manual, unit, subtotal }) => <li key={product.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-ink/15 p-3">
              <span className="min-w-0 flex-1 basis-48 text-sm font-semibold">{product.title}</span>
              <label className="w-24 text-xs font-semibold">Cantidad<input type="number" min={1} max={999} required value={quantity} className={input} onChange={(e) => {
                const next = e.target.value;
                setLines((current) => current.map((line) => line.product.id === product.id ? { ...line, quantity: next } : line));
              }} /></label>
              <div className="w-36">
                <label className="text-xs font-semibold">Precio unitario (USD)
                  <input inputMode="decimal" placeholder="A cotizar" className={input} value={manual ?? (unit ? decimal(unit) : "")} onChange={e=>changePrice(product.id,e.target.value)} />
                </label>
                {manual !== undefined ? <button type="button" className="min-h-9 text-xs font-semibold underline" onClick={()=>changePrice(product.id)}>Volver al automático</button> :
                  <small>{tier ? "Automático · "+tier.minQty+"+ u." : "Sin precio para esta cantidad"}</small>}
              </div>
              <strong className="min-w-24 text-right text-sm">{subtotal ? formatUSD(subtotal) : "A cotizar"}</strong>
              <button type="button" className="min-h-11 px-2 text-sm underline" aria-label={`Quitar ${product.title}`} onClick={() => setLines((current) => current.filter((line) => line.product.id !== product.id))}>Quitar</button>
            </li>)}
          </ul>
        </div>
        {priced.length > 0 && <p aria-live="polite" className="rounded-lg bg-paper p-3 text-sm sm:col-span-2">
          {complete ? <>Suma de productos <b>{formatUSD(sum)}</b></> : "Faltan precios. Completalos o dejá el total pendiente."}
          {agreed !== null && <b> · {agreed ? "Total manual " + (parseMoney(agreed) ? formatUSD(parseMoney(agreed)!) : "a revisar") : "Total pendiente"}</b>}
        </p>}
        <label className="text-sm font-semibold sm:col-span-2">Nota interna (opcional)<textarea name="note" maxLength={500} rows={2} className={`${input} py-2`} /></label>
        <button className="min-h-11 justify-self-start rounded-md bg-ink px-4 text-sm font-semibold text-paper">{busy ? "Guardando…" : "Crear pedido"}</button>
      </fieldset>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">{error}</p>}
    </form>
  );
}
