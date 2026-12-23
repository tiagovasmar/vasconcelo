"use client";

import { MoneyField } from "@/components/money-field";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CampaignConfig, type Campaign } from "@/features/promos/campaign-model";
import { formatARS } from "@/lib/format";

const field = "mt-1 block min-h-11 w-full rounded-md border border-ink/30 bg-white px-3 text-base";
type Product = { id: string; title: string; sku: string; availability: string };
const localDate = (ms: number | null) => ms ? new Date(ms - 3 * 3600_000).toISOString().slice(0, 16) : "";
const dateLabel = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(ms);

function Editor({ campaign: c, products, onClose }: { campaign?: Campaign; products: Product[]; onClose: () => void }) {
  const router = useRouter();
  const [type, setType] = useState(c?.discountType ?? "percentage");
  const [currency, setCurrency] = useState<string>(c?.currency ?? "USD");
  const [selected, setSelected] = useState(c?.productIds ?? []);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const data = new FormData(e.currentTarget);
    const str = (key: string) => String(data.get(key) ?? "").trim();
    const num = (key: string) => Number(str(key).replace(",", "."));
    const date = (key: string) => str(key) ? Date.parse(`${str(key)}:00-03:00`) : null;
    const parsed = CampaignConfig.safeParse({ name: str("name"), code: str("code"), enabled: data.has("enabled"), channel: str("channel"), discountType: type, value: type === "percentage" ? num("value") : Math.round(num("value") * 100), currency: str("currency"), minimumMinor: Math.round(num("minimum") * 100), minimumUnits: num("units"), productIds: selected, requireAllProducts: data.has("requireAll"), stackable: data.has("stackable"), startsAt: date("starts"), endsAt: date("ends"), maxUses: str("uses") ? num("uses") : null });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Revisá los campos."); return; }
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/admin/promociones/campanas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c?.id, expectedVersion: c?.version ?? 0, config: parsed.data }) });
      const body = await r.json();
      if (!r.ok) { setError(body.error?.message ?? "No se pudo guardar."); return; }
      onClose(); router.refresh();
    } catch { setError("No se pudo conectar. Volvé a intentarlo."); } finally { setBusy(false); }
  }
  return <form onSubmit={save} className="mt-5 rounded-xl border border-ink/25 bg-white p-5">
    <h3 className="text-lg font-bold">{c ? "Editar promoción" : "Nueva promoción o cupón"}</h3>
    <p className="mt-2 text-sm text-ink/70">Definí el beneficio, las condiciones y los productos. Se guarda pausada salvo que marques «Activar promoción».</p>
    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <label>Nombre<input name="name" required minLength={3} maxLength={100} defaultValue={c?.name} className={field} /></label>
      <label>Código de cupón (opcional)<input name="code" maxLength={32} defaultValue={c?.code ?? ""} placeholder="Vacío: promoción automática" className={field} /></label>
      <label>Aplicar a<select name="channel" defaultValue={c?.channel ?? "minorista"} className={field}><option value="minorista">Minorista</option><option value="mayorista">Mayorista</option><option value="ambos">Ambos</option></select></label>
      <label>Tipo<select value={type} onChange={(e) => setType(e.target.value as "percentage" | "fixed")} className={field}><option value="percentage">Porcentaje</option><option value="fixed">Importe fijo</option></select></label>
      <label>{type === "percentage" ? "Porcentaje de descuento" : "Importe de descuento"}{type === "percentage"
        ? <input key={type} name="value" type="number" step="1" min="1" max="100" required defaultValue={c?.discountType === type ? c.value : undefined} className={field} />
        : <MoneyField currency={currency}><input key={type} name="value" type="number" step="0.01" min="0.01" required defaultValue={c?.discountType === type ? c.value / 100 : undefined} className={field} /></MoneyField>}</label>
      <label>Moneda del importe fijo y del mínimo<select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}><option>USD</option><option>ARS</option></select></label>
      <label>Compra mínima en productos participantes<MoneyField currency={currency}><input name="minimum" type="number" step="0.01" min="0" required defaultValue={(c?.minimumMinor ?? 0) / 100} className={field} /></MoneyField></label>
      <label>Cantidad mínima de unidades participantes<input name="units" type="number" min="1" step="1" required defaultValue={c?.minimumUnits ?? 1} className={field} /></label>
      <label>Límite total de pedidos con beneficio<input name="uses" type="number" min="1" step="1" defaultValue={c?.maxUses ?? ""} placeholder="Vacío: sin límite" className={field} /></label>
      <label>Desde (hora argentina)<input name="starts" type="datetime-local" defaultValue={localDate(c?.startsAt ?? null)} className={field} /></label>
      <label>Hasta (hora argentina)<input name="ends" type="datetime-local" defaultValue={localDate(c?.endsAt ?? null)} className={field} /></label>
    </div>
    <fieldset className="mt-5"><legend className="font-semibold">Productos participantes</legend>
      <p className="text-sm text-ink/70">Sin selección aplica a todos. Para una combinación elegí los productos y marcá que deben estar todos.</p>
      <input aria-label="Buscar productos participantes" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar por nombre o código" className={field} />
      <div className="mt-2 max-h-52 overflow-y-auto rounded border border-ink/20 p-2">{products.filter((p) => `${p.title} ${p.sku}`.toLocaleLowerCase().includes(filter.toLocaleLowerCase())).map((p) => <label key={p.id} className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={selected.includes(p.id)} onChange={(e) => setSelected(e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id))} /><span className="min-w-0 flex-1">{p.title} · {p.sku}</span><span className="rounded-lg bg-paper px-2 py-1 text-xs font-semibold">{p.availability}</span></label>)}</div>
      <p className="mt-1 text-sm">{selected.length ? `${selected.length} productos seleccionados` : "Todos los productos"} <button type="button" onClick={() => setSelected([])} className="ml-2 underline">Quitar selección</button></p>
    </fieldset>
    <div className="mt-4 grid gap-3 text-sm">
      <label className="flex items-center gap-2"><input name="requireAll" type="checkbox" defaultChecked={c?.requireAllProducts} />Exigir todos los productos seleccionados en el mismo pedido</label>
      <label className="flex items-center gap-2"><input name="stackable" type="checkbox" defaultChecked={c?.stackable} />Permitir acumular con otras promociones combinables y caja + sobres</label>
      <label className="flex items-center gap-2 font-semibold"><input name="enabled" type="checkbox" defaultChecked={c?.enabled ?? false} />Activar promoción (respeta las fechas indicadas)</label>
    </div>
    <p className="mt-3 text-sm text-ink/70">Los importes se convierten con la cotización del pedido. El descuento nunca supera los productos participantes. Los beneficios no combinables compiten: se aplica el mejor.</p>
    {error && <p role="alert" className="mt-3 text-vermilion">{error}</p>}
    <div className="mt-4 flex gap-3"><button disabled={busy} className="min-h-11 rounded bg-ink px-5 text-white disabled:opacity-50">{busy ? "Guardando…" : "Guardar"}</button><button type="button" disabled={busy} onClick={onClose} className="px-3 underline">Cancelar</button></div>
  </form>;
}

export function AdminCampaigns({ campaigns, products, now }: { campaigns: Campaign[]; products: Product[]; now: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  async function archive(c: Campaign) {
    if (busy || !window.confirm(`¿Archivar «${c.name}»? Los pedidos anteriores conservan su descuento.`)) return;
    setBusy(c.id); setError("");
    try {
      const r = await fetch("/api/admin/promociones/campanas", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, expectedVersion: c.version }) });
      const body = await r.json();
      if (!r.ok) setError(body.error?.message ?? "No se pudo archivar."); else { setEditing(null); router.refresh(); }
    } catch { setError("No se pudo conectar."); } finally { setBusy(null); }
  }
  const current = campaigns.find((c) => c.id === editing);
  return <section className="mb-10 mt-6" aria-labelledby="campaigns-title">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="campaigns-title" className="text-xl font-bold">Cupones, descuentos y promociones</h2><button type="button" onClick={() => setEditing("new")} className="min-h-11 rounded bg-emerald px-4 text-white">Nueva promoción</button></div>
    <p className="mt-2 text-sm text-ink/75">Con código: cupón. Sin código: descuento automático. Los usos se cuentan al generar un pedido con beneficio, una sola vez; cancelar un pedido no devuelve el uso.</p>
    {error && <p role="alert" className="mt-3 text-vermilion">{error}</p>}
    {!campaigns.length && <p className="mt-5 rounded border border-dashed border-ink/25 p-5 text-sm">Todavía no hay cupones ni promociones generales.</p>}
    <ul className="mt-4 grid gap-3">{campaigns.map((c) => <li key={c.id} className="rounded-lg border border-ink/20 bg-white p-4">
      <div className="flex flex-wrap justify-between gap-3"><div><h3 className="font-bold">{c.name} · {c.code || "Automática"}</h3><p className="text-sm">{c.enabled ? c.endsAt && c.endsAt <= now ? "Vencida" : c.startsAt && c.startsAt > now ? "Programada" : c.maxUses && c.used >= c.maxUses ? "Agotada" : "Activa" : "Pausada"} · {c.channel} · {c.discountType === "percentage" ? `${c.value}%` : c.currency === "USD" ? `USD ${(c.value / 100).toFixed(2)}` : formatARS(c.value)} de descuento · {c.stackable ? "Combinable" : "No combinable"}</p><p className="mt-1 text-sm text-ink/65">Usos: {c.used}{c.maxUses ? ` / ${c.maxUses}` : " (sin límite)"} · {c.productIds.length ? `${c.productIds.length} productos` : "Todos los productos"}{c.startsAt ? ` · Desde ${dateLabel(c.startsAt)}` : ""}{c.endsAt ? ` · Hasta ${dateLabel(c.endsAt)}` : ""}</p><p className="mt-1 text-sm text-ink/75">Mínimo: {c.minimumMinor ? c.currency === "USD" ? `USD ${(c.minimumMinor / 100).toFixed(2)}` : formatARS(c.minimumMinor) : "sin importe mínimo"} · Desde {c.minimumUnits} unidades{c.requireAllProducts ? " · Exige todos los productos seleccionados" : ""}</p></div><div className="flex gap-4"><button type="button" className="min-h-11 underline" onClick={() => setEditing(c.id)}>Editar / pausar</button><button type="button" disabled={Boolean(busy)} onClick={() => void archive(c)} className="min-h-11 text-vermilion underline">Archivar</button></div></div>
    </li>)}</ul>
    {editing && <Editor key={`${editing}:${current?.version ?? 0}`} campaign={current} products={products} onClose={() => setEditing(null)} />}
  </section>;
}
