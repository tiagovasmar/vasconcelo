"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { MoneyField } from "@/components/money-field";
import { newKey, parseMoney } from "@/components/admin-form";
import type { PendingOffer } from "@/features/mercado/service";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

type Option = { id: string; title: string };
type SourceView = { id: string; name: string; url: string; offers: number; read: string | null; error: string | null };
const input = "block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base font-normal";
const primary = "min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper disabled:opacity-50";
const plain = "min-h-11 px-2 text-sm font-semibold underline underline-offset-4 disabled:opacity-50";
const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function useMarket() {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  async function send(tag: string, body: Record<string, unknown>, ok: string | ((d: Record<string, unknown>) => string)) {
    if (busy) return false;
    setBusy(tag); setMessage(null);
    try {
      const res = await fetch("/api/admin/mercado", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.ok === false) { setMessage({ error: true, text: data?.error?.message ?? data?.error ?? "No se pudo guardar." }); router.refresh(); return false; }
      setMessage({ error: false, text: typeof ok === "string" ? ok : ok(data) });
      router.refresh();
      return true;
    } catch { setMessage({ error: true, text: "Se cortó la conexión. Probá de nuevo." }); return false; }
    finally { setBusy(""); }
  }
  const status = message && <p role={message.error ? "alert" : "status"} className={`mt-2 text-sm font-semibold ${message.error ? "text-vermilion" : "text-emerald"}`}>{message.text}</p>;
  return { busy, send, status, setMessage };
}

function ProductPicker({ products, value, onChange, label }: { products: Option[]; value: string; onChange: (id: string) => void; label: string }) {
  const [query, setQuery] = useState("");
  const chosen = products.find((p) => p.id === value);
  const found = useMemo(() => { const t = normal(query).split(/\s+/).filter(Boolean); return t.length ? products.filter((p) => t.every((x) => normal(p.title).includes(x))).slice(0, 10) : []; }, [query, products]);
  if (chosen) return <div className="text-sm"><span className="font-semibold">{label}</span><span className="flex min-h-11 items-center gap-2"><span className="flex-1">{chosen.title}</span><button type="button" className={plain} onClick={() => onChange("")}>Cambiar</button></span></div>;
  return <div className="relative"><label className="text-sm font-semibold">{label}<input type="search" className={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar en tu tienda" /></label>
    {found.length > 0 && <ul className="mt-1 max-h-56 overflow-y-auto border border-ink/20 bg-white">{found.map((p) => <li key={p.id}><button type="button" className="min-h-11 w-full px-2 text-left text-sm hover:bg-paper-2" onClick={() => { onChange(p.id); setQuery(""); }}>{p.title}</button></li>)}</ul>}</div>;
}

export function ManualPriceForm({ products }: { products: Option[] }) {
  const { busy, send, status, setMessage } = useMarket();
  const [v, setV] = useState({ productId: "", store: "TCG Fans", amount: "", currency: "ARS", url: "" });
  const [key, setKey] = useState(newKey);
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const amountMinor = parseMoney(v.amount);
    if (!v.productId || !amountMinor) return setMessage({ error: true, text: "Elegí el producto y escribí el precio." });
    if (await send("manual", { action: "add_manual", productId: v.productId, store: v.store, amountMinor, currency: v.currency, url: v.url.trim() || null, idempotencyKey: key }, "Precio guardado.")) { set({ amount: "", url: "" }); setKey(newKey()); }
  }
  return <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" data-testid="mercado-manual">
    <div className="sm:col-span-2"><ProductPicker products={products} value={v.productId} onChange={(productId) => set({ productId })} label="Producto" /></div>
    <label className="text-sm font-semibold">Dónde lo viste<input list="mercado-lugares" maxLength={60} className={input} value={v.store} onChange={(e) => set({ store: e.target.value })} /></label>
    <datalist id="mercado-lugares">{["TCG Fans", "Mercado Libre", "Instagram", "Grupo de WhatsApp"].map((s) => <option key={s} value={s} />)}</datalist>
    <div className="grid grid-cols-[1fr_auto] gap-2"><label className="text-sm font-semibold">Precio<MoneyField currency={v.currency}><input inputMode="decimal" className={input} value={v.amount} onChange={(e) => set({ amount: e.target.value })} /></MoneyField></label>
      <label className="text-sm font-semibold">Moneda<select className={input} value={v.currency} onChange={(e) => set({ currency: e.target.value })}><option value="ARS">Pesos</option><option value="USD">Dólares</option></select></label></div>
    <label className="text-sm font-semibold sm:col-span-2">Enlace (opcional)<input type="url" className={input} value={v.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></label>
    <div className="sm:col-span-2"><button className={primary} disabled={Boolean(busy)}>{busy ? "Guardando…" : "Guardar precio"}</button>{status}</div>
  </form>;
}

export function MarketSources({ sources, tested }: { sources: SourceView[]; tested: Array<{ name: string; url: string }> }) {
  const { busy, send, status } = useMarket();
  const [name, setName] = useState(""), [url, setUrl] = useState("");
  const added = (d: Record<string, unknown>) => `Listo: encontramos ${d.offers} productos. Confirmá abajo cuáles son los tuyos.`;
  const left = tested.filter((t) => !sources.some((s) => s.url === t.url));
  return <div data-testid="mercado-tiendas">
    {sources.length > 0 && <ul className="divide-y divide-ink/10 border-y border-ink/10">{sources.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-3 py-2 text-sm">
      <span className="min-w-[12rem] flex-1"><a href={s.url} target="_blank" rel="noreferrer noopener" className="font-semibold underline underline-offset-2">{s.name}</a><span className="block text-xs text-ink/70">{s.offers} productos · leída el {s.read ?? "—"}</span>{s.error && <span className="block text-vermilion">{s.error}</span>}</span>
      <button type="button" className={plain} disabled={Boolean(busy)} onClick={() => void send(s.id, { action: "refresh", id: s.id }, `«${s.name}» actualizada.`)}>{busy === s.id ? "Leyendo…" : "Actualizar"}</button>
      <button type="button" className={plain} disabled={Boolean(busy)} onClick={() => { if (window.confirm(`¿Quitar «${s.name}»? Sus precios dejan de compararse.`)) void send(`q${s.id}`, { action: "remove_source", id: s.id }, "Tienda quitada."); }}>Quitar</button></li>)}</ul>}
    <form className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_2fr_auto]" onSubmit={async (e) => { e.preventDefault(); if (await send("add", { action: "add_source", name, url }, added)) { setName(""); setUrl(""); } }}>
      <label className="text-sm font-semibold">Tienda<input required maxLength={60} className={input} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="text-sm font-semibold">Enlace de la categoría o del producto<input required type="url" className={input} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" /></label>
      <button className={primary} disabled={Boolean(busy)}>{busy === "add" ? "Leyendo…" : "Agregar"}</button></form>
    {left.length > 0 && <p className="mt-2 text-sm">Para empezar: {left.map((t) => <button key={t.url} type="button" className={plain} disabled={Boolean(busy)} onClick={() => void send("add", { action: "add_source", ...t }, added)}>{t.name}</button>)}</p>}
    {status}
  </div>;
}

export function PendingOffers({ offers, products }: { offers: PendingOffer[]; products: Option[] }) {
  const { busy, send, status } = useMarket();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false);
  const suggested = offers.filter((o) => o.suggested), shown = all ? offers : suggested.slice(0, 40);
  const save = (matches: Array<{ offer: string; productId: string }>, ok: string) => void send("match", { action: "match", matches }, ok);
  return <div data-testid="mercado-pendientes">
    {suggested.length > 1 && <button type="button" className={primary} disabled={Boolean(busy)} onClick={() => { const list = suggested.slice(0, 40).filter((o) => picked[o.key] !== ""); if (list.length && window.confirm(`¿Confirmar ${list.length} coincidencias tal como se ven?`)) save(list.map((o) => ({ offer: o.key, productId: picked[o.key] ?? o.suggested! })), "Coincidencias guardadas."); }}>Confirmar las {Math.min(40, suggested.length)} sugeridas</button>}
    {status}
    <ul className="mt-2 divide-y divide-ink/10">{shown.map((o) => { const value = picked[o.key] ?? o.suggested ?? ""; return <li key={o.key} className="grid items-center gap-2 py-3 text-sm lg:grid-cols-[2fr_2fr_auto]">
      <span><a href={o.url} target="_blank" rel="noreferrer noopener" className="font-semibold underline underline-offset-2">{o.name}</a><span className="block text-xs text-ink/70">{o.store} · {o.currency === "USD" ? formatUSD(o.amountMinor) : formatARS(o.amountMinor)}{o.available === false && " · sin stock"}</span></span>
      <ProductPicker products={products} value={value} onChange={(id) => setPicked((p) => ({ ...p, [o.key]: id }))} label="Es este producto tuyo" />
      <span className="flex gap-2"><button type="button" className={plain} disabled={Boolean(busy) || !value} onClick={() => save([{ offer: o.key, productId: value }], "Coincidencia guardada.")}>Confirmar</button>
        <button type="button" className={plain} disabled={Boolean(busy)} onClick={() => save([{ offer: o.key, productId: "no" }], "No se vuelve a mostrar.")}>No lo vendo</button></span></li>; })}</ul>
    {!all && offers.length > shown.length && <button type="button" className={plain} onClick={() => setAll(true)}>Ver también los {offers.length - shown.length} sin sugerencia</button>}
  </div>;
}

/** Deshace una coincidencia mal confirmada o borra un precio cargado a mano. */
export function MarketUndo({ id, manual }: { id: string; manual: boolean }) {
  const { busy, send, status } = useMarket();
  return <><button type="button" className={plain} disabled={Boolean(busy)} onClick={() => { if (!manual || window.confirm("¿Borrar este precio cargado a mano?")) void send("undo", manual ? { action: "remove_manual", id } : { action: "match", matches: [{ offer: id, productId: null }] }, "Listo."); }}>{manual ? "Borrar" : "No es este"}</button>{status}</>;
}
