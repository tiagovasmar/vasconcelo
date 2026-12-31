"use client";

import { MoneyField } from "@/components/money-field";
import { allocateSaleTotal } from "@/features/sales/final-total";
import Link from "next/link";
import { AdminCustomerPicker, type CustomerSelection } from "./admin-customer-picker";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { paymentMethods } from "@/content/checkout-options";
import { todayYmd } from "./admin-form";
import { refreshAdminNotifications } from "./admin-notifications";
import { parseMoney } from "@/lib/money-input";
import { formatARS } from "@/lib/format";
import { formatRate, formatUSD, parseRateInput, parseUsdInput, toRate10k, usdToArsExactMinor } from "@/features/fx/convert";
import type { SalePreview } from "@/features/sales/service";

export type SaleProduct = { id: string; sku: string; title: string; language: string; stock: number | null; priceMinor: number | null; low: boolean; orderOnly: boolean; /** Unidades por pack (accesorios): el stock se cuenta en packs. */ packSize?: number | null; /** Single publicado que todavía no llegó. */ incoming?: boolean; /** Unidades del stock propio que vienen en camino y todavía no son de nadie. */ incomingUnits?: number };
type Line = { productId: string; quantity: string; price: string; /** Descuento TOTAL de la línea en pesos (de la consulta: ya calculado; la venta no vuelve a aplicar promociones). */ discount: string; /** Descuento y cantidad de origen (consulta) para ajustar el descuento en proporción si se cambia la cantidad. */ origin?: { discount: number; quantity: number }; touched?: boolean; /** En una venta en camino, de dónde sale primero esta línea cuando hay de los dos lados. */ from?: "stock" | "camino" };
/** Consulta que se está convirtiendo en venta: la venta, el descuento de stock y el vínculo se guardan juntos. Las líneas vienen precargadas y se pueden editar. */
export type InquiryPrefill = { id: string; customerId?: string | null; name: string; payment: string; lines: Array<{ productId: string; quantity: number; unitPriceMinor: number; discountMinor?: number }> };

const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const newKey = () => crypto.randomUUID().replace(/-/g, "");
const inputCls = "block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base outline-none focus:border-emerald focus:ring-2 focus:ring-emerald/30 aria-[invalid=true]:border-vermilion";
const labelCls = "block text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70";
const pesos = (s: string) => (/^\d{1,9}$/.test(s.trim()) ? Number(s.trim()) : null);

/**
 * Registro de una venta manual en tres pasos: armar → revisar el resumen y el stock resultante (lo calcula el servidor) → confirmar.
 * Confirmar usa una clave de operación fija para esa venta: un doble clic o un reintento tras un corte devuelven la misma venta en lugar de registrar otra.
 */
export function AdminSaleForm({ products, inquiry, defaultRate10k }: { products: SaleProduct[]; inquiry?: InquiryPrefill; defaultRate10k?: number | null }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>(() => (inquiry?.lines ?? []).map((l) => ({ productId: l.productId, quantity: String(l.quantity), price: String(Math.round(l.unitPriceMinor / 100)), discount: String(Math.round((l.discountMinor ?? 0) / 100)), origin: { discount: l.discountMinor ?? 0, quantity: l.quantity } })));
  const [customer, setCustomer] = useState<CustomerSelection>(inquiry ? { customerId: inquiry.customerId ?? undefined, customer: { name: inquiry.name } } : {});
  const [payment, setPayment] = useState<string>(inquiry?.payment ?? "");
  const [soldOn, setSoldOn] = useState(todayYmd);
  const [scheduled, setScheduled] = useState(false);
  const [contact, setContact] = useState("");
  const [origin, setOrigin] = useState<"stock" | "camino" | null>(null);
  const [received, setReceived] = useState("");
  const [installments, setInstallments] = useState("");
  const [currency, setCurrency] = useState<"ARS" | "USD">("ARS");
  const [rateText, setRateText] = useState("");
  const isUsd = currency === "USD";
  const usdRate10k = isUsd ? (rateText.trim() ? toRate10k(parseRateInput(rateText)) : defaultRate10k ?? null) : null;
  const money = isUsd ? formatUSD : formatARS;
  const currencyLabel = isUsd ? "USD" : "$";
  const inputMode = isUsd ? "decimal" : "numeric";
  const moneyInput = (value: string) => isUsd ? value.replace(/[^\d.,]/g, "").slice(0, 14) : value.replace(/\D/g, "").slice(0, 9);
  const parseAmount = (value: string) => {
    if (isUsd) return /^0+(?:[.,]0{1,2})?$/.test(value.trim()) ? 0 : parseUsdInput(value);
    const amount = pesos(value);
    return amount === null ? null : amount * 100;
  };
  const options = inquiry ? paymentMethods : [
    { id: "efectivo", label: "Efectivo" },
    { id: "transferencia", label: "Transferencia" },
    { id: "tarjeta", label: "Tarjeta · un pago" },
    { id: "tarjeta-cuotas", label: "Tarjeta · cuotas" },
  ];
  // Unidades en camino: se apartan en la compra, sin tocar el stock, y se cobran al entregar. Se elige solo si un producto no tiene stock y viene en camino.
  const canTransit = !inquiry && lines.some((l) => products.find((p) => p.id === l.productId)?.incomingUnits);
  const transit = canTransit && (origin ? origin === "camino" : lines.some((l) => { const p = products.find((x) => x.id === l.productId); return Boolean(p?.incomingUnits) && !p?.stock; }));
  /** Reparto de una línea entre el stock y lo que viene en camino. Lo que no alcanza de un lado se completa con el otro. */
  const sourcesOf = (l: Line, quantity: number) => {
    const p = products.find((x) => x.id === l.productId);
    const incoming = p?.incomingUnits ?? 0, inStock = Math.max(0, p?.stock ?? 0);
    const from = l.from ?? (incoming ? "camino" : "stock");
    return { incoming, inStock, from, fromStock: from === "stock" ? Math.min(quantity, inStock) : Math.min(inStock, Math.max(0, quantity - incoming)) };
  };
  const mixed = transit && lines.some((l) => sourcesOf(l, Number(l.quantity) || 0).fromStock > 0);
  const externalCard = !inquiry && !scheduled && !transit && payment.startsWith("tarjeta");
  const receivedMinor = externalCard ? (isUsd ? parseAmount(received) : parseMoney(received)) : null;
  const [note, setNote] = useState("");
  const [q, setQ] = useState("");
  const [step, setStep] = useState<"armar" | "revisar" | "hecho">("armar");
  const [preview, setPreview] = useState<SalePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ id: string; replayed: boolean; total: number; totalUsd: number | null; transit?: boolean; mixed?: boolean } | null>(null);
  const key = useRef(newKey());
  const submitting = useRef(false);
  const scaledDiscount = (x: (typeof lines)[number], n:number) => x.origin && x.origin.discount > 0 && !x.touched && n >= 1 ? String(Math.min(Math.round((x.origin.discount * n) / x.origin.quantity / 100), (pesos(x.price) ?? 0) * n)) : x.discount;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const matches = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return products.filter((p) => !(inquiry && p.id.startsWith("interno-")) && !lines.some((l) => l.productId === p.id) && terms.every((t) => norm(`${p.title} ${p.sku} ${p.id}`).includes(t))).sort((a,b)=>Number((b.stock ?? 0)>0)-Number((a.stock ?? 0)>0)).slice(0, 8);
  }, [q, products, lines, inquiry]);

  const original = lines.map((l) => ({ ...l, qty: /^\d{1,3}$/.test(l.quantity.trim()) ? Number(l.quantity.trim()) : null, unit: parseAmount(l.price), off: transit ? 0 : parseAmount(l.discount || "0") }));
  const finalMode = agreed !== null && !transit;
  const basis = original.map(l => {
    const price = byId.get(l.productId)?.priceMinor ?? 0;
    return { quantity: l.qty ?? 0, listMinor: isUsd ? (usdRate10k ? Math.round(price * 10000 / usdRate10k) : 0) : Math.round(price / 100) * 100 };
  });
  const allocated = finalMode ? allocateSaleTotal(basis, parseAmount(agreed) ?? 0, isUsd ? 1 : 100) : null;
  const parsed = original.map((l,i) => finalMode ? { ...l, ...(allocated?.[i] ?? { unit: null, off: null }) } : l);
  const total = parsed.reduce((n, l) => n + (l.qty && l.unit && l.off !== null ? l.qty * l.unit - l.off : 0), 0);
  const discountOk = (l: (typeof parsed)[number]) => l.off !== null && (!l.qty || !l.unit || l.off <= l.qty * l.unit);
  const formOk = parsed.length > 0 && parsed.every((l) => l.qty && l.qty >= 1 && l.unit && discountOk(l)) && (transit || scheduled || Boolean(payment));
  const contactText = () => contact.trim() || [customer.customer?.name, customer.customer?.phone].filter(Boolean).join(" · ");
  const body = () => ({ ...(customer.customerId ? { customerId: customer.customerId } : customer.customer?.name?.trim() ? { customer: customer.customer } : {}), items: parsed.map((l) => ({ productId: l.productId, quantity: l.qty, unitPriceMinor: l.unit, discountMinor: l.off })), usdRate10k: usdRate10k ?? undefined, paymentMethod: scheduled ? "pendiente" : payment, ...(scheduled ? { scheduledFor: soldOn, customerContact: contactText() || undefined } : !inquiry ? { soldOn } : {}), ...(externalCard && receivedMinor !== null ? { receivedMinor } : {}), ...(!scheduled && payment === "tarjeta-cuotas" ? { installments: Number(installments) } : {}), note: note.trim() || undefined, ...(inquiry ? { inquiryId: inquiry.id } : {}), idempotencyKey: key.current });

  // Cualquier cambio de contenido es una venta distinta: clave de operación nueva (así no se confunde con un reintento de la anterior).
  const change = (fn: () => void) => { fn(); setError(""); setPreview(null); setStep("armar"); key.current = newKey(); };
  const add = (p: SaleProduct) => change(() => { if (finalMode) setAgreed(""); setLines((ls) => [...ls, { productId: p.id, quantity: "1", price: !isUsd && p.priceMinor ? String(p.priceMinor / 100) : "", discount: "0" }]); setQ(""); });

  async function call(url: string) {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body()) });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }

  async function review() {
    if (isUsd && !usdRate10k) { setError("Ingresá una cotización válida en pesos por dólar."); return; }
    if (finalMode && !allocated) { setError("Revisá las cantidades e ingresá un total final positivo."); return; }
    if (!formOk) { setError(parsed.length === 0 ? "Elegí al menos un producto." : !scheduled && !payment ? "Elegí el método de pago." : "Revisá la cantidad, el precio y el descuento de cada producto."); return; }
    if (!inquiry && !soldOn) { setError("Elegí la fecha de la venta."); return; }
    if (externalCard && (receivedMinor === null || receivedMinor > total)) { setError("Ingresá un importe neto recibido válido, hasta el total de la venta."); return; }
    if (!scheduled && payment === "tarjeta-cuotas" && (!/^\d+$/.test(installments) || Number(installments) < 2 || Number(installments) > 48)) { setError("Ingresá entre 2 y 48 cuotas."); return; }
    setBusy(true); setError("");
    try {
      const { res, data } = await call("/api/admin/ventas/previsualizar");
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo preparar el resumen."); return; }
      setPreview(data.preview);
      setStep("revisar");
    } catch { setError("No hay conexión con el servidor. No se registró nada."); } finally { setBusy(false); }
  }

  async function sellTransit() {
    if (submitting.current) return;
    if (isUsd && !usdRate10k) { setError("Ingresá una cotización válida en pesos por dólar."); return; }
    if (!formOk) { setError(parsed.length === 0 ? "Elegí al menos un producto." : "Revisá la cantidad y el precio de cada producto."); return; }
    const missing = parsed.find((l) => { const s = sourcesOf(l, l.qty!); return l.qty! > s.incoming + s.inStock; });
    if (missing) { const s = sourcesOf(missing, missing.qty!); setError(`De «${byId.get(missing.productId)!.title}» hay ${s.inStock} en tu stock y ${s.incoming} en camino.`); return; }
    if (parsed.every((l) => sourcesOf(l, l.qty!).fromStock === l.qty)) { setError("Todo sale de tu stock: elegí «De mi stock» arriba para registrar la venta."); return; }
    if (contactText().length < 2) { setError("Ingresá el nombre o contacto del cliente."); return; }
    submitting.current = true; setBusy(true); setError("");
    try {
      const { customerId, customer: person } = customer;
      const res = await fetch("/api/admin/compras", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: "incoming_sale", ...(customerId ? { customerId } : person?.name?.trim() ? { customer: person } : {}), customerContact: contactText(),
        items: parsed.map((l) => { const { fromStock } = sourcesOf(l, l.qty!); return { productId: l.productId, quantity: l.qty, ...(fromStock ? { fromStock } : {}), unitPriceMinor: l.unit }; }), usdRate10k: usdRate10k ?? undefined, note: note.trim() || undefined, idempotencyKey: key.current }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo anotar la venta."); return; }
      setDone({ id: data.id, replayed: Boolean(data.replayed), total: isUsd ? usdToArsExactMinor(total, usdRate10k!) : total, totalUsd: isUsd ? total : null, transit: true, mixed });
      setStep("hecho");
      router.refresh();
    } catch { setError("Se cortó la conexión. Tocá el botón otra vez: si ya estaba guardada, no se duplica."); } finally { submitting.current = false; setBusy(false); }
  }

  async function confirm() {
    if (submitting.current) return; // un segundo clic mientras la primera operación sigue en curso no hace nada
    submitting.current = true; setBusy(true); setError("");
    try {
      const { res, data } = await call("/api/admin/ventas");
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo registrar la venta."); if (res.status === 409) setStep("armar"); return; }
      refreshAdminNotifications();
      // Desde una consulta, el resultado se ve en la propia consulta (queda «Convertida en venta», con la venta vigente y el historial).
      if (inquiry) { router.push(`/admin/consultas/${encodeURIComponent(inquiry.id)}?venta=${data.replayed ? "repetida" : "ok"}`); return; }
      setDone({ id: data.sale.id, replayed: Boolean(data.replayed), total: data.sale.totalMinor, totalUsd: data.sale.totalUsdMinor ?? null });
      setStep("hecho");
      router.refresh();
    } catch { setError("Se cortó la conexión. No sabemos si la venta se guardó: tocá «Confirmar venta» otra vez (si ya estaba guardada no se duplica) o revisá la lista de ventas."); } finally { submitting.current = false; setBusy(false); }
  }

  function reset() {
    setCustomer({}); setAgreed(null); setLines([]); setPayment(""); setSoldOn(todayYmd()); setScheduled(false); setContact(""); setOrigin(null); setReceived(""); setInstallments(""); setNote(""); setQ(""); setPreview(null); setDone(null); setError(""); setStep("armar"); setCurrency("ARS"); setRateText(""); key.current = newKey();
  }

  if (step === "hecho" && done) {
    return (
      <div className="rounded-xl border border-emerald/40 bg-emerald/10 p-5" role="status" data-testid="venta-registrada">
        <p className="text-lg font-semibold">{done.transit ? "Venta en camino anotada" : scheduled ? "Entrega agendada" : done.replayed ? "Esa venta ya estaba registrada" : "Venta registrada"}: {done.id}</p>
        <p className="mt-1 text-sm">Total {done.totalUsd === null ? formatARS(done.total) : `${formatUSD(done.totalUsd)} · ${formatARS(done.total)}`}. {done.mixed ? "Lo de tu stock ya se descontó y lo que viene en camino quedó apartado en la compra. Cuando llegue, confirmá la entrega y el cobro en Reservas, más abajo." : done.transit ? "Las unidades quedaron apartadas en la compra; tu stock no cambió. Cuando lleguen, confirmá la entrega y el cobro en Reservas, más abajo." : <>El stock ya se descontó{done.replayed ? " (una sola vez)" : ""} y quedó en el historial de movimientos.</>}{!done.transit && scheduled ? " Confirmá el cobro en Entregas agendadas cuando concretes la venta." : ""}{inquiry ? " La consulta quedó como «Convertida en venta»." : ""}</p>
        {/* Acceso directo (A4, Marketing y contenido): historia «VENDIDO» con los productos de esta venta (opcional; no publica nada). */}
        {!done.transit && lines.length > 0 && <p className="mt-2 text-sm"><Link href={`/admin/marketing/historias?productos=${encodeURIComponent([...new Set(lines.map((l) => l.productId))].join(","))}&plantilla=estado`} className="font-semibold underline underline-offset-4" data-testid="atajo-historia-vendido">Crear historia «VENDIDO»</Link></p>}
        {inquiry ? (
          <p className="mt-3"><Link href={`/admin/consultas/${inquiry.id}`} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald" data-testid="volver-consulta">Volver a la consulta {inquiry.id}</Link></p>
        ) : (
          <button type="button" onClick={reset} className="mt-3 min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald" data-testid="nueva-venta">Registrar otra venta</button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="form-venta">

      {step === "armar" && (
        <>
          <div>
            <label htmlFor="venta-buscar" className={labelCls}>Buscar producto</label>
            <input id="venta-buscar" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="Nombre, #código, colección o SKU" className={`${inputCls} mt-1`} />
            {q.trim() && (
              <ul className="mt-2 divide-y divide-ink/10 rounded-lg border border-ink/15 bg-white" aria-label="Resultados" data-testid="venta-resultados">
                {matches.length === 0 && <li className="px-3 py-3 text-sm text-ink/70">Ningún producto coincide (o ya está en la venta).</li>}
                {matches.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => add(p)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-gold/30" data-testid={`agregar-venta-${p.id}`}>
                      <span className="min-w-0"><b className="block truncate">{p.title}</b><span className="font-mono text-xs text-ink/60">{p.sku}</span></span>
                      <span className="shrink-0 text-xs text-ink/70">{p.stock === null ? "stock pendiente" : `${p.packSize ? "packs" : "stock"} ${p.stock}`}{p.low ? " · bajo" : ""}{p.incoming ? " · todavía no llegó" : ""}{!inquiry && p.incomingUnits ? <b className="block text-emerald">{p.incomingUnits} en camino</b> : null}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
          {!inquiry && <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm font-semibold"><span className="sr-only">Moneda de la venta</span>
              <select value={currency} onChange={(event) => change(() => {
                const next = event.target.value === "USD" ? "USD" : "ARS";
                setCurrency(next);
                if (finalMode) setAgreed("");
                setReceived("");
                setLines((items) => items.map((line) => ({ ...line, price: "", discount: "0" })));
              })} className={inputCls}>
                <option value="ARS">ARS</option><option value="USD">USD</option>
              </select>
            </label>
            {isUsd && <label className="text-sm font-semibold">Cotización (ARS por USD)
              <MoneyField currency="ARS"><input value={rateText} onChange={(event) => change(() => setRateText(event.target.value))} placeholder={defaultRate10k ? formatRate(defaultRate10k) : "Ingresá la cotización"} className={inputCls} inputMode="decimal" /></MoneyField>
            </label>}
          </div>}
          {canTransit && <div className="flex w-full rounded-xl bg-ink/5 p-1" role="group" aria-label="De dónde sale la mercadería">
            {(["stock", "camino"] as const).map((o) => <button key={o} type="button" aria-pressed={transit === (o === "camino")} className="min-h-11 flex-1 rounded-lg text-sm font-bold aria-pressed:bg-emerald aria-pressed:text-white" onClick={() => change(() => setOrigin(o))}>{o === "stock" ? "De mi stock" : "En camino"}</button>)}
          </div>}
          {!transit && <div className="flex flex-1 rounded-xl bg-ink/5 p-1" role="group" aria-label="Cómo cargar el precio">
            {["Por unidad", "Total final"].map((title,i) => <button key={title} type="button" aria-pressed={finalMode === Boolean(i)} className="min-h-11 flex-1 rounded-lg text-sm font-bold aria-pressed:bg-emerald aria-pressed:text-white" onClick={() => change(() => setAgreed(i ? agreed ?? "" : null))}>{title}</button>)}
          </div>}
          </div>
          {lines.length === 0 ? (
            <p className="rounded-lg border border-dashed border-ink/40 bg-white/60 p-6 text-center text-sm text-ink/70">Todavía no agregaste productos. Buscá uno arriba.</p>
          ) : (
            <ul className="space-y-3" data-testid="venta-lineas">
              {lines.map((l, i) => {
                const p = byId.get(l.productId)!;
                const pr = parsed[i];
                const source = sourcesOf(l, pr.qty ?? 0);
                const limit = transit ? source.incoming + source.inStock : p.stock;
                const over = limit !== null && pr.qty !== null && pr.qty > limit;
                return (
                  <li key={l.productId} className="rounded-lg border border-ink/15 bg-white p-3" data-testid={`venta-linea-${l.productId}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><p className="font-semibold leading-tight">{p.title}</p><p className="text-xs text-ink/65"><span className="font-mono">{p.sku}</span> · {p.stock === null ? "stock pendiente" : `${p.packSize ? "packs disponibles" : "stock actual"} ${p.stock}`}{p.low ? " · stock bajo" : ""}{p.packSize ? ` · pack de ${p.packSize}` : ""}{p.incomingUnits && !inquiry ? ` · ${p.incomingUnits} en camino` : ""}</p></div>
                      <button type="button" onClick={() => change(() => { if (finalMode) setAgreed(""); setLines((ls) => ls.filter((x) => x.productId !== l.productId)); })} className="min-h-11 shrink-0 px-2 text-sm font-semibold underline hover:text-vermilion" aria-label={`Quitar ${p.title} de la venta`}>Quitar</button>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-3 sm:max-w-md">
                      <div>
                        <label htmlFor={`cant-${l.productId}`} className={labelCls}>Cantidad</label>
                        <div className="mt-1 flex items-center rounded-lg border border-ink/30 bg-white">
                          {([-1,1] as const).map(delta => <button key={delta} type="button" aria-label={(delta===1?"Sumar":"Restar")+" una unidad de "+p.title} className={`min-h-11 w-10 shrink-0 text-xl font-bold text-emerald disabled:opacity-30 ${delta===1?"order-last":""}`} disabled={delta===1 ? Number(l.quantity)>=Math.min(999,limit ?? 999) : Number(l.quantity)<=1} onClick={()=>change(()=>{
                            const quantity = Math.max(1,Number(l.quantity)+delta);
                            if(finalMode) setAgreed("");
                            setLines(ls=>ls.map(x=>x.productId!==l.productId?x:{ ...x,quantity:String(quantity),discount: scaledDiscount(x,quantity) }));
                          })}>{delta===1?"+":"−"}</button>)}
                        <input id={`cant-${l.productId}`} inputMode="numeric" autoComplete="off" value={l.quantity} onChange={(e) => change(() => { if (finalMode) setAgreed(""); setLines((ls) => ls.map((x) => {
                          if (x.productId !== l.productId) return x;
                          const quantity = e.target.value.replace(/\D/g, "").slice(0, 3);
                          // Una línea que viene de una consulta ajusta su descuento en proporción a la cantidad (hasta que se edite a mano): se revisa en el resumen.
                          const n = Number(quantity);
                          const scaled = scaledDiscount(x,n);
                          return { ...x, quantity, discount: scaled };
                        })); })} aria-invalid={pr.qty === null || over} className="min-h-11 w-full min-w-0 text-center font-semibold" data-testid={`venta-cantidad-${l.productId}`} /></div>
                      </div>
                      {finalMode ? <div className="self-end pb-2 text-sm font-bold">{allocated ? money(allocated[i].unit * basis[i].quantity - allocated[i].off) : "—"}</div> : <div>
                        <label htmlFor={`precio-${l.productId}`} className={labelCls}>Precio c/u ({currencyLabel})</label>
                        <MoneyField currency={currency}><input id={`precio-${l.productId}`} inputMode={inputMode} autoComplete="off" value={l.price} onChange={(e) => change(() => setLines((ls) => ls.map((x) => (x.productId === l.productId ? { ...x, price: moneyInput(e.target.value) } : x))))} aria-invalid={!pr.unit} className={`${inputCls} mt-1`} data-testid={`venta-precio-${l.productId}`} /></MoneyField>
                      </div>}
                    </div>
                    {!finalMode && !transit && <div className="mt-2 sm:max-w-md">
                      <label htmlFor={`desc-${l.productId}`} className={labelCls}>Descuento de la línea ({currencyLabel}, total)</label>
                      <MoneyField currency={currency}><input id={`desc-${l.productId}`} inputMode={inputMode} autoComplete="off" value={l.discount} onChange={(e) => change(() => setLines((ls) => ls.map((x) => (x.productId === l.productId ? { ...x, discount: moneyInput(e.target.value), touched: true } : x))))} aria-invalid={!discountOk(pr)} className={`${inputCls} mt-1`} data-testid={`venta-descuento-${l.productId}`} /></MoneyField>
                      {l.origin && l.origin.discount > 0 && <p className="mt-1 text-xs text-ink/65">Viene de la consulta (cupones, promociones y/o transferencia): no se vuelve a calcular.</p>}
                      {!discountOk(pr) && <p role="alert" className="mt-1 text-sm font-semibold text-vermilion">El descuento no puede superar el importe de la línea.</p>}
                    </div>}
                    {!finalMode && <p className="mt-1 hidden sm:block text-xs text-ink/65">{p.priceMinor ? `Precio de lista hoy: ${formatARS(p.priceMinor)}. ` : ""}{isUsd ? "Ingresá el precio cobrado en dólares." : "Ingresá el precio en pesos enteros."}{p.packSize ? ` Cada unidad es un pack de ${p.packSize}.` : ""}</p>}
                    {p.incoming && !scheduled && <p className="mt-1 text-xs text-ink/75">Todavía no llegó. {inquiry ? "Al confirmar deja de ofrecerse en la tienda." : "Si la cobrás al entregarla, marcá «Agendar entrega y reservar stock»."}</p>}
                    {transit && !over && pr.qty !== null && <div className="mt-2 text-sm" data-testid={`venta-origen-${l.productId}`}>
                      {source.incoming > 0 && source.inStock > 0 && <div className="mb-1 flex max-w-md rounded-xl bg-ink/5 p-1" role="group" aria-label={`De dónde sale ${p.title}`}>
                        {(["stock", "camino"] as const).map((o) => <button key={o} type="button" aria-pressed={source.from === o} className="min-h-11 flex-1 rounded-lg text-sm font-bold aria-pressed:bg-emerald aria-pressed:text-white" onClick={() => change(() => setLines((ls) => ls.map((x) => x.productId === l.productId ? { ...x, from: o } : x)))}>{o === "stock" ? "Ya la tengo" : "Viene en camino"}</button>)}
                      </div>}
                      <p className="font-semibold text-emerald">{source.fromStock === 0 ? "Viene en camino" : source.fromStock === pr.qty ? "Sale de tu stock" : `${source.fromStock} de tu stock y ${pr.qty - source.fromStock} en camino`}</p>
                    </div>}
                    {over && <p role="alert" className="mt-1 text-sm font-semibold text-vermilion">{transit ? (source.inStock ? `Hay ${source.inStock} en tu stock y ${source.incoming} en camino.` : `Hay ${source.incoming} en camino.`) : `Stock insuficiente: hay ${p.stock}.`}</p>}
                  </li>
                );
              })}
            </ul>
          )}

          {finalMode && <div className="rounded-xl bg-emerald/10 p-3">
            <label htmlFor="venta-final" className="font-bold">Total cobrado ({currency})</label>
            <MoneyField currency={currency}><input className={inputCls} id="venta-final" inputMode={inputMode} value={agreed} placeholder="Importe con descuento incluido" onChange={e => change(() => setAgreed(moneyInput(e.target.value)))} /></MoneyField>
            <p className="mt-1 hidden text-sm sm:block">Reparto por {basis.every(b => b.listMinor > 0) ? "precio de lista" : "cantidad porque falta un precio"}. </p>
            {allocated && basis.every(b=>b.listMinor>0) && <p className="font-bold">Descuento total {money(Math.max(0,basis.reduce((n,b)=>n+b.listMinor*b.quantity,0)-total))}</p>}
          </div>}
          <div className="grid grid-cols-2 gap-2 sm:max-w-xl">
            {!scheduled && !transit && <div>
              <label htmlFor="venta-pago" className={labelCls}>Método de pago</label>
              <select id="venta-pago" value={payment} onChange={(e) => change(() => setPayment(e.target.value))} className={`${inputCls} mt-1`} data-testid="venta-pago">
                <option value="">Elegí un método</option>
                {options.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>}
            {(scheduled || transit) && <div>
              <label htmlFor="venta-contacto" className={labelCls}>Cliente o contacto</label>
              <input id="venta-contacto" maxLength={160} value={contact} onChange={(e) => change(() => setContact(e.target.value))} placeholder="Nombre, teléfono o usuario" className={`${inputCls} mt-1`} />
            </div>}
            {!inquiry && !transit && <div>
              <label htmlFor="venta-fecha" className={labelCls}>{scheduled ? "Fecha acordada de entrega" : "Fecha de venta"}</label>
              <input id="venta-fecha" type="date" value={soldOn} onChange={(e) => change(() => setSoldOn(e.target.value))} className={`${inputCls} mt-1`} />
            </div>}
            {externalCard && <div>
              <label htmlFor="venta-recibido" className={labelCls}>Monto neto recibido ({currencyLabel})</label>
              <MoneyField currency={currency}><input id="venta-recibido" inputMode="decimal" value={received} onChange={(e) => change(() => setReceived(e.target.value))} className={`${inputCls} mt-1`} /></MoneyField>
            </div>}
            {!scheduled && !transit && payment === "tarjeta-cuotas" && <div>
              <label htmlFor="venta-cuotas" className={labelCls}>Cantidad de cuotas</label>
              <input id="venta-cuotas" inputMode="numeric" value={installments} onChange={(e) => change(() => setInstallments(e.target.value))} className={`${inputCls} mt-1`} />
            </div>}

          </div>
          <p className="text-lg font-semibold" data-testid="venta-total-armado">Total: {money(total)}{usdRate10k && total >= 0 ? ` · ${formatARS(usdToArsExactMinor(total, usdRate10k))}` : ""}</p>
          <details open={!!inquiry || scheduled || undefined} className="text-sm">
            <summary className="cursor-pointer py-2 font-semibold">{scheduled && !transit ? "Entrega agendada" : customer.customer?.name || "Cliente, reserva y nota"}</summary>
            <div className="space-y-2">
          <details open={!!inquiry || undefined} className="rounded-lg border border-ink/15 bg-white px-3">
            <summary className="cursor-pointer py-3 text-sm font-semibold">{customer.customer?.name || (customer.customerId ? "Cliente seleccionado" : "Cliente (opcional)")}</summary>
            <AdminCustomerPicker value={customer} onChange={(value) => change(() => setCustomer(value))} />
          </details>
          {!inquiry && !transit && <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={scheduled} onChange={(event) => change(() => setScheduled(event.target.checked))} />
            Agendar entrega y reservar stock
          </label>}
            <div className="sm:col-span-2">
              <label htmlFor="venta-nota" className={labelCls}>Observación (opcional)</label>
              <input id="venta-nota" maxLength={300} value={note} onChange={(e) => change(() => setNote(e.target.value))} autoComplete="off" placeholder={scheduled ? "Ej.: 18 h en la estación de Ramos Mejía" : "Ej.: venta en persona, cliente de Haedo"} className={`${inputCls} mt-1`} data-testid="venta-nota" />
            </div>
            </div>
          </details>
          {transit && <p className="text-sm text-ink/75">{mixed ? "Lo de tu stock se descuenta ahora y queda apartado para este cliente. Lo que viene en camino se aparta en la compra. El cobro se confirma cuando llegue todo y lo entregues." : "Quedan apartadas para este cliente y no tocan tu stock. El cobro se confirma cuando lleguen y las entregues."}</p>}
          {!transit && <p className={scheduled ? "text-xs text-ink/65" : "sr-only"}>{scheduled ? "Al agendar, las unidades se descuentan del stock disponible. Confirmá el cobro cuando entregues." : "El total se calcula con los precios y descuentos que cargues. El stock se descuenta al confirmar la venta."}</p>}
          <button type="button" onClick={transit ? sellTransit : review} disabled={busy} className="w-full min-h-12 rounded-lg bg-emerald px-6 text-base font-semibold text-paper hover:bg-emerald-2 disabled:opacity-50" data-testid="revisar-venta">{busy ? "Preparando…" : transit ? "Anotar venta en camino" : scheduled ? "Revisar entrega" : "Revisar venta"}</button>
        </>
      )}

      {step === "revisar" && preview && (
        <div className="min-w-0 rounded-xl border border-ink/20 bg-white p-4" data-testid="venta-resumen">
          <h3 className="text-lg font-semibold">Resumen: revisá antes de confirmar</h3>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-ink/70"><tr><th scope="col" className="py-1 pr-3">Producto</th><th scope="col" className="py-1 pr-3">Cant.</th><th scope="col" className="py-1 pr-3">Precio c/u</th><th scope="col" className="py-1 pr-3">Descuento</th><th scope="col" className="py-1 pr-3">Subtotal</th><th scope="col" className="py-1">Stock</th></tr></thead>
              <tbody className="divide-y divide-ink/10">
                {preview.lines.map((l) => (
                  <tr key={l.productId} data-testid={`resumen-venta-${l.productId}`}>
                    <td className="py-2 pr-3" data-label="Producto"><b>{l.title}</b><span className="block font-mono text-xs text-ink/60">{l.sku}</span></td>
                    <td className="py-2 pr-3" data-label="Cantidad">{l.quantity}</td>
                    <td className="py-2 pr-3" data-label="Precio c/u">{money(l.unitPriceUsdMinor ?? l.unitPriceMinor)}</td>
                    <td className="py-2 pr-3" data-label="Descuento" data-testid={`resumen-descuento-${l.productId}`}>{l.discountMinor > 0 ? `−${money(l.discountUsdMinor ?? l.discountMinor)}` : "—"}</td>
                    <td className="py-2 pr-3" data-label="Subtotal">{money(l.unitPriceUsdMinor === null ? l.lineTotalMinor : l.quantity * l.unitPriceUsdMinor - (l.discountUsdMinor ?? 0))}</td>
                    <td className="py-2" data-label="Stock">{l.problem ? <span className="font-semibold text-vermilion">{l.problem}</span> : <span data-testid={`stock-resultante-${l.productId}`}>{l.stockNow} → <b>{l.stockAfter}</b></span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="mt-3 grid gap-1 text-sm sm:max-w-md">
            {!scheduled && <div className="flex justify-between"><dt className="text-ink/70">Método de pago</dt><dd className="font-semibold">{options.find((m) => m.id === payment)?.label}</dd></div>}
            {!inquiry && <p>{scheduled ? "Entrega acordada" : "Fecha de venta"} · {soldOn.split("-").reverse().join("/")}</p>}
            {scheduled && contact.trim() && <p>Cliente o contacto · {contact.trim()}</p>}
            {externalCard && receivedMinor !== null && <p>Neto recibido: <b>{money(receivedMinor)}</b>{payment === "tarjeta-cuotas" && ` · ${installments} cuotas`}</p>}
            {usdRate10k && <p>Cotización usada · {formatRate(usdRate10k)} por USD</p>}
            {note.trim() && <div className="flex justify-between gap-3"><dt className="text-ink/70">Observación</dt><dd className="text-right font-semibold">{note.trim()}</dd></div>}
            <div className="flex items-end justify-between border-t border-ink/15 pt-2"><dt className="font-bold">Total</dt><dd className="text-right text-2xl font-extrabold" data-testid="venta-total-resumen">{money(preview.totalUsdMinor ?? preview.totalMinor)}{preview.totalUsdMinor !== null && <span className="block text-sm">{formatARS(preview.totalMinor)}</span>}</dd></div>
          </dl>
          {!preview.ok && <p role="alert" className="mt-3 text-sm font-semibold text-vermilion">Hay productos que no se pueden vender tal como está armada la venta. Volvé a editar.</p>}
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={confirm} disabled={busy || !preview.ok} className="min-h-12 rounded-lg bg-emerald px-6 text-base font-semibold text-paper hover:bg-emerald-2 disabled:cursor-not-allowed disabled:opacity-50" data-testid="confirmar-venta">{busy ? "Registrando…" : scheduled ? "Agendar y reservar stock" : "Confirmar venta"}</button>
            <button type="button" onClick={() => { setStep("armar"); setPreview(null); }} disabled={busy} className="min-h-12 rounded-lg border border-ink/40 px-5 text-sm font-semibold hover:border-emerald disabled:opacity-50" data-testid="volver-editar">Volver a editar</button>
          </div>
        </div>
      )}
      <p role="alert" aria-live="assertive" className="min-h-5 text-sm font-semibold text-vermilion" data-testid="venta-error">{error}</p>
    </div>
  );
}
