"use client";

import { MoneyField } from "@/components/money-field";
import { useState } from "react";
import { groupKey, orderNetMerchandise, rowState, type Excluded, type PhotoReview, type ReviewLine, type RowState } from "@/features/importaciones/fotos";
import type { AiCapture } from "./purchase-photos";

export type AiIntent = "single" | "tienda_pendiente" | "interno" | null;
export type AiInfo = { line: ReviewLine; matchConfidence: "recordado" | "propuesto" | null; reviewed: boolean; excluded: Excluded; intent: AiIntent; split?: boolean };
export type AiRow = { productId: string; search?: string; quantity: string; price: string; ai?: AiInfo };
type Opt = { value: string; label: string };
export type DuplicateHit = { id: string; number: number; supplier: string; reference: string | null; reason: string; match: string };

const STATE: Record<RowState, { label: string; dot: string; text: string }> = {
  verde: { label: "OK", dot: "bg-emerald", text: "text-emerald" },
  amarillo: { label: "Revisar", dot: "bg-gold", text: "text-ink" },
  rojo: { label: "Falta", dot: "bg-vermilion", text: "text-vermilion" },
  ignorado: { label: "Fuera", dot: "bg-ink/30", text: "text-ink/60" },
};
const EXCLUDED: Record<string, string> = { cancelado: "Pedido cancelado", reembolsado: "Reembolsado", recomendado: "Recomendado, no comprado", repetido: "Repetido (captura superpuesta)", ignorado: "Ignorado por vos" };
const KIND: Record<string, string> = { caja: "Caja", sobre: "Sobre", caja_especial: "Caja especial", kit: "Kit", carta: "Carta", carta_gradeada: "Carta gradeada", accesorio: "Accesorio", otro: "Otro" };
const field = "block min-h-10 w-full rounded-md border border-ink/40 bg-white px-2 text-sm outline-none focus:border-emerald focus:ring-2 focus:ring-emerald/30";
const readMoney = (value: string) => {
  const t = value.trim().replace(/[^\d.,]/g, "");
  if (!t || /[-−]/.test(value)) return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
const qty = (q: string) => (/^\d+$/.test(q.trim()) ? Number(q) : 0);
export const rowStateOf = (r: AiRow): RowState => rowState({ excluded: r.ai?.excluded, quantity: r.quantity, price: r.price, productId: r.productId,
  notes: r.ai?.line.notes, confidence: r.ai?.line.confidence, matchConfidence: r.ai?.matchConfidence, reviewed: r.ai?.reviewed });

/** Recorte de la foto del artículo dentro de la captura (sin pedir nada al servidor: usa la captura que está en el navegador). */
function Thumb({ capture, crop, label }: { capture?: AiCapture; crop?: { x: number; y: number; w: number; h: number }; label: string }) {
  if (!capture || !crop) return <span className="grid size-11 place-items-center rounded bg-paper-2 text-xs text-ink/40" aria-hidden>—</span>;
  return <a href={capture.url} target="_blank" rel="noreferrer" className="relative block size-11 overflow-hidden rounded border border-ink/20 bg-white" title="Ver captura completa">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={capture.url} alt={label} className="absolute max-w-none" style={{ width: `${100 / crop.w}%`, height: `${100 / crop.h}%`, left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%` }} />
  </a>;
}

/**
 * Tabla compacta para revisar la lectura (tipo planilla, editable en el lugar): Foto · Producto · Cantidad · Precio unitario · Subtotal · Estado.
 * Cada renglón se vincula a un producto del catálogo o artículo interno; si no existe, se crea un artículo interno, un renglón «pendiente de producto de
 * tienda» o un single (como artículo interno de carta, marcado para el Agente 3), o se ignora.
 */
export function AiItemsTable({ rows, captures, products, productList, money, currency, onChange, onCreate }: {
  rows: AiRow[]; captures: AiCapture[]; products: Opt[]; productList: string; money: (minor: number) => string; currency: string;
  onChange: (i: number, patch: Partial<AiRow>, ai?: Partial<AiInfo>) => void;
  onCreate: (rows: number[], intent: Exclude<AiIntent, null>) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const states = rows.map(rowStateOf);
  const proposed = rows.flatMap((r, i) => r.ai?.matchConfidence === "propuesto" && !r.ai.reviewed && !r.ai.excluded ? [i] : []);
  const doubtful = rows.flatMap((r, i) => states[i] === "amarillo" && r.ai?.matchConfidence !== "propuesto" ? [i] : []);
  const noProduct = rows.flatMap((r, i) => !r.ai?.excluded && !r.productId ? [i] : []);
  async function create(list: number[], intent: Exclude<AiIntent, null>) {
    setBusy(true); setError(null);
    const message = await onCreate(list, intent);
    setError(message); setBusy(false);
  }
  const count = (s: RowState) => states.filter((x) => x === s).length;
  return <div className="space-y-2" data-testid="tabla-ia">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" aria-live="polite">
      {(["verde", "amarillo", "rojo", "ignorado"] as RowState[]).map((s) => <span key={s} className="inline-flex items-center gap-1"><span className={`size-2.5 rounded-full ${STATE[s].dot}`} />{count(s)} {s === "verde" ? "identificados" : s === "amarillo" ? "para revisar" : s === "rojo" ? "con faltantes" : "fuera"}</span>)}
    </div>
    {(proposed.length > 0 || doubtful.length > 0 || noProduct.length > 0) && <div className="flex flex-wrap gap-2">
      {proposed.length > 0 && <button type="button" className="min-h-10 rounded-lg border border-emerald bg-white px-3 text-xs font-semibold" onClick={() => proposed.forEach((i) => onChange(i, {}, { reviewed: true }))}>Confirmar {proposed.length} productos propuestos</button>}
      {doubtful.length > 0 && <button type="button" className="min-h-10 rounded-lg border border-ink/30 bg-white px-3 text-xs font-semibold" onClick={() => doubtful.forEach((i) => onChange(i, {}, { reviewed: true }))}>Marcar {doubtful.length} dudosos como revisados</button>}
      {noProduct.length > 0 && <button type="button" disabled={busy} className="min-h-10 rounded-lg border border-ink/30 bg-white px-3 text-xs font-semibold disabled:opacity-50" onClick={() => void create(noProduct, "interno")}>Crear {noProduct.length} artículos internos para los que no tienen producto</button>}
    </div>}
    {error && <p role="alert" className="text-sm font-semibold text-vermilion">{error}</p>}
    <div className="overflow-x-auto rounded-lg border border-ink/15 bg-white">
      <table className="block w-full border-collapse text-sm sm:table">
        <thead className="hidden bg-paper-2 text-left sm:table-header-group text-[.7rem] uppercase tracking-wide text-ink/70">
          <tr><th className="w-12 p-1.5">Foto</th><th className="p-1.5">Producto</th><th className="w-14 p-1.5">Cant.</th><th className="w-24 p-1.5">Precio u.</th><th className="hidden w-24 p-1.5 text-right sm:table-cell">Subtotal</th><th className="w-14 p-1.5">Estado</th></tr>
        </thead>
        <tbody className="block divide-y divide-ink/10 sm:table-row-group">
          {rows.map((r, i) => {
            const ai = r.ai!;
            const l = ai.line;
            const st = states[i];
            const photo = l.photos[0];
            const unit = readMoney(r.price);
            const label = products.find((p) => p.value === r.productId)?.label;
            return <tr key={`${l.id}-${i}`} className={`grid grid-cols-[3.5rem_1fr_1fr] sm:table-row ${st === "ignorado" ? "bg-paper-2/60 text-ink/55" : st === "rojo" ? "bg-vermilion/5" : ""}`} data-testid="renglon-ia" data-estado={st}>
              <td className="row-span-2 p-1.5 align-top sm:w-12"><Thumb capture={photo ? captures[photo.capture] : undefined} crop={photo} label={l.translatedName} /></td>
              <td className="col-span-2 p-1.5 align-top">
                <label htmlFor={`ia-p-${i}`} className="sr-only">Producto del renglón {i + 1}</label>
                <input id={`ia-p-${i}`} type="search" list={productList} autoComplete="off" disabled={!!ai.excluded} placeholder="Elegí producto o SKU"
                  value={r.search ?? label ?? ""} onChange={(e) => {
                    const search = e.target.value;
                    const match = products.find((p) => p.label === search || p.value === search);
                    onChange(i, { search: match?.label ?? search, productId: match?.value ?? "" }, { matchConfidence: match ? null : ai.matchConfidence, reviewed: match ? true : ai.reviewed });
                  }} className={field} />
                <p className="mt-0.5 line-clamp-2 break-words text-[.7rem] text-ink/70">{l.translatedName}{l.code ? ` · ${l.code}` : ""}{ai.matchConfidence === "propuesto" && !ai.reviewed ? " · propuesto" : ai.matchConfidence === "recordado" ? " · recordado" : ""}{ai.intent === "single" ? " · para single" : ai.intent === "tienda_pendiente" ? " · pendiente de producto de tienda" : ""}{ai.split ? " · renglón partido (centavo de ajuste)" : ""}</p>
                <details className="text-xs">
                  <summary className="cursor-pointer py-1 font-semibold underline">Más</summary>
                  <div className="space-y-1.5 rounded-md bg-paper-2 p-2">
                    <p className="break-words"><b>Original:</b> {l.originalName || "—"}</p>
                    <p className="break-words">{[KIND[l.kind], l.boxSize && `${l.boxSize} box`, l.language && `idioma ${l.language}`, l.variant, l.grader && `${l.grader} ${l.grade ?? ""}`, l.reference && `pedido ${l.reference}`, l.store].filter(Boolean).join(" · ")}</p>
                    {l.listMinor !== null && l.listMinor !== unit && <p>Precio tachado (no se usa): {money(l.listMinor)}</p>}
                    {ai.excluded && <p className="font-semibold">{EXCLUDED[ai.excluded] ?? ai.excluded}</p>}
                    {l.notes.length > 0 && <ul className="list-disc pl-4">{l.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {!ai.excluded && !r.productId && <>
                        <button type="button" disabled={busy} className="min-h-9 rounded border border-ink/30 bg-white px-2 font-semibold" onClick={() => void create([i], "interno")}>Crear artículo interno</button>
                        <button type="button" disabled={busy} className="min-h-9 rounded border border-ink/30 bg-white px-2 font-semibold" onClick={() => void create([i], "tienda_pendiente")} title="La tienda no da de alta productos desde la web: queda como artículo interno marcado «pendiente de producto de tienda».">Crear producto para la tienda</button>
                        {(l.kind === "carta" || l.kind === "carta_gradeada" || l.kind === "otro") && <button type="button" disabled={busy} className="min-h-9 rounded border border-ink/30 bg-white px-2 font-semibold" onClick={() => void create([i], "single")}>Crear single</button>}
                      </>}
                      {!ai.excluded && st === "amarillo" && <button type="button" className="min-h-9 rounded border border-emerald bg-white px-2 font-semibold" onClick={() => onChange(i, {}, { reviewed: true })}>Marcar revisado</button>}
                      <button type="button" className="min-h-9 rounded border border-ink/30 bg-white px-2 font-semibold" onClick={() => onChange(i, {}, { excluded: ai.excluded ? null : "ignorado" })}>{ai.excluded ? "Incluir renglón" : "Ignorar renglón"}</button>
                    </div>
                    {ai.intent === "tienda_pendiente" && <p className="text-ink/75">La tienda no permite crear productos desde la web. Quedó como artículo interno «pendiente de producto de tienda»: la compra y el costo se registran igual, y el producto se agrega al catálogo aparte.</p>}
                    {ai.intent === "single" && <p className="text-ink/75">Quedó como carta (artículo interno) marcada para singles: desde la compra guardada se crean las publicaciones.</p>}
                  </div>
                </details>
              </td>
              <td className="p-1.5 align-top sm:w-16"><label htmlFor={`ia-q-${i}`} className="block text-[.65rem] font-semibold text-ink/70 sm:sr-only">Cantidad<span className="sr-only"> del renglón {i + 1}</span></label><input id={`ia-q-${i}`} inputMode="numeric" disabled={!!ai.excluded} value={r.quantity} onChange={(e) => onChange(i, { quantity: e.target.value })} className={`${field} text-right tabular-nums`} /></td>
              <td className="p-1.5 align-top sm:w-24"><label htmlFor={`ia-pr-${i}`} className="block text-[.65rem] font-semibold text-ink/70 sm:sr-only">Precio unitario<span className="sr-only"> del renglón {i + 1}</span></label><MoneyField currency={currency}><input id={`ia-pr-${i}`} inputMode="decimal" disabled={!!ai.excluded} value={r.price} onChange={(e) => onChange(i, { price: e.target.value })} className={`${field} text-right tabular-nums`} /></MoneyField>
                <span className="block text-right text-[.7rem] tabular-nums text-ink/70 sm:hidden">{unit !== null ? money(unit * qty(r.quantity)) : ""}</span></td>
              <td className="hidden p-1.5 text-right align-top tabular-nums sm:table-cell">{unit !== null && qty(r.quantity) ? money(unit * qty(r.quantity)) : "—"}</td>
              <td className="col-span-2 col-start-2 px-1.5 pb-1.5 align-top sm:w-20 sm:p-1.5"><span className={`inline-flex items-center gap-1 text-xs font-semibold ${STATE[st].text}`}><span className={`size-2.5 shrink-0 rounded-full ${STATE[st].dot}`} />{STATE[st].label}</span></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}

export type OrderCheck = { key: string; label: string; sumMinor: number; netMinor: number | null; diffMinor: number | null; rows: number[] };

/** Controles de suma por pedido: lo que suman los renglones contra lo pagado. Nunca corrige en silencio: propone y el dueño aplica. */
export function orderChecks(review: PhotoReview, rows: AiRow[]): OrderCheck[] {
  const keys = [...new Set(rows.filter((r) => r.ai && !r.ai.excluded).map((r) => groupKey(r.ai!.line)))];
  return keys.map((key) => {
    const order = review.orders.find((o) => groupKey({ reference: o.reference, store: o.store }) === key) ?? (review.orders.length === 1 && keys.length === 1 ? review.orders[0] : undefined);
    const list = rows.flatMap((r, i) => r.ai && !r.ai.excluded && groupKey(r.ai.line) === key ? [i] : []);
    const sumMinor = list.reduce((n, i) => n + (readMoney(rows[i].price) ?? 0) * qty(rows[i].quantity), 0);
    const netMinor = order ? orderNetMerchandise(order) : null;
    const label = key.startsWith("tienda:") ? key.slice(7) : key === "sin-pedido" ? "Sin número de pedido" : `Pedido ${key}`;
    return { key, label, sumMinor, netMinor, diffMinor: netMinor === null ? null : sumMinor - netMinor, rows: list };
  });
}

export function AiReviewSummary({ review, rows, money, duplicates, grouping, onGrouping, onDistribute, onAddCharge }: {
  review: PhotoReview; rows: AiRow[]; money: (minor: number) => string; duplicates: DuplicateHit[];
  grouping: "una" | "separar"; onGrouping: (g: "una" | "separar") => void;
  onDistribute: (check: OrderCheck) => void; onAddCharge: (check: OrderCheck) => void;
}) {
  const checks = orderChecks(review, rows);
  return <div className="space-y-2 rounded-lg border border-ink/15 bg-white p-3 text-sm" data-testid="resumen-ia">
    {duplicates.length > 0 && <div role="alert" className="rounded-md bg-vermilion/10 p-2 font-semibold text-vermilion">
      Posible compra ya registrada:{" "}
      {duplicates.map((d, k) => <span key={d.id}>{k > 0 && ", "}<a className="underline" href={`/admin/compras/${d.id}`} target="_blank" rel="noreferrer">#{d.number} · {d.supplier}{d.reference ? ` · ${d.reference}` : ""}</a> ({d.reason === "referencia" ? `mismo pedido ${d.match}` : "mismo proveedor, fecha e importe"})</span>)}. Revisala antes de guardar otra.
    </div>}
    {checks.map((c) => <div key={c.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 pb-2 last:border-0 last:pb-0" data-testid="control-pedido">
      <p className="min-w-0 break-all"><b>{c.label}</b> · productos {money(c.sumMinor)}{c.netMinor !== null && <> · pagado {money(c.netMinor)}</>}
        {c.diffMinor === 0 && <span className="font-semibold text-emerald"> · cierra</span>}
        {c.diffMinor !== null && c.diffMinor !== 0 && <span className="font-semibold text-vermilion"> · diferencia {money(Math.abs(c.diffMinor))}{c.diffMinor > 0 ? " de más" : " de menos"}</span>}</p>
      {c.diffMinor !== null && c.diffMinor > 0 && <button type="button" onClick={() => onDistribute(c)} className="min-h-10 rounded-lg bg-ink px-3 text-xs font-semibold text-paper">Repartir descuento por valor</button>}
      {c.diffMinor !== null && c.diffMinor < 0 && <button type="button" onClick={() => onAddCharge(c)} className="min-h-10 rounded-lg border border-ink/40 px-3 text-xs font-semibold">Agregar {money(-c.diffMinor)} como cargo</button>}
    </div>)}
    {checks.some((c) => c.diffMinor !== null && c.diffMinor > 0) && <p className="text-xs text-ink/70">Si la diferencia es un descuento general del pedido, «Repartir» baja cada precio en proporción a su valor y deja la suma EXACTA en lo pagado (si sobra un centavo, separa una unidad). Si falta un producto en la captura, agregalo o corregilo a mano.</p>}
    {checks.length > 1 && <fieldset className="rounded-md bg-paper-2 p-2" data-testid="agrupar-pedidos">
      <legend className="sr-only">Cómo registrar los pedidos</legend>
      <p className="font-semibold">Hay {checks.length} pedidos o tiendas.</p>
      <label className="flex min-h-10 items-center gap-2"><input type="radio" name="ia-agrupar" checked={grouping === "una"} onChange={() => onGrouping("una")} /> Registrar todo como una sola compra agrupada</label>
      <label className="flex min-h-10 items-center gap-2"><input type="radio" name="ia-agrupar" checked={grouping === "separar"} onChange={() => onGrouping("separar")} /> Separar una compra por proveedor o número de pedido ({checks.length} compras)</label>
    </fieldset>}
    {review.warnings.length > 0 && <details open={review.warnings.length <= 2 || undefined}>
      <summary className="cursor-pointer font-semibold">Avisos de la lectura ({review.warnings.length})</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{review.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
    </details>}
  </div>;
}
