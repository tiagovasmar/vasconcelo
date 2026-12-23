"use client";

import { MoneyField } from "@/components/money-field";
import styles from "./card-spend.module.css";
import { usdToArsExactMinor } from "@/features/fx/convert";
import type { cycleSpend } from "@/features/contabilidad/card-summary";
import { useRouter } from "next/navigation";
import { cardDefaults, costKinds as COST_KINDS } from "@/features/contabilidad/card-defaults";
import { useState } from "react";
import type { CmpCharge } from "./card-comparison";
import { chargeKey, distinctCharge, CHARGE_KINDS, parseArAmount, type ChargeKind } from "@/features/contabilidad/card-parse";

export type AiFile = { createdAt: number; contentType: string; id: string; filename: string; reading: { id: string; createdAt: number; model: string; proposals: number; notes: string | null } | null; lastError: string | null };
export type AiProposal = {
  id: number; readingId: string; filename: string; kind: ChargeKind; occurredOn: string | null; description: string; merchant: string | null;
  installmentNo: number | null; installmentTotal: number | null; amountMinor: number | null; currency: "ARS" | "USD";
  confidence: "alta" | "media" | "baja"; doubt: string | null; suggestedCategory: string | null; possibleDuplicate: boolean; similarExpense: string | null;
  status: "pendiente" | "confirmada" | "descartada"; business: boolean | null; inCosts: boolean | null; category: string | null; expenseId: string | null; discardReason: string | null;
};
export type AiReadingTotal = { readingId: string; filename: string; currency: "ARS" | "USD"; printed: number; proposed: number };

const CATEGORIES: Record<string, string> = { general: "General", publicidad: "Publicidad", mercaderia: "Mercadería", envio: "Envíos", impuestos: "Impuestos" };

const fmt = (m: number, cur: string) => `${cur === "USD" ? "US$" : "$"} ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toText = (m: number | null) => (m === null ? "" : (m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2 }));
const cell = "min-h-10 w-full rounded border border-ink/30 bg-white px-2 text-sm";
const conf = { alta: ["Lectura segura", "bg-emerald/15 text-emerald"], media: ["Revisar", "bg-gold/30 text-ink"], baja: ["Dudosa: completá vos", "bg-vermilion/10 text-vermilion"] } as const;

type Draft = { kind: ChargeKind; occurredOn: string; description: string; merchant: string; cuota: string; amount: string; currency: "ARS" | "USD"; business: "" | "si" | "no"; separateExpense?: boolean; category: string; ars: string; allowDuplicate: boolean };

const draftOf = (p: AiProposal): Draft => ({
  kind: p.kind, occurredOn: p.occurredOn ?? "", description: p.description, merchant: p.merchant ?? "", cuota: p.installmentNo ? `${p.installmentNo}/${p.installmentTotal}` : "",
  amount: toText(p.amountMinor), currency: p.currency, ...cardDefaults(p), ars: "", allowDuplicate: false,
});

/** Qué le falta a una propuesta para poder confirmarla (en palabras del dueño). */
function missing(d: Draft & { inCosts: boolean }): string | null {
  if (!d.occurredOn) return "falta la fecha";
  if (!d.description.trim()) return "falta el concepto";
  const a = parseArAmount(d.amount);
  if (a.minor === null || a.minor === 0) return "falta el importe";
  if (d.cuota && !/^\d{1,2}\/\d{1,2}$/.test(d.cuota.trim())) return "la cuota va como 2/6";
  if (!d.business) return "elegí si es del negocio";
  if (d.business === "si" && d.inCosts) {
    if (!COST_KINDS.includes(d.kind) || a.minor < 0) return "solo un consumo, cuota, impuesto o comisión positivo figura en costos";
    if (d.currency === "USD" && !(parseArAmount(d.ars).minor ?? 0)) return "falta actualizar la cotización de la tienda";
  }
  return null;
}

/** Las propuestas no afectan el balance hasta confirmar. */
export function CardAiInbox({ charges, children, spend, rate10k, cycleId, status, files, proposals, totals }: {
  charges: CmpCharge[]; children: React.ReactNode; spend: ReturnType<typeof cycleSpend>;
  rate10k: number | null; cycleId: string; status: { configured: boolean; simulated: boolean; model: string }; files: AiFile[]; proposals: AiProposal[]; totals: AiReadingTotal[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pending = proposals.filter((p) => p.status === "pendiente");
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [reviewOnly, setReviewOnly] = useState(false);

  const draft = (p: AiProposal) => {
    const raw = drafts[p.id] ?? draftOf(p);
    const d = { ...raw, inCosts: raw.business === "si" && (!p.similarExpense || !!raw.separateExpense) };
    const usd = parseArAmount(d.amount).minor ?? 0;
    return d.currency === "USD" && usd > 0 && rate10k ? { ...d, ars: toText(usdToArsExactMinor(usd, rate10k)) } : d;
  };
  const edit = (p: AiProposal, patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [p.id]: { ...(all[p.id] ?? draftOf(p)), ...patch } }));
  const [dupAsk, setDupAsk] = useState<number[]>([]);

  async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/admin/contabilidad/tarjetas/ia", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cycleId, ...body }) });
    const data = await res.json().catch(() => null);
    return { res, data };
  }

  const unread = files.filter(f => !f.reading);
  const [progress, setProgress] = useState(0);
  async function readAll() {
    if (busy || !unread.length) return;
    setBusy("lote"); setProgress(0); setMsg(null);
    let failed = 0;
    for (const [i, file] of unread.entries()) {
      try {
        const { res } = await post({ action: "read", fileId: file.id, force: false });
        if (!res.ok) failed++;
      } catch { failed++; }
      setProgress(i + 1);
    }
    setMsg({ ok: !failed, text: "Leídos " + (unread.length - failed) + " de " + unread.length + (failed ? ". Podés reintentar los que faltan." : ". Revisá los movimientos y confirmá.") });
    router.refresh(); setBusy(null);
  }
  async function removeFile(f: AiFile) {
    if (busy || !window.confirm("¿Borrar " + f.filename + " de esta conciliación? Se eliminan el archivo y sus propuestas. Los movimientos y gastos ya registrados se conservan.")) return;
    setBusy("borrar-" + f.id);
    try {
      const res = await fetch("/api/admin/contabilidad/tarjetas", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_file", cycleId, fileId: f.id, createdAt: f.createdAt }) });
      const result = await res.json();
      if (!res.ok) { setMsg({ ok: false, text: result.error?.message ?? "No se pudo borrar el archivo." }); return; }
      window.dispatchEvent(new CustomEvent("card-file-removed", { detail: f.id }));
      setMsg({ ok: true, text: "Archivo eliminado. Se conservaron los movimientos registrados." });
      router.refresh();
    } catch { setMsg({ ok: false, text: "No se pudo comprobar el borrado. Revisá la conexión y actualizá." }); }
    finally { setBusy(null); }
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
      proposalId: p.id, business: d.business === "si", ...(p.similarExpense && !d.separateExpense ? { inCosts: false } : {}), category: d.business === "si" && d.inCosts ? d.category : null,
      kind: d.kind, occurredOn: d.occurredOn, description: d.description, merchant: d.merchant || null, installmentNo: m ? Number(m[1]) : null, installmentTotal: m ? Number(m[2]) : null,
      amountMinor: parseArAmount(d.amount).minor, currency: d.currency, allowDuplicate: d.allowDuplicate,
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
    const saved = new Set<number>();
    let ok = 0, costs = 0;
    try {
      for (const p of list) {
        if (!(await confirmOne(p))) continue;
        saved.add(p.id);
        ok++; if (draft(p).business === "si" && draft(p).inCosts) costs++;
      }
      if (ok) {
        setMsg((m) => m && !m.ok ? m : { ok: true, text: `Confirmadas ${ok}. ${costs ? `Se registraron ${costs} ${costs === 1 ? "gasto" : "gastos"} en Contabilidad.` : "No se creó ningún gasto."}` });
        setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !saved.has(Number(id)))));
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

  const live = charges.filter(c=>c.state!=="descartada");
  const seen = new Map<string,string>();
  const flagged = new Map<number,string>();
  for(const c of live){
    const key=chargeKey(c);
    const first=seen.get(key);
    if(first && !c.note?.includes(distinctCharge)) flagged.set(c.id,first);
    if(!first) seen.set(key,c.description);
  }
  const duplicates=new Map<number,string>();
  for(const p of pending){
    const d=draft(p);
    const amountMinor=parseArAmount(d.amount).minor;
    if(!d.occurredOn || amountMinor===null) continue;
    const key=chargeKey({...d,amountMinor});
    const first=seen.get(key);
    if(first) duplicates.set(p.id,first);
    else seen.set(key,d.description);
  }
  const [feedback,setFeedback]=useState("");
  async function reviewCharge(c:CmpCharge,decision:"remove"|"restore"|"distinct"){
    if(decision==="remove" && !window.confirm("¿Quitar "+c.description+" ("+fmt(c.amountMinor,c.currency)+") del ciclo? "+(c.createdExpenseId?"También se quitará del balance. ":"")+"Podés restaurarlo después.")) return;
    setBusy("review");setFeedback("");
    try{
      const res=await fetch("/api/admin/contabilidad/tarjetas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"review",cycleId,chargeId:c.id,decision})});
      if(!res.ok){setFeedback((await res.json()).error?.message || "No se pudo actualizar.");return;}
      setFeedback(decision==="remove"?"Gasto quitado. Podés restaurarlo desde esta lista.":decision==="restore"?"Movimiento restaurado.":"Se conservaron ambos movimientos.");
      router.refresh();
    }catch{setFeedback("Verificá la conexión y volvé a cargar el ciclo.");}finally{setBusy(null);}
  }
  const ready = pending.filter(p => !missing(draft(p)) && !duplicates.has(p.id) && !dupAsk.includes(p.id) && !p.similarExpense && p.confidence !== "baja" && !p.doubt && !totals.some(t => t.readingId === p.readingId && t.printed !== t.proposed));
  const expenses = ready.filter(p => draft(p).inCosts && draft(p).business === "si");
  const readySet = new Set(ready);
  const review = pending.filter(p => !readySet.has(p));
  const [opened,setOpened] = useState<number|null>(null);
  const [sort,setSort] = useState<{key:string;desc:boolean}|null>(null);
  const categoryOf=(p:AiProposal)=>{
    const d=draft(p);
    return d.inCosts ? CATEGORIES[d.category] : d.business==="no" && COST_KINDS.includes(d.kind) ? "Personal" : "Sin sumar";
  };
  const stateOf=(p:AiProposal)=>!readySet.has(p)?(duplicates.has(p.id)||dupAsk.includes(p.id)?"Duplicado a confirmar":p.similarExpense?"Gasto similar":"Revisar"):draft(p).inCosts?"Listo":"Excluido";
  const filtered = reviewOnly && review.length > 0;
  const ordered = [...(filtered?review:pending)];
  if(sort){
    const value=(p:AiProposal)=>{
      const d=draft(p);
      switch(sort.key){
        case "Fecha": return d.occurredOn;
        case "Concepto": return d.description;
        case "Categoría": return categoryOf(p);
        case "Importe": return parseArAmount(d.amount).minor ?? -Infinity;
        default: return stateOf(p);
      }
    };
    ordered.sort((a,b)=>{
      const x=value(a), y=value(b);
      return (sort.desc?-1:1)*(typeof x==="number"&&typeof y==="number"?x-y:String(x).localeCompare(String(y),"es"));
    });
  }
  const decided = proposals.filter((p) => p.status === "descartada");

  const selected = expenses.reduce((sum,p)=>{
    const d = draft(p);
    return sum + (parseArAmount(d.currency==="USD"?d.ars:d.amount).minor ?? 0);
  },0);
  const byCurrency = (currency: "ARS"|"USD") => expenses.reduce((sum,p)=>{
    const d = draft(p);
    return sum + (d.currency===currency ? parseArAmount(d.amount).minor ?? 0 : 0);
  },0);
  const ars = spend.ars + byCurrency("ARS"), usd = spend.usd + byCurrency("USD");
  return <>
    <section className={styles.summary} aria-label="Gasto del ciclo" data-testid="gasto-ciclo">
      <div className={styles.hero}>
        <div className={styles.heading}>
          <h2><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" aria-hidden="true">
            <rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h5"/>
          </svg>Gastos del ciclo</h2>
          {expenses.length > 0 && <span className={styles.pending}>Incluye lo seleccionado</span>}
        </div>
        <dl className={styles.currencies} aria-live="polite">
          {(["ARS","USD"] as const).map(currency=>{
            const [whole, cents] = fmt(currency==="ARS"?ars:usd,currency).split(",");
            return <div key={currency}>
              <dt><span>{currency}</span>{currency==="ARS"?"Pesos":"Dólares"}</dt>
              <dd data-testid={currency==="ARS"?"gasto-ars":"gasto-usd"}>{whole}<small>,{cents}</small></dd>
            </div>;
          })}
        </dl>
      </div>
      {!spend.missingRate ? <>
        <p className={styles.equivalent}>Total en pesos <strong data-equivalent>{spend.estimated ? "≈ " : ""}{fmt(spend.linked+spend.unlinked+selected,"ARS")}</strong></p>
        <details>
          <summary>Detalle del total en pesos</summary>
          <dl className={styles.breakdown}>
            <div><dt>Vinculado a costos</dt><dd>{fmt(spend.linked,"ARS")}</dd></div>
            <div><dt>Sin vincular</dt><dd>{fmt(spend.unlinked,"ARS")}</dd></div>
            <div><dt>Por confirmar</dt><dd>{fmt(selected,"ARS")}</dd></div>
          </dl>
        </details>
      </> : <p className={styles.equivalent}>Falta la cotización para calcular el total en pesos.</p>}
      {review.length > 0 && <a className={styles.review} href="#h-ia">{review.length} para revisar · fuera del total ↓</a>}
    </section>
    {charges.length>0 && <details open={flagged.size>0 || undefined} className="my-3 rounded-xl border border-ink/15 bg-white px-3 text-sm">
      <summary className="cursor-pointer py-3 font-semibold">Movimientos guardados ({live.length}) · Quitar o restaurar
        {flagged.size>0 && <span className="block text-amber-800">{flagged.size} por revisar · incluidos hasta que los quites</span>}
      </summary>
      <div className="max-h-96 overflow-auto">
        {[...charges].sort((a,b)=>Number(flagged.has(b.id))-Number(flagged.has(a.id))).map(c=>{
          const removed=c.state==="descartada";
          const hit=flagged.get(c.id);
          return <div key={c.id} className={"flex flex-wrap items-center gap-x-3 border-t border-ink/10 py-1.5 "+(hit?"bg-amber-50":"")}>
            <div className="min-w-32 flex-1 break-words"><b>{c.description}</b>
              <p className="text-xs text-ink/70">{c.occurredOn.split("-").reverse().join("/")} · {removed?"Quitado":c.personal?"Personal":c.expenseId?"En costos":"Sin vincular"}</p>
              {hit && <p className="text-xs font-semibold text-amber-900">Duplicado a confirmar · coincide con {hit}</p>}
            </div>
            <b className="tabular-nums">{fmt(c.amountMinor,c.currency)}</b>
            {hit && <button type="button" className="min-h-11 font-semibold text-emerald underline" disabled={!!busy} onClick={()=>reviewCharge(c,"distinct")}>Son distintos</button>}
            <button type="button" disabled={!!busy} className="min-h-11 px-1 font-semibold text-emerald underline" onClick={()=>reviewCharge(c,removed?"restore":"remove")}>{removed?"Restaurar":"Quitar"}</button>
          </div>;
        })}
      </div>
    </details>}
    {feedback && <p role="status" className="mb-2 text-sm font-semibold">{feedback}</p>}
    {children}
    <section className="mt-6 rounded-xl border border-emerald/40 bg-white p-4" aria-labelledby="h-ia" data-testid="bandeja-ia">
    <h2 id="h-ia" className="text-lg font-semibold">Gastos del negocio</h2>
    <p className="mt-1 text-sm">Lo tildado se suma a costos al confirmar. Destildá lo personal.</p>
    {status.simulated
      ? <p className="mt-2 rounded-lg border border-gold bg-gold/15 p-2 text-sm font-semibold" data-testid="ia-simulada">Ejemplos de prueba · importes ficticios</p>
      : status.configured
        ? <p className="mt-1 text-xs text-ink/70">Al leer, se envían los archivos a Claude (Anthropic). Revisá importes y moneda antes de confirmar.</p>
        : <p className="mt-2 rounded-lg border border-gold bg-gold/15 p-2 text-sm" data-testid="ia-sin-clave">La lectura con IA está desactivada: falta cargar la clave <code>ANTHROPIC_API_KEY</code> en las variables de Netlify. Mientras tanto, cargá las filas a mano o con el CSV.</p>}

    <div className="mt-3">
      {!status.simulated && unread.length > 0 && <button type="button" className="min-h-12 w-full rounded-lg bg-emerald px-4 text-sm font-bold text-white disabled:opacity-60" disabled={!status.configured || !!busy} onClick={readAll}>{busy === "lote" ? "Leyendo " + progress + " de " + unread.length : "Leer todos con IA (" + unread.length + ")"}</button>}
      <details className="mt-2" open={files.some(f=>!!f.lastError && !f.reading) || undefined}><summary className="cursor-pointer py-2 text-sm font-semibold">Archivos del ciclo · {files.length - unread.length} de {files.length} leídos</summary>
      {files.length === 0 ? <p className="mt-1 text-sm text-ink/70">Todavía no subiste capturas ni PDF. Subilos en «Cargar el resumen» y aparecen acá.</p>
        : <ul className="mt-1 divide-y divide-ink/10 text-sm" data-testid="archivos-ia">{files.map((f) => <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          {f.contentType.startsWith("image/") && (
            // eslint-disable-next-line @next/next/no-img-element -- archivo privado, requiere sesión
            <img alt="" loading="lazy" className="h-14 w-12 rounded border border-ink/15 object-cover object-top" src={"/api/admin/contabilidad/tarjetas/archivo/" + f.id} />
          )}
          <span className="min-w-36 flex-1 break-all"><a href={`/api/admin/contabilidad/tarjetas/archivo/${f.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{f.filename}</a>
            <span className="ml-2 text-xs text-ink/70">{f.reading ? `Leído el ${new Date(f.reading.createdAt).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" })} · ${f.reading.proposals} ${f.reading.proposals === 1 ? "propuesta" : "propuestas"}` : "Sin leer"}</span>
            {f.reading?.notes && <span className="block text-xs text-ink/70">Nota del lector: {f.reading.notes}</span>}
            {f.lastError && !f.reading && <span className="block text-xs text-vermilion">Último intento: {f.lastError}</span>}
          </span>
          {!status.simulated && <button type="button" disabled={!status.configured || busy !== null} onClick={() => read(f, Boolean(f.reading))} className={f.reading ? "min-h-10 rounded-lg border border-ink/30 px-3 text-xs font-semibold disabled:opacity-40" : "min-h-10 rounded-lg bg-emerald px-4 text-sm font-semibold text-paper disabled:opacity-40"}>
            {busy === `leer-${f.id}` ? "Leyendo… (puede tardar unos segundos)" : f.reading ? "Volver a leer" : "Leer con IA"}
          </button>}
          <button type="button" className="min-h-11 px-2 text-sm text-vermilion underline" disabled={busy !== null} onClick={() => removeFile(f)}>Borrar archivo</button>
        </li>)}</ul>}
    </details>    </div>

    {totals.filter((t) => t.printed !== t.proposed).map((t) => <p key={`${t.readingId}-${t.currency}`} className="mt-2 rounded bg-gold/20 p-2 text-xs font-semibold">«{t.filename}»: el total impreso que leyó la IA ({fmt(t.printed, t.currency)}) no coincide con la suma de sus propuestas ({fmt(t.proposed, t.currency)}). Puede faltar una página, haber una fila mal leída o un saldo anterior.</p>)}

    <div className="mt-4">
      <p className="text-sm font-semibold">{pending.length} movimientos · {ready.length} listos · {pending.length-ready.length} para revisar</p>
      {pending.some(p => draft(p).currency === "USD" && draft(p).inCosts) && <p className="my-2 text-xs">{rate10k ? "Conversión automática al dólar de la tienda · " + fmt(rate10k / 100,"ARS") + " por USD" : "Falta actualizar la cotización de la tienda para los gastos en USD."}</p>}
      {pending.length > 0 && <p className="my-2 text-sm font-bold text-emerald">{expenses.length} {expenses.length===1?"gasto":"gastos"} al balance · {fmt(selected,"ARS")}</p>}
      {pending.length > 0 && <button type="button" disabled={busy !== null || ready.length === 0} onClick={() => confirm(ready)} className="mb-3 min-h-11 rounded-lg bg-emerald px-5 text-sm font-semibold text-paper disabled:opacity-40" data-testid="confirmar-todas">{busy === "confirmar" ? "Confirmando…" : "Confirmar listos (" + ready.length + ")"}</button>}
      {pending.length === 0 && <p className="mt-1 text-sm text-ink/70">No hay propuestas pendientes.</p>}
      {review.length > 0 && <button className="mb-3 min-h-11 rounded-lg border border-ink/20 px-3 text-sm font-bold sm:ml-2" type="button" aria-pressed={filtered} onClick={()=>setReviewOnly(!filtered)}>{filtered?"Mostrar todos":"Revisar ("+review.length+")"}</button>}
      {pending.length>0 && <div className={styles.sheet} data-testid="propuestas-ia">
        <table aria-label="Gastos por revisar">
          <thead><tr><th scope="col" className={styles.index}>#</th><th scope="col" className={styles.check} title="Gasto del negocio"><span aria-label="Negocio">✓</span></th>
            {(["Fecha","Concepto","Categoría","Importe","Estado"] as const).map((title,i)=>
              <th scope="col" key={title} className={[styles.date,styles.concept,styles.category,styles.money,styles.state][i]}
                aria-sort={sort?.key===title?(sort.desc?"descending":"ascending"):"none"}>
                <button type="button" onClick={()=>setSort({key:title,desc:sort?.key===title?!sort.desc:title==="Importe"})}>{title}<span aria-hidden="true">{sort?.key===title?(sort.desc?" ↓":" ↑"):" ↕"}</span></button>
              </th>)}
          </tr></thead>
          {ordered.map((p,index)=>{
            const d = draft(p);
            const ok = readySet.has(p);
            const why = missing(d);
            const [label, tone] = conf[p.confidence];
            const expanded = opened===p.id;
            const name = d.description || "Sin concepto";
            const categoryName = categoryOf(p);
            const amount=parseArAmount(d.amount).minor;
            const state=stateOf(p);
            const toggle=()=>setOpened(expanded?null:p.id);
            return <tbody key={p.id} data-testid={`propuesta-${p.id}`} data-open={expanded} data-review={!ok}>
              <tr>
                <td className={styles.index}>{index+1}</td>
                <td className={styles.check}>{COST_KINDS.includes(d.kind) && <input aria-label={"Gasto del negocio · "+(d.description || "Sin concepto")} type="checkbox" className="size-6 shrink-0 accent-emerald" checked={d.business==="si"} disabled={!!busy} onChange={e=>edit(p,{business:e.target.checked?"si":"no"})}/>}</td>
                <td className={styles.date}>{d.occurredOn?.split("-").reverse().join("/") || "—"}</td>
                <td className={styles.concept}><button type="button" onClick={toggle} aria-expanded={expanded} title={name}><b>{name}</b><small>{d.occurredOn?.split("-").reverse().join("/") || "Sin fecha"} · {duplicates.has(p.id)?"Duplicado a confirmar":categoryName}</small></button></td>
                <td className={styles.category}>{d.business==="si" && d.inCosts ? <select aria-label={"Categoría de "+name} disabled={!!busy} value={d.category} onChange={e=>edit(p,{category:e.target.value})}>{Object.entries(CATEGORIES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>:categoryName}</td>
                <td className={styles.money}>{amount===null?"Sin importe":fmt(amount,d.currency)}</td>
                <td className={styles.state}><button type="button" aria-label={state+" · "+name} aria-expanded={expanded} onClick={toggle}><span>{state}</span><i aria-hidden="true">{expanded?"−":"+"}</i></button></td>
              </tr>
              {expanded && <tr><td colSpan={7} className={styles.editor}>
              <p className="mb-2 text-sm font-semibold">{ok?"Editar o confirmar":"Revisar · "+(why || (p.similarExpense || duplicates.has(p.id) || dupAsk.includes(p.id) ? "posible repetido" : "verificar lectura"))}</p>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            {d.business === "si" && d.inCosts && <div className={styles.mobileCategory}><label className="block min-w-0 text-xs">Categoría<select className={cell} value={d.category} onChange={(e) => edit(p, { category: e.target.value })}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>}
          </div>
          {!ok && <div className="flex flex-wrap items-center gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 font-semibold ${tone}`}>{label}</span><span className="text-ink/60">de «{p.filename}»</span>{p.doubt && <span className="text-vermilion">{p.doubt}</span>}</div>}

          <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <label className="block min-w-0 text-xs">Fecha<input type="date" className={`${cell} ${!d.occurredOn ? "border-vermilion bg-vermilion/10" : ""}`} value={d.occurredOn} onChange={(e) => edit(p, { occurredOn: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Concepto<input className={cell} value={d.description} maxLength={200} onChange={(e) => edit(p, { description: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Comercio<input className={cell} value={d.merchant} maxLength={120} onChange={(e) => edit(p, { merchant: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Cuota<input className={cell} value={d.cuota} placeholder="—" onChange={(e) => edit(p, { cuota: e.target.value })} /></label>
            <label className="block min-w-0 text-xs">Importe<MoneyField currency={d.currency}><input className={`${cell} text-right ${parseArAmount(d.amount).minor === null ? "border-vermilion bg-vermilion/10" : ""}`} value={d.amount} placeholder="Escribilo" onChange={(e) => edit(p, { amount: e.target.value })} /></MoneyField></label>
            <label className="block min-w-0 text-xs">Moneda<select className={cell} value={d.currency} onChange={(e) => edit(p, { currency: e.target.value as "ARS" | "USD" })}><option value="ARS">ARS</option><option value="USD">USD</option></select></label>
            <label className="block min-w-0 text-xs">Tipo<select className={cell} value={d.kind} onChange={(e) => edit(p, { kind: e.target.value as ChargeKind, business: COST_KINDS.includes(e.target.value as ChargeKind) ? (COST_KINDS.includes(d.kind) ? d.business : "si") : "no" })}>{Object.entries(CHARGE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </div>

          {p.similarExpense && <p className="mt-2 rounded bg-gold/20 p-2 text-xs font-semibold" data-testid={`gasto-parecido-${p.id}`}>Ya tenés registrado «{p.similarExpense}» por el mismo importe. {d.business==="si" && <><br/>{d.separateExpense?"Se sumará como gasto nuevo.":"Si es el mismo, vinculalo en la comparación sin volver a sumarlo."} <button type="button" disabled={!!busy} className="min-h-10 underline" onClick={()=>edit(p,{separateExpense:!d.separateExpense})}>{d.separateExpense?"Es el mismo gasto":"Es otro gasto distinto"}</button></>}</p>}
          {(duplicates.has(p.id) || dupAsk.includes(p.id)) && <label className="mt-2 flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={d.allowDuplicate} onChange={(e) => edit(p, { allowDuplicate: e.target.checked })} /> Coinciden fecha, moneda e importe con «{duplicates.get(p.id) || "otro movimiento"}». Confirmo que son dos cargos distintos.</label>}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <button type="button" disabled={busy !== null || Boolean(why) || ((duplicates.has(p.id) || dupAsk.includes(p.id)) && !d.allowDuplicate)} onClick={() => confirm([p])} className="min-h-10 rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-40">Confirmar este asiento</button>
            <button type="button" disabled={busy !== null} onClick={() => discard(p)} className="min-h-10 text-sm underline disabled:opacity-40">Descartar</button>
            {why && <span className="text-xs text-ink/70">Para confirmar: {why}.</span>}
          </div>
              </td></tr>}
            </tbody>;
          })}
        </table>
      </div>}


    </div>
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}

    {decided.length > 0 && <details className="mt-4 text-sm"><summary className="cursor-pointer underline">Propuestas descartadas ({decided.length})</summary>
      <div className={styles.sheet+" "+styles.history}>
        <table aria-label="Propuestas descartadas">
          <thead><tr><th scope="col" className={styles.index}>#</th><th scope="col" className={styles.date}>Fecha</th><th scope="col">Concepto</th><th scope="col" className={styles.category}>Categoría</th><th scope="col" className={styles.money}>Importe</th><th scope="col" className={styles.state}>Estado</th></tr></thead>
          {decided.map((p,i)=>{
            const date=p.occurredOn?.split("-").reverse().join("/") || "Sin fecha";
            const status=p.status==="descartada"?"Descartado · "+(p.discardReason??""):!p.business?"Personal":p.inCosts?"Registrado":"Sin sumar";
            const category=CATEGORIES[p.category??""] || "—";
            return <tbody key={p.id}><tr>
              <td className={styles.index}>{i+1}</td><td className={styles.date}>{date}</td>
              <td className={styles.concept}><b>{p.description}</b><small>{date} · {category} · {status}</small></td>
              <td className={styles.category}>{category}</td><td className={styles.money}>{p.amountMinor===null?"—":fmt(p.amountMinor,p.currency)}</td>
              <td className={styles.state}>{status}</td>
            </tr></tbody>
          })}
        </table>
      </div>
    </details>}
  </section></>;
}
