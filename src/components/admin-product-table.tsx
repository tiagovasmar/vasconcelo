"use client";

/* Miniaturas chicas (las subidas tienen una versión de 400 px): un <img> simple alcanza y evita pasar por el optimizador de imágenes. */
/* eslint-disable @next/next/no-img-element */

import { MoneyField } from "@/components/money-field";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, startTransition, useEffect, useMemo, useState } from "react";
import { formatUSD, parseUsdInput, usdInputText, usdToArsMinor } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { useUnsavedGuard } from "./use-unsaved-guard";

export type RowState = "pending" | "available" | "soldout" | "order" | "hidden" | "draft" | "retired";
export type AdminRow = {
  id: string;
  sku: string;
  title: string;
  expansion: string;
  kind: string;
  language: string;
  state: RowState;
  usdMinor: number | null;
  arsMinor: number | null;
  /** Oferta que se está cobrando en la tienda: «US$ 131 hasta el 31/12». */
  offer?: string | null;
  stock: number | null;
  incoming?: number;
  orderOnly: boolean;
  version: number;
  overridden: boolean;
  thumb: string | null;
  slug: string;
  /** Pocas unidades según el umbral del aviso (solo se ve en el panel). */
  lowStock?: boolean;
  /** Moneda del precio base: «ars» = precio FIJO en pesos (accesorios: no depende del dólar). Sin dato = dólares. */
  priceBase?: "usd" | "ars";
  /** Unidades por pack (accesorios): el stock se administra en PACKS. */
  packSize?: number | null;
};

export const stateInfo: Record<RowState, { label: string; cls: string; help: string }> = {
  pending: { label: "Pendiente", cls: "bg-gold/30 text-ink ring-gold", help: "Falta precio o stock: se ve como «a confirmar» y no se compra." },
  available: { label: "Disponible", cls: "bg-emerald text-paper ring-emerald", help: "Tiene precio y stock: se puede comprar." },
  soldout: { label: "Sin stock", cls: "bg-vermilion text-white ring-vermilion", help: "Sin unidades para vender." },
  order: { label: "Encargos pausados", cls: "bg-paper text-ink ring-ink/50", help: "No se aceptan encargos nuevos." },
  hidden: { label: "Oculto", cls: "bg-ink text-paper ring-ink", help: "No aparece en la tienda." },
  draft: { label: "Borrador", cls: "bg-ink text-paper ring-gold", help: "Ficha creada pero no publicada: falta resolver un dato." },
  retired: { label: "Retirado", cls: "bg-ink/15 text-ink ring-ink/30", help: "Retirado por código: no se edita desde el panel." },
};

const field = "block h-8 w-full rounded border border-ink/25 bg-white px-2 text-right text-base tabular-nums outline-none focus:border-emerald focus:ring-2 focus:ring-emerald/30 disabled:bg-transparent disabled:text-ink/55 sm:text-sm";
const cell = "border-r border-ink/10 px-2 py-1";
const cellTitle = "border-b border-r border-ink/20 px-2 py-2 text-left font-semibold";

type Draft = { usd: string; stock: string; /** Precio fijo en pesos enteros (solo productos con precio base en pesos). */ ars: string };
const initial = (r: AdminRow): Draft => ({ usd: usdInputText(r.usdMinor), stock: r.stock === null ? "" : String(r.stock), ars: r.priceBase === "ars" && r.arsMinor !== null ? String(r.arsMinor / 100) : "" });

function parseStock(raw: string): number | null | undefined {
  const t = raw.trim().replace(/[\s.]/g, "");
  if (t === "") return null;
  return /^\d{1,7}$/.test(t) ? Number(t) : undefined;
}

/** Cantidad con signo para ajustar por porcentaje: «10», «-5», «7,5». */
const parsePct = (raw: string): number | null => (/^[+-]?\d{1,3}([.,]\d{1,2})?$/.test(raw.trim()) ? Number(raw.trim().replace(",", ".")) : null);

export function AdminProductTable({ rows, rate10k, lowThreshold = 0 }: { rows: AdminRow[]; rate10k: number | null; lowThreshold?: number }) {
  const router = useRouter();
  // El servidor manda solo las primeras filas; las demás se agregan solas apenas la pantalla responde (antes: 1,8 MB de una vez).
  const [complete, setComplete] = useState(false);
  useEffect(() => startTransition(() => setComplete(true)), []);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [versions, setVersions] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [msgs, setMsgs] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [openActions, setOpenActions] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bStockMode, setBStockMode] = useState<"set" | "add" | "sub">("set");
  const [bStock, setBStock] = useState("");
  const [bPriceMode, setBPriceMode] = useState<"set" | "pct">("set");
  const [bPrice, setBPrice] = useState("");
  const [bMsg, setBMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const selectable = rows.filter((r) => r.state !== "retired");
  const chosen = selectable.filter((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const draftOf = (r: AdminRow): Draft => drafts[r.id] ?? initial(r);
  const dirtyOf = (r: AdminRow) => {
    const d = drafts[r.id];
    if (!d) return false;
    const i = initial(r);
    return d.usd.trim() !== i.usd.trim() || d.stock.trim() !== i.stock.trim() || d.ars.trim() !== i.ars.trim();
  };
  const dirtyIds = useMemo(() => rows.filter(dirtyOf).map((r) => r.id), [rows, drafts]); // eslint-disable-line react-hooks/exhaustive-deps
  useUnsavedGuard(dirtyIds.length > 0);

  function set(r: AdminRow, patch: Partial<Draft>) {
    setDrafts((d) => ({ ...d, [r.id]: { ...draftOf(r), ...patch } }));
    setMsgs((m) => {
      const { [r.id]: _gone, ...rest } = m;
      void _gone;
      return rest;
    });
  }

  async function saveRow(r: AdminRow): Promise<boolean> {
    const d = draftOf(r);
    const isArs = r.priceBase === "ars";
    const arsPesos = isArs ? (/^\d{1,8}$/.test(d.ars.trim()) && Number(d.ars.trim()) >= 1 ? Number(d.ars.trim()) : undefined) : null;
    const usd = isArs || d.usd.trim() === "" ? null : parseUsdInput(d.usd);
    const stock = parseStock(d.stock);
    if (isArs && arsPesos === undefined) {
      setMsgs((m) => ({ ...m, [r.id]: { ok: false, text: "El precio fijo debe ser un número entero de pesos, por ejemplo 1000." } }));
      return false;
    }
    if (!isArs && (usd === undefined || (d.usd.trim() !== "" && usd === null))) {
      setMsgs((m) => ({ ...m, [r.id]: { ok: false, text: "Precio en dólares no válido: escribí por ejemplo 10 o 10,50 (o dejalo vacío si está pendiente)." } }));
      return false;
    }
    if (stock === undefined) {
      setMsgs((m) => ({ ...m, [r.id]: { ok: false, text: "El stock debe ser un número entero (0 si está agotado) o quedar vacío si está pendiente." } }));
      return false;
    }
    setBusy((b) => ({ ...b, [r.id]: true }));
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(r.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isArs ? { priceArsMinor: (arsPesos as number) * 100, stock, expectedVersion: versions[r.id] ?? r.version } : { priceUsdMinor: usd, stock, expectedVersion: versions[r.id] ?? r.version }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgs((m) => ({ ...m, [r.id]: { ok: false, text: data?.error?.message ?? "No se pudo guardar. Intentá de nuevo." } }));
        return false;
      }
      setVersions((v) => ({ ...v, [r.id]: data.version }));
      setDrafts((all) => {
        const { [r.id]: _done, ...rest } = all;
        void _done;
        return rest;
      });
      setMsgs((m) => ({ ...m, [r.id]: { ok: true, text: data.changed.length ? "Guardado." : "Sin cambios." } }));
      return true;
    } catch {
      setMsgs((m) => ({ ...m, [r.id]: { ok: false, text: "Sin conexión con el servidor. No se guardó nada." } }));
      return false;
    } finally {
      setBusy((b) => ({ ...b, [r.id]: false }));
    }
  }

  /** Aplica el cambio en masa SOLO a los borradores de las filas elegidas: se ve la vista previa y recién se guarda con «Guardar N cambios». */
  function applyBulkStock() {
    const t = bStock.trim().replace(/[\s.]/g, "");
    if (!/^\d{1,7}$/.test(t)) {
      setBMsg({ ok: false, text: "Escribí una cantidad entera (por ejemplo 5)." });
      return;
    }
    const n = Number(t);
    let done = 0;
    let skipped = 0;
    for (const r of chosen) {
      const cur = parseStock(draftOf(r).stock);
      if (cur === undefined) {
        skipped++;
        continue;
      }
      const next = bStockMode === "set" ? n : bStockMode === "add" ? (cur ?? 0) + n : Math.max(0, (cur ?? 0) - n);
      set(r, { stock: String(Math.min(next, 1_000_000)) });
      done++;
    }
    setBMsg({ ok: done > 0, text: `Stock aplicado a ${done} ${done === 1 ? "fila" : "filas"}${skipped ? ` (se omitieron ${skipped}: con un valor inválido)` : ""}. Revisá y pulsá «Guardar» para confirmar.` });
  }
  function applyBulkPrice() {
    let fixed: number | null = null;
    let pct: number | null = null;
    if (bPriceMode === "set") {
      fixed = bPrice.trim() === "" ? null : parseUsdInput(bPrice);
      if (fixed === null || fixed === undefined || fixed < 1) {
        setBMsg({ ok: false, text: "Escribí un precio en dólares, por ejemplo 10 o 10,50." });
        return;
      }
    } else {
      pct = parsePct(bPrice);
      if (pct === null || pct < -90 || pct > 500) {
        setBMsg({ ok: false, text: "Escribí un porcentaje entre -90 y 500, por ejemplo 10 o -5,5." });
        return;
      }
    }
    let done = 0;
    let skipped = 0;
    for (const r of chosen) {
      if (r.priceBase === "ars") { skipped++; continue; } // los accesorios tienen precio fijo en pesos: no se ajustan con dólares ni porcentajes
      let next: number | null;
      if (fixed !== null) next = fixed;
      else {
        const cur = parseUsdInput(draftOf(r).usd);
        next = cur && cur > 0 ? Math.max(1, Math.round(cur * (1 + (pct as number) / 100))) : null; // sin precio cargado no hay base para el porcentaje
      }
      if (next === null || !Number.isSafeInteger(next)) {
        skipped++;
        continue;
      }
      set(r, { usd: usdInputText(next) });
      done++;
    }
    setBMsg({ ok: done > 0, text: `Precio aplicado a ${done} ${done === 1 ? "fila" : "filas"}${skipped ? ` (se omitieron ${skipped} sin precio cargado)` : ""}. Revisá y pulsá «Guardar» para confirmar.` });
  }

  async function saveAll() {
    for (const r of rows.filter(dirtyOf)) await saveRow(r);
    router.refresh();
  }

  async function hideProduct(row: AdminRow) {
    if (busy[row.id] || !window.confirm(`¿Quitar «${row.title}» de la tienda? Podés volver a publicarlo desde su ficha.`)) return;
    setBusy((current) => ({ ...current, [row.id]: true }));
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visible: false, expectedVersion: versions[row.id] ?? row.version }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgs((current) => ({ ...current, [row.id]: { ok: false, text: data?.error?.message ?? "No se pudo quitar el producto." } }));
        return;
      }
      setVersions((current) => ({ ...current, [row.id]: data.version }));
      setMsgs((current) => ({ ...current, [row.id]: { ok: true, text: "Producto quitado de la tienda." } }));
      router.refresh();
    } catch {
      setMsgs((current) => ({ ...current, [row.id]: { ok: false, text: "Se cortó la conexión. Revisá el estado del producto y volvé a intentar." } }));
    } finally {
      setBusy((current) => ({ ...current, [row.id]: false }));
    }
  }

  return (
    <div>
      <div className="sticky top-0 z-20 -mx-1 mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-paper/95 px-1 py-2 backdrop-blur" data-testid="admin-barra" data-pending={dirtyIds.length > 0}>
        <button type="button" onClick={saveAll} disabled={dirtyIds.length === 0} className="min-h-11 rounded-lg bg-emerald px-5 text-sm font-semibold text-paper hover:bg-emerald-2 disabled:cursor-not-allowed disabled:opacity-50" data-testid="guardar-todo">
          Guardar {dirtyIds.length > 0 ? `${dirtyIds.length} cambio${dirtyIds.length === 1 ? "" : "s"}` : "cambios"}
        </button>
        <p role="status" aria-live="polite" className="text-sm text-ink/70">{dirtyIds.length > 0 ? `Tenés ${dirtyIds.length} fila${dirtyIds.length === 1 ? "" : "s"} con cambios sin guardar.` : "Todo guardado."}</p>
      </div>

      <div className="mb-2 rounded-lg border border-ink/15 bg-white px-3 py-1" data-testid="edicion-multiple" data-selected={chosen.length > 0}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={selectable.length > 0 && chosen.length === selectable.length} onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())} className="h-5 w-5 accent-emerald" data-testid="seleccionar-todo" /> Seleccionar los {selectable.length} productos de esta lista
          </label>
          <p className="text-sm text-ink/70" role="status" aria-live="polite" data-testid="seleccionadas">{chosen.length === 0 ? "Elegí filas para cambiar stock o precio de varias a la vez." : `${chosen.length} seleccionada${chosen.length === 1 ? "" : "s"}.`}</p>
          {chosen.length > 0 && <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={() => { setSelected(new Set()); setBMsg(null); }}>Quitar selección</button>}
        </div>
        {chosen.length > 0 && (
          <div className="mt-3 grid gap-4 border-t border-ink/10 pt-3 md:grid-cols-2">
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="mb-1 text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Stock</legend>
              <select aria-label="Qué hacer con el stock" value={bStockMode} onChange={(e) => setBStockMode(e.target.value as typeof bStockMode)} className="min-h-11 rounded-md border border-ink/40 bg-white px-2 text-sm" data-testid="masivo-stock-modo">
                <option value="set">Poner en</option>
                <option value="add">Sumar</option>
                <option value="sub">Restar</option>
              </select>
              <input aria-label="Cantidad de stock" inputMode="numeric" autoComplete="off" value={bStock} onChange={(e) => setBStock(e.target.value)} placeholder="unidades" className="min-h-11 w-28 rounded-md border border-ink/40 bg-white px-3 text-base" data-testid="masivo-stock-valor" />
              <button type="button" onClick={applyBulkStock} className="min-h-11 rounded-lg border border-ink bg-white px-3 text-sm font-semibold hover:bg-gold" data-testid="masivo-stock-aplicar">Aplicar a {chosen.length}</button>
            </fieldset>
            <fieldset className="flex flex-wrap items-end gap-2">
              <legend className="mb-1 text-[.7rem] font-bold uppercase tracking-[.12em] text-ink/70">Precio base (USD)</legend>
              <select aria-label="Qué hacer con el precio" value={bPriceMode} onChange={(e) => { setBPriceMode(e.target.value as typeof bPriceMode); setBPrice(""); }} className="min-h-11 rounded-md border border-ink/40 bg-white px-2 text-sm" data-testid="masivo-precio-modo">
                <option value="set">Fijar en USD</option>
                <option value="pct">Ajustar en %</option>
              </select>
              {bPriceMode === "set" ? <MoneyField currency="USD"><input aria-label="Precio en dólares" inputMode="decimal" autoComplete="off" value={bPrice} onChange={(e) => setBPrice(e.target.value)} placeholder="10,50" className="min-h-11 w-28 rounded-md border border-ink/40 bg-white px-3 text-base" data-testid="masivo-precio-valor" /></MoneyField>
                : <input aria-label="Porcentaje de ajuste" inputMode="decimal" autoComplete="off" value={bPrice} onChange={(e) => setBPrice(e.target.value)} placeholder="ej. 10 o -5" className="min-h-11 w-28 rounded-md border border-ink/40 bg-white px-3 text-base" data-testid="masivo-precio-valor" />}
              <button type="button" onClick={applyBulkPrice} className="min-h-11 rounded-lg border border-ink bg-white px-3 text-sm font-semibold hover:bg-gold" data-testid="masivo-precio-aplicar">Aplicar a {chosen.length}</button>
            </fieldset>
          </div>
        )}
        {bMsg && <p role="status" aria-live="polite" className={`mt-2 text-sm font-medium ${bMsg.ok ? "text-emerald" : "text-vermilion"}`} data-testid="masivo-mensaje">{bMsg.text}</p>}
      </div>

      <div data-stock-grid="" role="region" aria-label="Planilla editable de precios y stock" tabIndex={0} className="max-h-[72vh] overflow-auto rounded-lg border border-ink/20 bg-white focus-visible:outline-emerald">
        <table className="w-full min-w-[930px] table-fixed border-separate border-spacing-0 text-left text-sm" data-testid="admin-lista">
          <colgroup>
            <col className="w-10" /><col /><col className="w-[97px]" /><col className="w-[112px]" />
            <col className="w-[95px]" /><col className="w-[70px]" /><col className="w-[124px]" /><col className="w-[202px]" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-paper-2 text-xs text-ink">
            <tr>
              <th scope="col" className={cellTitle}><span className="sr-only">Selección</span></th>
              <th scope="col" className={cellTitle}>Producto</th>
              <th scope="col" className={cellTitle}>Idioma</th>
              <th scope="col" className={cellTitle}>Precio base</th>
              <th scope="col" className={cellTitle}>En pesos</th>
              <th scope="col" className={cellTitle} title="Stock en packs para accesorios">Stock</th>
              <th scope="col" className={cellTitle}>Estado</th>
              <th scope="col" className="border-b border-ink/20 px-2 py-2 text-left font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {(complete ? rows : rows.slice(0, 40)).map((r, index) => {
              const d = draftOf(r);
              const stock = parseStock(d.stock);
              const dirty = dirtyOf(r);
              const original = initial(r);
              const isArs = r.priceBase === "ars";
              const parsedUsd = d.usd.trim() === "" ? null : parseUsdInput(d.usd);
              const live = parsedUsd !== null && rate10k ? usdToArsMinor(parsedUsd, rate10k) : null;
              const priceEdited = isArs ? d.ars !== original.ars : d.usd.trim() !== original.usd.trim();
              const previewArs = isArs ? (/^\d{1,8}$/.test(d.ars) && Number(d.ars) > 0 ? Number(d.ars) * 100 : null) : live;
              const shownArs = priceEdited ? previewArs : r.arsMinor;
              const info = stateInfo[r.state];
              const locked = r.state === "retired";
              const msg = msgs[r.id];
              const menuOpen = openActions === r.id;
              const formId = "guardar-" + r.id;
              const actionsId = "acciones-" + r.id;
              const baseUnit = isArs ? "$" : "USD";
              const historyHref = "/admin/historial?tipo=precios&producto=" + encodeURIComponent(r.id);
              return (
                <Fragment key={r.id}>
                  <tr className={(dirty ? "bg-gold/15 " : index % 2 ? "bg-paper/50 " : "bg-white ") + "hover:bg-emerald/5 [&>td]:border-b [&>th]:border-b [&>td]:border-b-ink/15 [&>th]:border-b-ink/15"} data-testid={"admin-fila-" + r.id} data-state={r.state} data-dirty={dirty}>
                    <td className={cell + " text-center"}>
                      <input type="checkbox" checked={selected.has(r.id)} disabled={locked} onChange={() => toggle(r.id)} aria-label={"Seleccionar " + r.title} className="size-4 align-middle accent-emerald" data-testid="seleccionar" />
                    </td>
                    <th scope="row" className={cell + " font-normal"}>
                      <div className="flex items-center gap-2">
                        <div className="size-8 shrink-0 overflow-hidden rounded bg-paper-2" aria-hidden="true">
                          {r.thumb && <img src={r.thumb} alt="" width="32" height="32" className="h-full w-full object-contain" loading="lazy" />}
                        </div>
                        <div className="min-w-0">
                          <Link href={"/admin/productos/" + encodeURIComponent(r.id)} prefetch={false} className="block truncate font-semibold leading-tight hover:underline" title={r.title}>{r.title}</Link>
                          <p className="truncate text-[.69rem] leading-tight text-ink/75" title={[r.sku, r.kind, r.expansion].join(" · ")}><span className="font-mono">{r.sku}</span> · {r.kind}</p>
                          {r.offer && <p className="text-[.69rem] font-semibold leading-tight text-vermilion" data-testid="fila-oferta">En oferta: {r.offer}</p>}
                        </div>
                      </div>
                    </th>
                    <td className={cell + " text-xs"}>{r.language}</td>
                    <td className={cell}>
                      <div className="flex items-center gap-1">
                        <span className="shrink-0 text-[.65rem] font-semibold text-ink/70" title={isArs ? "Precio fijo en pesos" : "Precio base en dólares"}>{baseUnit}</span>
                        {isArs ? (
                          <input form={formId} aria-label={"Precio fijo en pesos (ARS): " + r.title} name="ars" inputMode="numeric" autoComplete="off" value={d.ars} disabled={locked || busy[r.id]} onChange={(e) => set(r, { ars: e.target.value.replace(/\D/g, "").slice(0, 8) })} className={field} data-testid="input-ars" />
                        ) : (
                          <input form={formId} aria-label={"Precio base en USD: " + r.title} name="usd" inputMode="decimal" autoComplete="off" value={d.usd} disabled={locked || busy[r.id]} onChange={(e) => set(r, { usd: e.target.value })} placeholder="—" className={field} data-testid="input-usd" />
                        )}
                      </div>
                    </td>
                    <td className={cell + " whitespace-nowrap text-right font-semibold tabular-nums"} data-testid="ars" aria-live={priceEdited ? "polite" : undefined}>
                      {shownArs !== null ? <>{priceEdited && "→ "}{formatARS(shownArs)}</> : <span className="text-xs font-normal text-ink/70">{!isArs && (priceEdited ? parsedUsd !== null : r.usdMinor !== null) ? "Sin cotización" : "Pendiente"}</span>}
                    </td>
                    <td className={cell}>
                      <div className="unit-control">
                      <button type="button" className="hidden" aria-label={"Restar una unidad de " + r.title} disabled={locked || busy[r.id] || !stock} onClick={() => set(r, { stock: String((stock ?? 0) - 1) })}>−</button>
                      <input form={formId} aria-label={(r.packSize ? "Stock disponible — packs de " + r.packSize : "Stock") + ": " + r.title} name="stock" inputMode="numeric" autoComplete="off" value={d.stock} disabled={locked || busy[r.id]} onChange={(e) => set(r, { stock: e.target.value })} placeholder="—" className={field} data-testid="input-stock" />
                      <button type="button" className="hidden" aria-label={"Sumar una unidad de " + r.title} disabled={locked || busy[r.id] || stock === undefined || stock === 9999999} onClick={() => set(r, { stock: String((stock ?? 0) + 1) })}>+</button>
                      </div>
                    </td>
                    <td className={cell}>
                      <span className={"inline-block rounded-full px-2 py-0.5 text-[.68rem] font-semibold ring-1 " + info.cls} data-testid="estado" title={info.help}>{info.label}</span>
                      <div className="mt-0.5 flex flex-wrap gap-x-1 text-[.65rem] leading-tight text-ink/75">
                        {r.packSize && <span title={"El stock se carga en packs de " + r.packSize + " unidades."} data-testid="ayuda-packs">Pack ×{r.packSize}</span>}
                        {Boolean(r.incoming) && <span title={"Próximamente · " + r.incoming + " u."}>+{r.incoming} en camino</span>}
                        {r.lowStock && lowThreshold > 0 && !dirty && <span data-testid="stock-bajo" className="font-semibold">Stock bajo</span>}
                      </div>
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1.5">
                        <form id={formId} onSubmit={(e) => { e.preventDefault(); if (dirty && !locked && !busy[r.id]) void saveRow(r).then((saved) => { if (saved) router.refresh(); }); }} noValidate>
                          <button type="submit" disabled={!dirty || busy[r.id] || locked} className="min-h-8 rounded bg-emerald px-2 text-xs font-semibold text-paper hover:bg-emerald-2 disabled:opacity-50" data-testid="guardar-fila">
                            {busy[r.id] ? "…" : msg?.ok ? <span role="status" data-testid="mensaje" title={msg.text}>{msg.text.length > 14 ? <><span aria-hidden="true">Listo</span><span className="sr-only">{msg.text}</span></> : msg.text}</span> : "Guardar"}
                          </button>
                        </form>
                        <Link href={historyHref} prefetch={false} className="inline-flex min-h-8 items-center px-1 text-xs font-semibold underline underline-offset-2" aria-label={"Historial de precios de " + r.title} data-testid="historial-precios">Historial</Link>
                        <button type="button" aria-label={"Más acciones para " + r.title} aria-expanded={menuOpen} aria-controls={menuOpen ? actionsId : undefined} onClick={() => setOpenActions(menuOpen ? null : r.id)} className="min-h-8 rounded border border-ink/20 px-2 text-xs font-semibold hover:bg-paper-2">Más</button>
                      </div>
                      {msg && !msg.ok && <p role="alert" className="mt-1 text-xs font-medium text-vermilion" data-testid="mensaje">{msg.text}</p>}
                    </td>
                  </tr>
                  {menuOpen && <tr className="bg-paper/60" id={actionsId}>
                    <td colSpan={8} className="border-b border-ink/15 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
                        <Link href={"/admin/productos/" + encodeURIComponent(r.id)} prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium underline underline-offset-4" data-testid="editar-ficha">Editar ficha y fotos</Link>
                        {!locked && <Link href={"/admin/precios-mayoristas?q=" + encodeURIComponent(r.id)} prefetch={false} className="inline-flex min-h-9 items-center text-sm font-medium underline underline-offset-4">Precio mayorista</Link>}
                        {!locked && r.state !== "hidden" && r.state !== "draft" && (
                          <button type="button" onClick={() => hideProduct(r)} disabled={busy[r.id]} aria-label={"Quitar " + r.title + " de la tienda"} className="min-h-9 text-sm font-medium text-vermilion underline underline-offset-4 disabled:opacity-50">Quitar de la tienda</button>
                        )}
                        {r.usdMinor !== null && r.arsMinor === null && <span className="text-xs text-ink/75">Precio base {formatUSD(r.usdMinor)} · sin cotización utilizable.</span>}
                      </div>
                    </td>
                  </tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
