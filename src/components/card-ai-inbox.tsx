"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHARGE_KINDS, parseArAmount, type ChargeKind } from "@/features/contabilidad/card-parse";

export type AiFile = { id: string; filename: string; reading: { id: string; createdAt: number; model: string; proposals: number; notes: string | null } | null; lastError: string | null };
export type AiProposal = {
  id: number; readingId: string; filename: string; kind: ChargeKind; occurredOn: string | null; description: string; merchant: string | null;
  installmentNo: number | null; installmentTotal: number | null; amountMinor: number | null; currency: "ARS" | "USD";
  confidence: "alta" | "media" | "baja"; doubt: string | null; suggestedCategory: string | null; possibleDuplicate: boolean; similarExpense: string | null;
  status: "pendiente" | "confirmada" | "descartada"; business: boolean | null; inCosts: boolean | null; category: string | null; expenseId: string | null; discardReason: string | null;
};
export type AiReadingTotal = { readingId: string; filename: string; currency: "ARS" | "USD"; printed: number; proposed: number };

const CATEGORIES: Record<string, string> = { general: "General", publicidad: "Publicidad", mercaderia: "Mercadería", envio: "Envíos", impuestos: "Impuestos" };
const COST_KINDS = ["consumo", "cuota", "impuesto", "comision"];
const fmt = (m: number, cur: string) => `${cur === "USD" ? "US$" : "$"} ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toText = (m: number | null) => (m === null ? "" : (m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2 }));
const cell = "min-h-10 w-full rounded border border-ink/30 bg-white px-2 text-sm";
const conf = { alta: ["Lectura segura", "bg-emerald/15 text-emerald"], media: ["Revisar", "bg-gold/30 text-ink"], baja: ["Dudosa: completá vos", "bg-vermilion/10 text-vermilion"] } as const;

type Draft = { kind: ChargeKind; occurredOn: string; description: string; merchant: string; cuota: string; amount: string; currency: "ARS" | "USD"; business: "" | "si" | "no"; inCosts: boolean; category: string; ars: string; allowDuplicate: boolean };

const draftOf = (p: AiProposal): Draft => ({
  kind: p.kind, occurredOn: p.occurredOn ?? "", description: p.description, merchant: p.merchant ?? "", cuota: p.installmentNo ? `${p.installmentNo}/${p.installmentTotal}` : "",
  amount: toText(p.amountMinor), currency: p.currency, business: "", inCosts: false, category: p.suggestedCategory ?? "general", ars: "", allowDuplicate: false,
});

/** Qué le falta a una propuesta para poder confirmarla (en palabras del dueño). */
function missing(d: Draft): string | null {
  if (!d.occurredOn) return "falta la fecha";
  if (!d.description.trim()) return "falta el concepto";
  const a = parseArAmount(d.amount);
  if (a.minor === null || a.minor === 0) return "falta el importe";
  if (d.cuota && !/^\d{1,2}\/\d{1,2}$/.test(d.cuota.trim())) return "la cuota va como 2/6";
  if (!d.business) return "elegí si es del negocio";
  if (d.business === "si" && d.inCosts) {
    if (!COST_KINDS.includes(d.kind) || a.minor < 0) return "solo un consumo, cuota, impuesto o comisión positivo figura en costos";
    if (d.currency === "USD" && !(parseArAmount(d.ars).minor ?? 0)) return "indicá los pesos que representa";
  }
  return null;
}

/**
 * Bandeja de lectura con IA. Leer un archivo crea PROPUESTAS; nada se registra hasta que el dueño tilda y confirma cada una:
 * «¿Es gasto del negocio?» y, si lo es, «Figura en costos». Solo esa última crea un gasto (con «Registrar este gasto»).
 */
export function CardAiInbox({ cycleId, status, files, proposals, totals }: {
  cycleId: string; status: { configured: boolean; simulated: boolean; model: string }; files: AiFile[]; proposals: AiProposal[]; totals: AiReadingTotal[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = proposals.filter((p) => p.status === "pendiente");
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const draft = (p: AiProposal) => drafts[p.id] ?? draftOf(p);
  const edit = (p: AiProposal, patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [p.id]: { ...draft(p), ...patch } }));
  const [dupAsk, setDupAsk] = useState<number[]>([]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/contabilidad/tarjetas/ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cycleId, ...body }) });
    const data = await res.json().catch(() => null);
    return { res, data };
  }

  async function read(f: AiFile, force: boolean) {
    if (busy) return;
    if (force && !window.confirm(`¿Volver a leer «${f.filename}»? Se envía otra vez al proveedor y las propuestas pendientes de la lectura anterior se descartan.`)) return;
    setBusy(`leer-${f.id}`); setMsg(null);
    try {
      const { res, data } = await post({ action: "read", fileId: f.id, force });
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No se pudo leer el archivo." }); return; }
      setMsg({ ok: true, text: data.replayed ? "Ese archivo ya estaba leído: no se volvió a enviar." : `Listo: ${data.proposals} ${data.proposals === 1 ? "propuesta" : "propuestas"} en la bandeja. Todavía no se registró nada.` });
      router.refresh();
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá." }); } finally { setBusy(null); }
  }

  function payload(p: AiProposal) {
    const d = draft(p);
    const m = /^(\d{1,2})\/(\d{1,2})$/.exec(d.cuota.trim());
    return {
      proposalId: p.id, business: d.business === "si", inCosts: d.business === "si" && d.inCosts, category: d.business === "si" && d.inCosts ? d.category : null,
      kind: d.kind, occurredOn: d.occurredOn, description: d.description, merchant: d.merchant || null, installmentNo: m ? Number(m[1]) : null, installmentTotal: m ? Number(m[2]) : null,
      amountMinor: parseArAmount(d.amount).minor, currency: d.currency, arsAmountMinor: d.currency === "USD" && d.inCosts ? parseArAmount(d.ars).minor : null, allowDuplicate: d.allowDuplicate,
    };
  }

  async function confirmOne(p: AiProposal): Promise<boolean> {
    const { res, data } = await post({ action: "confirm", ...payload(p) });
    if (res.status === 409 && data?.error?.details?.duplicate) { setDupAsk((x) => [...new Set([...x, p.id])]); setMsg({ ok: false, text: data.error.message }); return false; }
    if (!res.ok) { setMsg({ ok: false, text: `«${p.description}»: ${data?.error?.message ?? "no se pudo confirmar."}` }); return false; }
    return true;
  }

  async function confirm(list: AiProposal[]) {
    if (busy || !list.length) return;
    setBusy("confirmar"); setMsg(null);
    let ok = 0, costs = 0;
    try {
      for (const p of list) {
        if (!(await confirmOne(p))) break;
        ok++; if (draft(p).business === "si" && draft(p).inCosts) costs++;
      }
      if (ok) {
        setMsg((m) => m && !m.ok ? m : { ok: true, text: `Confirmadas ${ok}. ${costs ? `Se registraron ${costs} ${costs === 1 ? "gasto" : "gastos"} en Contabilidad.` : "No se creó ningún gasto."}` });
        setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !list.some((p) => p.id === Number(id)))));
      }
      router.refresh();
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá: lo ya confirmado no se duplica." }); } finally { setBusy(null); }
  }

  async function discard(p: AiProposal) {
    if (busy) return;
    setBusy(`descartar-${p.id}`); setMsg(null);
    try {
      const { res, data } = await post({ action: "discard", proposalId: p.id, reason: "No es un cargo real (error de lectura o repetido)" });
      setMsg(res.ok ? { ok: true, text: "Propuesta descartada. No se registró nada." } : { ok: false, text: data?.error?.message ?? "No se pudo descartar." });
      router.refresh();
    } finally { setBusy(null); }
  }

  const ready = pending.filter((p) => !missing(draft(p)) && (!p.possibleDuplicate || draft(p).allowDuplicate));
  const decided = proposals.filter((p) => p.status !== "pendiente");

  return <section className="mt-6 rounded-xl border border-emerald/40 bg-white p-4" aria-labelledby="h-ia" data-testid="bandeja-ia">
    <h2 id="h-ia" className="text-lg font-semibold">Leer con IA y revisar los asientos</h2>
    <p className="mt-1 max-w-3xl text-sm text-ink/75">La IA lee la captura, el PDF o el comprobante y <b>propone</b> los asientos: fecha, comercio, importe, moneda y cuotas. Nada se registra hasta que tildes cada uno: si es gasto del negocio y si figura en los costos.</p>
    {status.simulated
      ? <p className="mt-2 rounded-lg border border-gold bg-gold/15 p-2 text-sm font-semibold" data-testid="ia-simulada">Lector SIMULADO de la vista local: las propuestas son de ejemplo y no se envía nada a ningún proveedor.</p>
      : status.configured
        ? <p className="mt-2 rounded-lg border border-ink/15 bg-paper p-2 text-xs">Proveedor: Claude Haiku 5.5, de Anthropic (elegido por vos el 10/12/2026). Al tocar «Leer con IA», ese archivo se envía a Anthropic para leerlo; no se envía nada por tu cuenta. Las propuestas pueden tener errores: revisalas contra el resumen.</p>
        : <p className="mt-2 rounded-lg border border-gold bg-gold/15 p-2 text-sm" data-testid="ia-sin-clave">La lectura con IA está desactivada: falta cargar la clave <code>ANTHROPIC_API_KEY</code> en las variables de Netlify. Mientras tanto, cargá las filas a mano o con el CSV.</p>}

    <div className="mt-3">
      <p className="text-sm font-semibold">1. Archivos subidos al ciclo</p>
      {files.length === 0 ? <p className="mt-1 text-sm text-ink/70">Todavía no subiste capturas ni PDF. Subilos en «Cargar el resumen» y aparecen acá.</p>
        : <ul className="mt-1 divide-y divide-ink/10 text-sm" data-testid="archivos-ia">{files.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span><a href={`/api/admin/contabilidad/tarjetas/archivo/${f.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{f.filename}</a>
            <span className="ml-2 text-xs text-ink/70">{f.reading ? `Leído el ${new Date(f.reading.createdAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" })} · ${f.reading.proposals} ${f.reading.proposals === 1 ? "propuesta" : "propuestas"}` : "Sin leer"}</span>
            {f.reading?.notes && <span className="block text-xs text-ink/70">Nota del lector: {f.reading.notes}</span>}
            {f.lastError && !f.reading && <span className="block text-xs text-vermilion">Último intento: {f.lastError}</span>}
          </span>
          <button type="button" disabled={!status.configured || busy !== null} onClick={() => read(f, Boolean(f.reading))} className={f.reading ? "min-h-10 rounded-lg border border-ink/30 px-3 text-xs font-semibold disabled:opacity-40" : "min-h-10 rounded-lg bg-emerald px-4 text-sm font-semibold text-paper disabled:opacity-40"}>
            {busy === `leer-${f.id}` ? "Leyendo… (puede tardar unos segundos)" : f.reading ? "Volver a leer" : "Leer con IA"}
          </button>
        </li>)}</ul>}
    </div>

    {totals.filter((t) => t.printed !== t.proposed).map((t) => <p key={`${t.readingId}-${t.currency}`} className="mt-2 rounded bg-gold/20 p-2 text-xs font-semibold">«{t.filename}»: el total impreso que leyó la IA ({fmt(t.printed, t.currency)}) no coincide con la suma de sus propuestas ({fmt(t.proposed, t.currency)}). Puede faltar una página, haber una fila mal leída o un saldo anterior.</p>)}

    <div className="mt-4">
      <p className="text-sm font-semibold">2. Bandeja de propuestas ({pending.length} sin decidir)</p>
      {pending.length === 0 && <p className="mt-1 text-sm text-ink/70">No hay propuestas pendientes.</p>}
      <ol className="mt-2 grid gap-3" data-testid="propuestas-ia">{pending.map((p) => {
        const d = draft(p);
        const why = missing(d);
        const [label, tone] = conf[p.confidence];
        return <li key={p.id} className={`min-w-0 rounded-lg border p-3 ${p.possibleDuplicate || dupAsk.includes(p.id) ? "border-gold bg-gold/10" : "border-ink/15"}`} data-testid={`propuesta-${p.id}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 font-semibold ${tone}`}>{label}</span><span className="text-ink/60">de «{p.filename}»</span>{p.doubt && <span className="text-vermilion">{p.doubt}</span>}</div>
          <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-[9.5rem_minmax(12rem,2fr)_minmax(8rem,1fr)_4.5rem_8rem_5.5rem_9.5rem]">
            <label className="block min-w-0 text-xs">Fecha<input type="date" className={`${cell} ${!d.occurredOn ? "border-vermilion bg-vermilion/10" : ""}`} value={d.occurredOn} onChange={(e) => edit(p, { occurredOn: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Concepto<input className={cell} value={d.description} maxLength={200} onChange={(e) => edit(p, { description: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Comercio<input className={cell} value={d.merchant} maxLength={120} onChange={(e) => edit(p, { merchant: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Cuota<input className={cell} value={d.cuota} placeholder="—" onChange={(e) => edit(p, { cuota: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Importe<input className={`${cell} text-right ${parseArAmount(d.amount).minor === null ? "border-vermilion bg-vermilion/10" : ""}`} value={d.amount} placeholder="Escribilo" onChange={(e) => edit(p, { amount: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Moneda<select className={cell} value={d.currency} onChange={(e) => edit(p, { currency: e.target.value as "ARS" | "USD" })}><option value="ARS">ARS</option><option value="USD">USD</option></select></label>
            <label className="block min-w-0 text-xs">Tipo<select className={cell} value={d.kind} onChange={(e) => edit(p, { kind: e.target.value as ChargeKind })}>{Object.entries(CHARGE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-2 text-sm">
            <fieldset className="flex flex-wrap items-center gap-3"><legend className="sr-only">¿Es gasto del negocio?</legend><span className="font-semibold">¿Gasto del negocio?</span>
              <label className="flex min-h-10 items-center gap-1"><input type="radio" name={`neg-${p.id}`} checked={d.business === "si"} onChange={() => edit(p, { business: "si" })} /> Sí</label>
              <label className="flex min-h-10 items-center gap-1"><input type="radio" name={`neg-${p.id}`} checked={d.business === "no"} onChange={() => edit(p, { business: "no", inCosts: false })} /> No, es personal</label>
            </fieldset>
            {d.business === "si" && <label className="flex min-h-10 items-center gap-2 font-semibold"><input type="checkbox" checked={d.inCosts} onChange={(e) => edit(p, { inCosts: e.target.checked })} /> Figura en los costos</label>}
            {d.business === "si" && d.inCosts && <label className="block min-w-0 text-xs">Categoría<select className={cell} value={d.category} onChange={(e) => edit(p, { category: e.target.value })}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
            {d.business === "si" && d.inCosts && d.currency === "USD" && <label className="block min-w-0 text-xs">Pesos que representa<input className={`${cell} text-right`} value={d.ars} placeholder="Con la cotización del resumen" onChange={(e) => edit(p, { ars: e.target.value })} /></label>}
          </div>
          <p className="mt-1 text-xs text-ink/70">{d.business === "no" ? "Queda en el ciclo como personal: no es gasto ni costo." : d.business === "si" ? (d.inCosts ? "Se crea el gasto en Contabilidad (cuenta en el resultado y los márgenes)." : "Queda en el ciclo como cargo del negocio sin crear un gasto (por ejemplo, si ya está cargado en Compras o en otro gasto: vinculalo en la comparación).") : ""}</p>
          {p.similarExpense && <p className="mt-2 rounded bg-gold/20 p-2 text-xs font-semibold" data-testid={`gasto-parecido-${p.id}`}>Ya tenés registrado «{p.similarExpense}» por el mismo importe. Si es el mismo gasto, tildá «Sí» sin «Figura en los costos» y vinculalo en la comparación: así no se cuenta dos veces.</p>}
          {(p.possibleDuplicate || dupAsk.includes(p.id)) && <label className="mt-2 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={d.allowDuplicate} onChange={(e) => edit(p, { allowDuplicate: e.target.checked })} /> Ya hay un cargo igual en el ciclo. Tildá solo si es otro cargo real (gemelo); si no, descartá la propuesta.</label>}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy !== null || Boolean(why) || ((p.possibleDuplicate || dupAsk.includes(p.id)) && !d.allowDuplicate)} onClick={() => confirm([p])} className="min-h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-40">Confirmar este asiento</button>
            <button type="button" disabled={busy !== null} onClick={() => discard(p)} className="min-h-10 text-sm underline disabled:opacity-40">Descartar</button>
            {why && <span className="text-xs text-ink/70">Para confirmar: {why}.</span>}
          </div>
        </li>;
      })}</ol>
      {pending.length > 1 && <button type="button" disabled={busy !== null || ready.length === 0} onClick={() => confirm(ready)} className="mt-3 min-h-11 rounded-lg bg-emerald px-5 text-sm font-semibold text-paper disabled:opacity-40" data-testid="confirmar-todas">{busy === "confirmar" ? "Confirmando…" : `Confirmar las ${ready.length} ya decididas`}</button>}
    </div>
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}

    {decided.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer underline">Propuestas ya decididas ({decided.length})</summary>
      <ul className="mt-2 divide-y divide-ink/10">{decided.map((p) => <li key={p.id} className="flex flex-wrap justify-between gap-2 py-1.5">
        <span>{p.description}{p.amountMinor !== null && <span className="ml-2 tabular-nums text-ink/70">{fmt(p.amountMinor, p.currency)}</span>}</span>
        <span className="text-xs text-ink/70">{p.status === "descartada" ? `Descartada: ${p.discardReason ?? ""}` : !p.business ? "Confirmada: personal (no es del negocio)" : p.inCosts ? `Confirmada: gasto registrado (${CATEGORIES[p.category ?? "general"]})` : "Confirmada: del negocio, sin gasto"}</span>
      </li>)}</ul>
    </details>}
  </section>;
}
