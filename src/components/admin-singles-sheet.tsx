"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { formatUSD, parseUsdInput, usdInputText } from "@/features/fx/convert";
import { MISSING_PRICE } from "@/features/singles/revision";
import type { SingleSheetRow } from "@/features/singles/panel";

/**
 * Planilla de publicación masiva (solo panel). Columnas: Foto | Carta | Grado | Costo USD | Precio venta USD | Margen | Estado.
 * Los precios se editan en la tabla (Enter pasa a la siguiente), se guardan como borrador o se publican; nada se publica con errores (el servidor lo vuelve a
 * verificar). El análisis con IA va de a UNA carta por pedido, con progreso y reintento individual: nada se manda al proveedor sin apretar el botón.
 */
type Msg = { ok: boolean; text: string } | null;

async function post(body: unknown) {
  const res = await fetch("/api/admin/singles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "No se pudo completar. Intentá de nuevo.");
  return data;
}

const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`);
const STATUS_TONE: Record<string, string> = {
  borrador: "bg-ink/5 text-ink", publicado: "bg-emerald text-paper", proximamente: "bg-lime/70 text-ink", reservado: "bg-amber-200 text-ink", vendido: "bg-ink text-paper", excluido: "bg-ink/10 text-ink/60 line-through",
};

export function AdminSinglesSheet({ rows, aiConfigured, aiSimulated }: { rows: SingleSheetRow[]; aiConfigured: boolean; aiSimulated: boolean }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: string[]; label?: string } | null>(null);
  const [rowErr, setRowErr] = useState<Record<string, string>>({});
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});

  const priceOf = (r: SingleSheetRow) => (r.id in prices ? parseUsdInput(prices[r.id]) : r.priceUsdMinor);
  const errorsOf = (r: SingleSheetRow) => {
    if (!(r.id in prices)) return r.errors;
    const errors = r.errors.filter(e => e !== MISSING_PRICE);
    if (priceOf(r) === null) errors.unshift(prices[r.id].trim() ? "Precio inválido." : MISSING_PRICE);
    return errors;
  };
  const visible = rows.filter(r => !onlyErrors || errorsOf(r).length || rowErr[r.id]);
  const dirty = rows.filter((r) => r.id in prices && parseUsdInput(prices[r.id]) !== r.priceUsdMinor && (prices[r.id].trim() === "" || parseUsdInput(prices[r.id]) !== null));
  const invalid = rows.filter((r) => r.id in prices && prices[r.id].trim() !== "" && parseUsdInput(prices[r.id]) === null);

  const sel = rows.filter((r) => selected.has(r.id));
  const summary = useMemo(() => {
    let cost = 0, revenue = 0, profit = 0, withBoth = 0, revenueBoth = 0;
    for (const r of sel) {
      const p = priceOf(r);
      const c = r.cost.finalUsdMinor;
      if (c !== null) cost += c;
      if (p !== null) revenue += p;
      if (p !== null && c !== null) { profit += p - c; withBoth++; revenueBoth += p; }
    }
    return { cost, revenue, profit, margin: revenueBoth ? (profit / revenueBoth) * 100 : null, withBoth,
      ready: rows.filter((r) => r.display === "borrador" && errorsOf(r).length === 0 && priceOf(r) !== null).length,
      review: rows.filter((r) => r.display === "borrador" && errorsOf(r).length > 0).length,
      provisional: sel.filter((r) => r.cost.kind !== "definitivo").length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, prices, rows]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allVisible = visible.length > 0 && visible.every((r) => selected.has(r.id));

  async function savePrices(): Promise<boolean> {
    if (invalid.length) { setMsg({ ok: false, text: `Revisá ${invalid.length} precio(s): escribí dólares, por ejemplo 65 o 65,50.` }); return false; }
    if (!dirty.length) return true;
    await post({ op: "precios", prices: dirty.map((r) => ({ id: r.id, priceUsdMinor: parseUsdInput(prices[r.id]) })) });
    return true;
  }

  async function run(label: string, fn: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
      setPrices({});
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : `No se pudo ${label}.` });
    } finally {
      setBusy(false);
    }
  }

  /** Copia el precio sugerido (57 % de margen sobre el precio de venta) a las seleccionadas: solo completa los campos; se guarda con «Guardar borradores» o al publicar. */
  function useSuggested() {
    const targets = sel.filter((r) => r.suggestedPriceUsdMinor !== null && r.display !== "vendido");
    setPrices((s) => ({ ...s, ...Object.fromEntries(targets.map((r) => [r.id, usdInputText(r.suggestedPriceUsdMinor)])) }));
    setMsg({ ok: true, text: `Completaste ${targets.length} precio(s) con el sugerido. Revisalos y apretá «Guardar borradores» o publicá.` });
  }

  const saveDrafts = () => run("guardar", async () => { const n = dirty.length; await savePrices(); return n ? `Guardaste ${n} precio(s). Nada se publicó.` : "No había cambios de precio."; });
  const act = (action: string, okText: string) => run(action, async () => {
    if (!(await savePrices())) throw new Error("Revisá los precios marcados.");
    const r = await post({ op: "accion", ids: [...selected], action });
    const errs: Record<string, string> = {};
    for (const f of r.failed as Array<{ id: string; message: string }>) errs[f.id] = f.message;
    setRowErr(errs);
    return `${okText}: ${r.done.length}.${r.failed.length ? ` No se pudieron ${r.failed.length} (ver el detalle en cada fila).` : ""}`;
  });

  /** «Recortar con IA» para la selección: una carta por pedido (foto principal), con progreso. Las que no se encuentren quedan como estaban. */
  async function cropAll(ids: string[]) {
    if (!aiConfigured) { setMsg({ ok: false, text: "Falta configurar ANTHROPIC_API_KEY: el recorte con IA está desactivado. Podés recortar a mano en cada carta." }); return; }
    setBusy(true);
    setMsg(null);
    const failed: string[] = [];
    let skipped = 0;
    const errs: Record<string, string> = { ...rowErr };
    setProgress({ done: 0, total: ids.length, failed, label: "Recortando" });
    for (const [k, id] of ids.entries()) {
      try {
        const r = await post({ op: "recortar_ia", id });
        if (!r.applied) { skipped++; errs[id] = r.note ?? "No se encontró el producto: recortala a mano."; } else delete errs[id];
      } catch (e) {
        failed.push(id);
        errs[id] = e instanceof Error ? e.message : "No se pudo recortar.";
        if (/ANTHROPIC_API_KEY/.test(errs[id])) { setRowErr(errs); setProgress(null); setBusy(false); setMsg({ ok: false, text: errs[id] }); return; }
      }
      setProgress({ done: k + 1, total: ids.length, failed: [...failed], label: "Recortando" });
    }
    setRowErr(errs);
    setBusy(false);
    setMsg({ ok: failed.length === 0, text: `Recortadas ${ids.length - failed.length - skipped} de ${ids.length}.${skipped ? ` ${skipped} sin producto claro (recortalas a mano).` : ""}${failed.length ? " Las que fallaron se pueden reintentar." : ""}` });
    router.refresh();
  }

  async function analyze(ids: string[], force = false) {
    if (!aiConfigured) { setMsg({ ok: false, text: "Falta configurar ANTHROPIC_API_KEY: el reconocimiento con IA está desactivado. Podés completar los datos a mano." }); return; }
    setBusy(true);
    setMsg(null);
    const failed: string[] = [];
    const errs: Record<string, string> = { ...rowErr };
    setProgress({ done: 0, total: ids.length, failed });
    for (const [k, id] of ids.entries()) {
      try {
        await post({ op: "analizar", id, force });
        delete errs[id];
      } catch (e) {
        failed.push(id);
        errs[id] = e instanceof Error ? e.message : "No se pudo analizar.";
        if (/ANTHROPIC_API_KEY/.test(errs[id])) { setRowErr(errs); setProgress(null); setBusy(false); setMsg({ ok: false, text: errs[id] }); return; }
      }
      setProgress({ done: k + 1, total: ids.length, failed: [...failed] });
    }
    setRowErr(errs);
    setBusy(false);
    setMsg({ ok: failed.length === 0, text: `Analizadas ${ids.length - failed.length} de ${ids.length}.${failed.length ? " Las que fallaron se pueden reintentar una por una." : ""} Revisá los datos marcados antes de publicar.` });
    router.refresh();
  }

  function onPriceKey(e: React.KeyboardEvent<HTMLInputElement>, id: string) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const k = visible.findIndex((r) => r.id === id);
    const next = visible.slice(k + 1).find((r) => r.display !== "vendido");
    if (next) inputs.current[next.id]?.focus();
    else (e.target as HTMLInputElement).blur();
  }

  const storiesHref = `/admin/marketing/historias?singles=${[...selected].join(",")}`;
  const btn = "min-h-11 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div data-testid="singles-planilla">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" data-testid="singles-resumen">
        {[
          ["Seleccionadas", String(sel.length)],
          ["Costo total", formatUSD(summary.cost) + (summary.provisional ? " *" : "")],
          ["Ingreso potencial", formatUSD(summary.revenue)],
          ["Ganancia potencial", formatUSD(summary.profit)],
          ["Margen promedio", pct(summary.margin)],
          ["Listas para publicar", String(summary.ready)],
          ["Pendientes de revisión", String(summary.review)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-lg border border-ink/15 bg-white px-3 py-2">
            <dt className="text-[.65rem] font-bold uppercase tracking-[.12em] text-ink/60">{k}</dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-xs text-ink/60">Margen promedio ponderado por precio, sobre las seleccionadas con precio y costo. {summary.provisional ? "* Incluye costos provisionales o pendientes." : ""} Precio en dólares; el costo se pasa a dólares con la cotización de cada compra.</p>

      <div className="sticky top-0 z-10 -mx-4 mt-3 flex flex-wrap items-center gap-2 border-y border-ink/10 bg-paper/95 px-4 py-2 backdrop-blur">
        <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="size-5" checked={allVisible} onChange={() => setSelected(allVisible ? new Set() : new Set(visible.map((r) => r.id)))} />
          Todas
        </label>
        <button type="button" disabled={busy || !selected.size} onClick={() => analyze([...selected])} className={`${btn} border border-ink/30 bg-white hover:border-emerald`}>Analizar con IA</button>
        <button type="button" disabled={busy || !selected.size} onClick={() => cropAll([...selected])} className={`${btn} border border-ink/30 bg-white hover:border-emerald`} data-testid="singles-recorte-ia">Recortar fotos con IA</button>
        {rows.some((r) => r.suggestedPriceUsdMinor !== null) && (
          <button type="button" disabled={busy || !sel.some((r) => r.suggestedPriceUsdMinor !== null && r.display !== "vendido")} onClick={useSuggested} className={`${btn} border border-ink/30 bg-white hover:border-emerald`}>Usar precio sugerido</button>
        )}
        <button type="button" disabled={busy || (!dirty.length && !invalid.length)} onClick={saveDrafts} className={`${btn} border border-ink/30 bg-white hover:border-emerald`}>Guardar borradores{dirty.length ? ` (${dirty.length})` : ""}</button>
        <button type="button" disabled={busy || !selected.size} onClick={() => act("publicar", "Publicadas")} className={`${btn} bg-emerald text-paper hover:bg-ink`}>Publicar seleccionadas</button>
        <button type="button" disabled={busy || !selected.size} onClick={() => act("excluir", "Excluidas")} className={`${btn} border border-ink/30 bg-white`}>Excluir</button>
        <label className="inline-flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} />
          Solo con errores
        </label>
        {selected.size > 0 ? (
          <Link href={storiesHref} prefetch={false} data-testid="singles-historias" className="inline-flex min-h-11 items-center px-1 text-sm font-semibold underline underline-offset-4">Generar historias de Instagram ({selected.size})</Link>
        ) : (
          <span className="inline-flex min-h-11 items-center px-1 text-sm text-ink/50" title="Elegí cartas primero">Generar historias de Instagram</span>
        )}
      </div>
      {aiSimulated && <p className="mt-2 rounded-md bg-lime/30 px-3 py-2 text-sm">Lectura con IA SIMULADA (vista local): no se envía nada a ningún proveedor.</p>}
      {!aiConfigured && <p className="mt-2 rounded-md bg-amber-100 px-3 py-2 text-sm">Falta configurar ANTHROPIC_API_KEY: el reconocimiento con IA está desactivado. Podés completar cada carta a mano.</p>}
      {progress && busy && <p role="status" className="mt-2 text-sm font-semibold">{progress.label ?? "Analizando"} {progress.done} de {progress.total}…{progress.failed.length ? ` (${progress.failed.length} con error)` : ""}</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 rounded-md px-3 py-2 text-sm ${msg.ok ? "bg-emerald/10 text-ink" : "bg-red-50 text-red-800"}`}>{msg.text}</p>}

      {visible.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70">{onlyErrors ? "Ninguna carta tiene errores." : "No hay cartas en esta vista."}</p>
      ) : (
        <div className="mt-3 overflow-hidden rounded-xl border border-ink/15 bg-white">
          <div className="hidden grid-cols-[2rem_4rem_minmax(0,2.4fr)_6rem_7rem_8rem_6rem_7rem_4.5rem] gap-2 border-b border-ink/10 bg-ink/5 px-3 py-2 text-[.65rem] font-bold uppercase tracking-[.12em] text-ink/60 lg:grid">
            <span /><span>Foto</span><span>Carta</span><span>Grado</span><span>Costo USD</span><span>Precio venta USD</span><span>Margen</span><span>Estado</span><span />
          </div>
          <ul>
            {visible.map((r) => {
              const p = priceOf(r);
              const c = r.cost.finalUsdMinor;
              const m = p !== null && c !== null ? { profit: p - c, pct: ((p - c) / p) * 100 } : null;
              const err = rowErr[r.id];
              const errors = errorsOf(r);
              const bad = r.id in prices && prices[r.id].trim() !== "" && parseUsdInput(prices[r.id]) === null;
              return (
                <li key={r.id} data-testid="singles-fila" className="grid grid-cols-[2rem_4rem_minmax(0,1fr)] gap-x-2 gap-y-1 border-b border-ink/10 px-3 py-2 last:border-0 lg:grid-cols-[2rem_4rem_minmax(0,2.4fr)_6rem_7rem_8rem_6rem_7rem_4.5rem] lg:items-center">
                  <input type="checkbox" aria-label={`Elegir ${r.title}`} className="mt-1 size-5 lg:mt-0" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                  <Link href={`/admin/singles/${r.id}`} className="row-span-2 block lg:row-span-1">
                    {r.thumb
                      ? // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.thumb} alt="" loading="lazy" className="h-20 w-15 rounded border border-ink/10 bg-paper object-contain" />
                      : <span className="grid h-20 w-15 place-items-center rounded border border-dashed border-ink/30 text-[.6rem] text-ink/50">Sin foto</span>}
                  </Link>
                  <div className="min-w-0">
                    <Link href={`/admin/singles/${r.id}`} className="block truncate font-semibold hover:underline">{r.title}</Link>
                    <p className="truncate text-xs text-ink/60">
                      {r.purchase ? <>Compra #{r.purchase.number} · unidad {r.unitIndex}</> : "Desde fotografías"}
                      {r.photoIsReference && " · foto de referencia"}
                      {r.reservedFor && ` · reservada: ${r.reservedFor}`}
                    </p>
                    {(errors.length > 0 || err) && <p className="mt-0.5 text-xs text-red-700">{err ?? errors[0]}{!err && errors.length > 1 ? ` (+${errors.length - 1})` : ""}</p>}
                    {!errors.length && !err && r.warnings.length > 0 && <p className="mt-0.5 truncate text-xs text-amber-800" title={r.warnings.join(" ")}>{r.warnings[0]}</p>}
                  </div>
                  <div className="col-start-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm lg:contents">
                    <span className="font-semibold lg:font-normal">{r.gradeText ?? "—"}</span>
                    <span className="tabular-nums" title={r.cost.missing.join(" · ")}>
                      <span className="lg:hidden">Costo </span>{c !== null ? formatUSD(c) : "Pendiente"}
                      {r.cost.kind === "provisional" && <span className="ml-1 rounded bg-amber-100 px-1 text-[.65rem] font-semibold">Costo provisional</span>}
                    </span>
                    <span className="flex flex-col gap-0.5">
                    <label className="flex items-center gap-1">
                      <span className="sr-only">Precio de venta en dólares de {r.title}</span>
                      <span className="text-xs text-ink/60">USD</span>
                      <input
                        ref={(el) => { inputs.current[r.id] = el; }}
                        inputMode="decimal" enterKeyHint="next" disabled={r.display === "vendido"}
                        value={r.id in prices ? prices[r.id] : usdInputText(r.priceUsdMinor)}
                        onChange={(e) => setPrices((s) => ({ ...s, [r.id]: e.target.value }))}
                        onKeyDown={(e) => onPriceKey(e, r.id)}
                        aria-invalid={bad || undefined}
                        className={`min-h-10 w-24 rounded-md border bg-white px-2 text-right text-base tabular-nums ${bad ? "border-red-600" : "border-ink/40"} focus:border-emerald focus:outline-none focus:ring-2 focus:ring-emerald/30`}
                      />
                    </label>
                    {r.suggestedPriceUsdMinor !== null && r.display !== "vendido" && (
                      <span className="text-xs text-ink/70" data-testid="singles-sugerido">
                        <span title="57 % de margen sobre el precio de venta, calculado con el costo de la carta">Sugerido {formatUSD(r.suggestedPriceUsdMinor)}{r.cost.kind === "provisional" ? " (costo provisional)" : ""}</span>
                        {p !== r.suggestedPriceUsdMinor && <> · <button type="button" className="min-h-6 font-semibold text-emerald underline underline-offset-2" onClick={() => setPrices((s) => ({ ...s, [r.id]: usdInputText(r.suggestedPriceUsdMinor) }))}>Usar</button></>}
                      </span>
                    )}
                    </span>
                    <span className={`tabular-nums ${m && m.profit < 0 ? "text-red-700" : ""}`}>{m ? <>{pct(m.pct)} <span className="text-xs text-ink/60">({formatUSD(m.profit)})</span></> : "—"}</span>
                    <span><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[r.display]}`}>{r.displayLabel}</span></span>
                    <span className="flex flex-wrap gap-1">
                      {r.display !== "vendido" && (
                        <button type="button" disabled={busy} onClick={() => analyze([r.id], r.aiStatus === "analizado")} title={r.aiStatus === "analizado" ? "Volver a identificar con IA" : "Identificar con IA"} className="min-h-10 rounded-md border border-ink/20 px-2 text-xs hover:border-emerald disabled:opacity-50">
                          {r.aiStatus === "analizado" ? "Reintentar" : "IA"}
                        </button>
                      )}
                      <Link href={`/admin/singles/${r.id}`} className="inline-flex min-h-10 items-center rounded-md border border-ink/20 px-2 text-xs hover:border-emerald">Editar</Link>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
