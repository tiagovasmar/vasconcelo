"use client";

import { useState } from "react";
import { applyOffer, offerCurrency, OFFER_MAX_PCT, parseOfferPrice } from "@/features/marketing/ofertas";
import { formatArsStory, formatUsdStory } from "@/features/marketing/precios";
import type { CampaignSettings, StoryItem, StoryOffer } from "@/features/marketing/tipos";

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

/** Descuentos de la campaña. No tocan el catálogo: solo cambian lo que muestran las imágenes. */
export function StoryOffers({ items, settings, rate, today, setOffers, setUntil, create }: {
  items: StoryItem[]; settings: CampaignSettings; rate: number | null; today: string;
  setOffers: (o: Record<string, StoryOffer>) => void; setUntil: (d: string | null) => void; create: () => void;
}) {
  const offers = settings.offers ?? {};
  const active = items.filter((i) => applyOffer(i, offers[i.key], rate).offerPct !== undefined).length;
  const [all, setAll] = useState("");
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
        <p className="mt-2 text-xs text-ink/70">Solo cambia la imagen. Para cobrar ese precio en la tienda, cambialo en Productos.</p>
      </>}
    </details>
  );
}
