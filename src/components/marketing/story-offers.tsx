"use client";

import { useState } from "react";
import { applyOffer, offerCurrency, offerDate, OFFER_MAX_PCT, parseOfferPrice } from "@/features/marketing/ofertas";
import { formatArsStory, formatUsdStory } from "@/features/marketing/precios";
import type { ActiveStoreOffer, CampaignSettings, StoryItem, StoryOffer } from "@/features/marketing/tipos";

const box = "min-h-10 w-full rounded-md border border-ink/30 bg-white px-2 text-sm";
const money = (minor: number, currency: "usd" | "ars") => (currency === "usd" ? formatUsdStory(minor) : formatArsStory(minor));

function Row({ item, offer, settings, rate, change }: { item: StoryItem; offer?: StoryOffer; settings: CampaignSettings; rate: number | null; change: (o: StoryOffer | null) => void }) {
  const [draft, setDraft] = useState<{ field: "pct" | "price"; text: string } | null>(null);
  const currency = offerCurrency(item, settings.priceMode);
  const name = item.characterName ?? item.title;
  if (!currency) return <li className="py-2 text-xs"><b className="block truncate text-sm">{name}</b>Sin precio en el catálogo: no se puede poner en oferta.</li>;
  const applied = applyOffer(item, offer, rate);
  const on = applied.offerPct !== undefined;
  const before = currency === "usd" ? item.priceUsdMinor! : item.priceArsMinor!;
  const now = currency === "usd" ? applied.priceUsdMinor : applied.priceArsMinor;
  const pctText = draft?.field === "pct" ? draft.text : on ? String(applied.offerPct) : offer?.mode === "pct" ? String(offer.value) : "";
  const priceText = draft?.field === "price" ? draft.text : on && now !== null ? (now % 100 ? (now / 100).toFixed(2) : String(now / 100)).replace(".", ",") : "";
  const typed = (field: "pct" | "price", text: string) => {
    setDraft({ field, text });
    if (!text.trim()) return change(null);
    const value = field === "pct" ? Math.floor(Number(text)) : parseOfferPrice(text);
    change(value && value > 0 && Number.isFinite(value) ? { mode: field === "pct" ? "pct" : currency, value } : null);
  };
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-2"><b className="min-w-0 truncate text-sm">{name}</b><span className={`shrink-0 text-xs ${on ? "text-ink/60 line-through" : ""}`}>{money(before, currency)}</span></div>
      <div className="mt-1 grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] items-end gap-2">
        <label className="text-[11px]">% menos<input className={box} inputMode="numeric" value={pctText} onChange={(e) => typed("pct", e.target.value.replace(/\D/g, "").slice(0, 2))} onBlur={() => setDraft(null)} aria-label={`Descuento de ${name} en porcentaje`} /></label>
        <label className="text-[11px]">Precio ({currency === "usd" ? "US$" : "$"})<input className={box} inputMode="decimal" value={priceText} onChange={(e) => typed("price", e.target.value)} onBlur={() => setDraft(null)} aria-label={`Precio de oferta de ${name}`} /></label>
        <button type="button" disabled={!offer} onClick={() => { setDraft(null); change(null); }} aria-label={`Quitar la oferta de ${name}`} className="min-h-10 rounded-md text-lg text-ink/60 hover:text-vermilion disabled:opacity-20">×</button>
      </div>
      {((offer && !on) || (draft?.text && !offer)) && <p role="alert" className="mt-1 text-xs text-vermilion">Tiene que ser menor a {money(before, currency)}{pctText && Number(pctText) > OFFER_MAX_PCT ? ` (hasta ${OFFER_MAX_PCT}%)` : ""}.</p>}
    </li>
  );
}

/** Descuentos de la campaña. Cambian lo que muestran las imágenes; «Aplicar en la tienda» además los cobra hasta la fecha elegida, sin tocar el precio del catálogo. */
export function StoryOffers({ items, settings, rate, today, setOffers, setUntil, create, storeOffers }: {
  storeOffers: ActiveStoreOffer[]; items: StoryItem[]; settings: CampaignSettings; rate: number | null; today: string;
  setOffers: (o: Record<string, StoryOffer>) => void; setUntil: (d: string | null) => void; create: () => void;
}) {
  const offers = settings.offers ?? {};
  const onOffer = items.filter((i) => applyOffer(i, offers[i.key], rate).offerPct !== undefined);
  const active = onOffer.length;
  const [all, setAll] = useState("");
  const [live, setLive] = useState(storeOffers);
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const real = onOffer.filter((i) => i.source !== "demo");
  const until = settings.offerUntil && settings.offerUntil >= today ? settings.offerUntil : null;
  const send = async (method: "POST" | "DELETE", data: unknown, done: string) => {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/marketing/ofertas-tienda", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      const out = await res.json().catch(() => null) as { offers?: ActiveStoreOffer[]; error?: { message?: string } } | null;
      if (!res.ok || !out?.offers) setMsg({ ok: false, text: out?.error?.message ?? "No se pudo guardar. Probá de nuevo." });
      else { setLive(out.offers); setMsg({ ok: true, text: done }); }
    } catch { setMsg({ ok: false, text: "No hay conexión. Probá de nuevo." }); }
    setAsk(false); setBusy(false);
  };
  const applyStore = () => send("POST", { until, offers: real.map((i) => ({ productId: i.source === "single" ? `single-${i.id}` : i.id, ...offers[i.key] })) }, `Listo: la tienda ya cobra ${real.length === 1 ? "ese precio" : "esos precios"} hasta el ${offerDate(until)}.`);
  const applyAll = (value: number) => { setAll(String(value)); if (value > 0 && value <= OFFER_MAX_PCT) setOffers(Object.fromEntries(items.filter((i) => offerCurrency(i, settings.priceMode)).map((i) => [i.key, { mode: "pct" as const, value }]))); };
  return (
    <details open className="rounded-xl border border-vermilion/40 bg-white p-3" data-testid="historias-ofertas">
      <summary className="cursor-pointer font-semibold">Ofertas y descuentos{active ? ` (${active})` : ""}</summary>
      {!items.length ? <p className="mt-2 text-sm text-ink/75">Sumá productos abajo, en «Productos», para ponerles un descuento.</p> : <>
        <p className="mt-2 text-xs font-semibold">Mismo descuento para todos</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {[5, 10, 15, 20, 30].map((n) => <button key={n} type="button" onClick={() => applyAll(n)} aria-pressed={all === String(n) && active > 0} className={`min-h-9 rounded-full border px-2.5 text-xs font-semibold ${all === String(n) && active > 0 ? "border-emerald bg-emerald text-paper" : "border-ink/25"}`}>{n}%</button>)}
        </div>
        <ul className="mt-2 max-h-72 divide-y divide-ink/10 overflow-auto border-y border-ink/10 pr-1">
          {items.map((i) => <Row key={i.key} item={i} offer={offers[i.key]} settings={settings} rate={rate} change={(o) => { setAll(""); const next = { ...offers }; if (o) next[i.key] = o; else delete next[i.key]; setOffers(next); }} />)}
        </ul>
        <label className="mt-2 block text-xs font-semibold">Vale hasta (opcional)<input type="date" min={today} value={settings.offerUntil ?? ""} onChange={(e) => setUntil(e.target.value || null)} className={`${box} mt-1`} /></label>
        {settings.offerUntil && settings.offerUntil < today && <p role="alert" className="mt-1 text-xs text-vermilion">Esa fecha ya pasó.</p>}
        <button type="button" disabled={!active} onClick={create} className="mt-3 min-h-11 w-full rounded-lg bg-gold px-3 text-sm font-semibold disabled:opacity-50" data-testid="crear-ofertas">Crear historias de oferta</button>
        {!ask ? <button type="button" disabled={!real.length || !until || busy} onClick={() => { setMsg(null); setAsk(true); }} className="mt-2 min-h-11 w-full rounded-lg border border-emerald px-3 text-sm font-semibold text-emerald disabled:opacity-50" data-testid="aplicar-tienda">Aplicar en la tienda</button>
          : <div className="mt-2 rounded-lg bg-emerald/10 p-2.5 text-sm" data-testid="confirmar-tienda">
            <p>La tienda va a cobrar {real.length === 1 ? "este precio de oferta" : `estos ${real.length} precios de oferta`} hasta el <b>{offerDate(until)}</b> inclusive. Después vuelve solo al precio normal.</p>
            <div className="mt-2 flex gap-2"><button type="button" disabled={busy || !real.length || !until} onClick={applyStore} className="min-h-10 flex-1 rounded-md bg-emerald px-3 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Confirmar"}</button><button type="button" disabled={busy} onClick={() => setAsk(false)} className="min-h-10 px-3 underline">Cancelar</button></div>
          </div>}
        <p className="mt-2 text-xs text-ink/70">{until ? "«Crear historias» solo hace la imagen. «Aplicar en la tienda» también cobra ese precio; no se suma con cupones ni con caja + sobres, ni cambia los mayoristas." : "Para cobrarlo en la tienda, elegí hasta qué día vale."}</p>
      </>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
      {live.length > 0 && <div className="mt-3 border-t border-ink/15 pt-2" data-testid="ofertas-activas">
        <p className="text-xs font-semibold">En oferta en la tienda ({live.length})</p>
        <ul className="max-h-56 divide-y divide-ink/10 overflow-auto">
          {live.map((o) => <li key={o.productId} className="flex items-center justify-between gap-2 py-1.5 text-xs">
            <span className="min-w-0"><b className="block truncate text-sm">{o.title}</b>{o.applies && o.beforeMinor !== null && <s className="text-ink/60">{money(o.beforeMinor, o.currency)}</s>} <b>{money(o.priceMinor, o.currency)}</b> · hasta el {offerDate(o.until)}{!o.applies && <span className="block text-vermilion">No se aplica: el catálogo ya vale lo mismo o menos, o no tiene precio.</span>}</span>
            <button type="button" disabled={busy} onClick={() => send("DELETE", { productId: o.productId }, "La oferta se quitó: vuelve el precio normal.")} aria-label={`Quitar de la tienda la oferta de ${o.title}`} className="min-h-10 shrink-0 px-1 font-semibold underline hover:text-vermilion disabled:opacity-50">Quitar</button>
          </li>)}
        </ul>
      </div>}
    </details>
  );
}
