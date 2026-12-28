"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { newKey } from "./admin-form";
import { CardUpload, EXCEL_ACCEPT, isExcelFile } from "./card-upload";
import { CHARGE_KINDS, parseArAmount, parseArDate, parseStatementText, type ChargeKind, type DraftRow } from "@/features/contabilidad/card-parse";

const cell = "min-h-9 w-full rounded border bg-white px-1.5 text-sm";
const bad = "border-vermilion bg-vermilion/10";

/**
 * Carga de filas del resumen: subir capturas (respaldo privado), subir el Excel o CSV, o pegar la tabla; revisar el borrador y guardar.
 * Nada se guarda hasta «Guardar filas». Los datos dudosos quedan resaltados y vacíos: nunca se completa un importe por aproximación.
 */
export function CardImport({ cycleId, simulated, children }: { cycleId: string; simulated?: boolean; children?: React.ReactNode }) {
  const router = useRouter();
  const [panel,setPanel] = useState<"manual"|"tabla"|null>(null);
  const [text, setText] = useState("");
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [dups, setDups] = useState<number[]>([]);
  const [choice, setChoice] = useState<Record<number, "keep" | "skip">>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());
  const [gen, setGen] = useState(0);

  function load(t: string) {
    const parsed = parseStatementText(t);
    show(parsed, "No encontré filas. Revisá que cada línea tenga fecha, concepto e importe.");
  }
  function show(parsed: DraftRow[], empty: string, extra = "") {
    setRows(parsed);
    setGen((g) => g + 1);
    setDups([]); setChoice({}); key.current = newKey();
    setMsg(parsed.length ? { ok: true, text: `${parsed.length} ${parsed.length === 1 ? "fila" : "filas"} en el borrador. Revisalas antes de guardar.${extra}` } : { ok: false, text: empty });
  }
  /** Excel del banco: se lee acá mismo (el lector se descarga recién al usarlo) y pasa al borrador, sin guardar nada. */
  async function loadExcel(files: File[]) {
    if (busy || !files.length) return;
    if (rows.length && !window.confirm("Hay un borrador sin guardar. ¿Reemplazarlo por el Excel?")) return;
    setBusy(true); setMsg({ ok: true, text: "Leyendo el Excel…" });
    let name = files[0].name;
    try {
      const { parseStatementExcel } = await import("@/features/contabilidad/card-excel");
      const all: DraftRow[] = [];
      let skipped = 0;
      for (const f of files) {
        name = f.name;
        const r = parseStatementExcel(new Uint8Array(await f.arrayBuffer()));
        if (!r.rows.length) { setMsg({ ok: false, text: `«${name}»: no encontré cargos. La tabla necesita columnas de fecha, concepto (o comercio) e importe.` }); return; }
        all.push(...r.rows); skipped += r.skipped;
      }
      if (all.length > 500) { setMsg({ ok: false, text: `Son ${all.length} filas y se pueden cargar hasta 500 por vez. Dividí el Excel.` }); return; }
      show(all, "", skipped ? ` ${skipped === 1 ? "Quedó afuera 1 renglón" : `Quedaron afuera ${skipped} renglones`} de totales o sin datos completos.` : "");
      requestAnimationFrame(() => document.getElementById("borrador-tarjeta")?.scrollIntoView({ block: "start" }));
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error && "excel" in e ? `«${name}» ${e.message}` : `No se pudo leer «${name}». Reintentá.` });
    } finally { setBusy(false); }
  }
  function edit(i: number, patch: Partial<DraftRow>) {
    key.current = newKey();
    setRows((old) => old.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  const invalid = rows.map((r) => !parseArDate(r.occurredOn) || r.amountMinor === null || !r.description.trim());

  async function save() {
    if (busy || !rows.length || invalid.some(Boolean)) return;
    setBusy(true); setMsg(null);
    try {
      const keep = Object.entries(choice).filter(([, v]) => v === "keep").map(([k]) => Number(k));
      const skip = Object.entries(choice).filter(([, v]) => v === "skip").map(([k]) => Number(k));
      const res = await fetch("/api/admin/contabilidad/tarjetas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: "import", cycleId, idempotencyKey: key.current, keep, skip,
        rows: rows.map((r) => ({ occurredOn: r.occurredOn, postedOn: r.postedOn || null, description: r.description, merchant: r.merchant || null, installmentNo: r.installmentNo, installmentTotal: r.installmentTotal, amountMinor: r.amountMinor, currency: r.currency, kind: r.kind })),
      }) });
      const data = await res.json().catch(() => null);
      if (res.status === 409 && data?.error?.details?.duplicates) { setDups(data.error.details.duplicates); setMsg({ ok: false, text: data.error.message }); return; }
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No se pudo guardar." }); return; }
      setMsg({ ok: true, text: data.replayed ? "Esas filas ya estaban guardadas: no se duplicaron." : `Guardadas ${data.imported} filas${data.skipped ? ` (${data.skipped} repetidas sin importar)` : ""}. No se creó ningún gasto.` });
      setRows([]); setText(""); setDups([]); setChoice({}); key.current = newKey();
      router.refresh();
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá: la misma carga no se guarda dos veces." }); } finally { setBusy(false); }
  }

  return <section className="mt-6 rounded-xl border border-ink/15 bg-white p-4" aria-labelledby="h-cargar" data-testid="cargar-resumen">
    <h2 id="h-cargar" className="text-lg font-semibold">Cargar gastos y resumen</h2>
    <div className="mt-3 space-y-2">
      <CardUpload cycleId={cycleId} simulated={simulated} onExcel={(files) => void loadExcel(files)} />
      <div className="flex flex-wrap gap-2 text-sm font-semibold">
        <button type="button" className="min-h-11 rounded-lg border border-emerald px-3 text-emerald aria-expanded:bg-emerald/10" aria-expanded={panel==="manual"} onClick={()=>setPanel(panel==="manual"?null:"manual")}>+ Registrar gasto</button>
        <button type="button" className="min-h-11 rounded-lg border border-ink/30 px-3 aria-expanded:bg-ink/5" aria-expanded={panel==="tabla"} onClick={()=>setPanel(panel==="tabla"?null:"tabla")}>Importar Excel, CSV o pegar tabla</button>
      </div>
      <div hidden={panel!=="manual"}>{children}</div>
      <div hidden={panel!=="tabla"}>
        <p className="text-sm">Importá cargos para comparar con tus gastos registrados.</p>
        <textarea className="mt-1 block min-h-28 w-full rounded-md border border-ink/40 bg-white p-2 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={"05/12/2026;META ADS;52.000,00\n…"} aria-label="Filas del resumen" />
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <button type="button" className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-paper" onClick={() => load(text)}>Armar borrador</button>
          <label className="cursor-pointer underline">Subir Excel o CSV<input type="file" accept={`${EXCEL_ACCEPT},.csv,text/csv,text/plain`} className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && isExcelFile(f)) await loadExcel([f]); else if (f) { const t = await f.text(); setText(t); load(t); } }} /></label>
          <a href="/api/admin/contabilidad/tarjetas/plantilla" className="underline">Descargar plantilla CSV</a>
        </div>
        <p className="mt-1 text-xs text-ink/70">Pegá fecha, concepto e importe separados por punto y coma. Podés agregar ARS o USD al final. Para más columnas, usá la plantilla.</p>
      </div>
    </div>
    {rows.length > 0 && <div id="borrador-tarjeta" className="mt-4 scroll-mt-24">
      <p className="text-sm font-semibold">Revisá el borrador ({rows.length} {rows.length===1?"fila":"filas"}). Lo resaltado en rojo falta o es dudoso.</p>
      <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[1100px] text-sm" data-testid="borrador-filas">
        <thead><tr className="text-left text-xs text-ink/70"><th>Fecha</th><th>Presentación</th><th>Concepto original</th><th>Comercio</th><th>Cuota</th><th>Importe</th><th>Moneda</th><th>Tipo</th><th></th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={`${gen}-${i}`} className={dups.includes(i) ? "bg-gold/20" : ""}>
          <td data-heading="Fecha" className="p-0.5"><input type="date" className={`${cell} ${!r.occurredOn ? bad : "border-ink/30"}`} value={r.occurredOn} onChange={(e) => edit(i, { occurredOn: e.target.value })} aria-label={`Fecha fila ${i + 1}`} /></td>
          <td data-heading="Presentación" className="p-0.5"><input type="date" className={`${cell} ${r.doubts.includes("presentación") ? bad : "border-ink/30"}`} value={r.postedOn} onChange={(e) => edit(i, { postedOn: e.target.value })} aria-label={`Presentación fila ${i + 1}`} /></td>
          <td data-heading="Concepto original" className="p-0.5"><input className={`${cell} ${!r.description.trim() || r.doubts.includes("número enmascarado") ? bad : "border-ink/30"}`} value={r.description} maxLength={200} onChange={(e) => edit(i, { description: e.target.value })} aria-label={`Concepto fila ${i + 1}`} /></td>
          <td data-heading="Comercio" className="p-0.5"><input className={`${cell} border-ink/30`} value={r.merchant} maxLength={120} onChange={(e) => edit(i, { merchant: e.target.value })} aria-label={`Comercio fila ${i + 1}`} /></td>
          <td data-heading="Cuota" className="p-0.5"><input className={`${cell} w-16 ${r.doubts.includes("cuota") ? bad : "border-ink/30"}`} value={r.installmentNo ? `${r.installmentNo}/${r.installmentTotal}` : ""} placeholder="—" onChange={(e) => { const m = /^(\d{1,2})\/(\d{1,2})$/.exec(e.target.value.trim()); edit(i, { installmentNo: m ? Number(m[1]) : null, installmentTotal: m ? Number(m[2]) : null }); }} aria-label={`Cuota fila ${i + 1}`} /></td>
          <td data-heading="Importe" className="p-0.5"><input className={`${cell} w-28 text-right ${r.amountMinor === null ? bad : "border-ink/30"}`} defaultValue={r.amountMinor === null ? "" : (r.amountMinor / 100).toLocaleString("es-AR", { minimumFractionDigits: 2 })} placeholder={r.amountText ? `¿${r.amountText}?` : "Escribilo"} onBlur={(e) => { const a = parseArAmount(e.target.value); edit(i, { amountMinor: a.minor, doubts: r.doubts.filter((d) => d !== "importe").concat(a.doubtful ? ["importe"] : []) }); }} aria-label={`Importe fila ${i + 1}`} /></td>
          <td data-heading="Moneda" className="p-0.5"><select className={`${cell} border-ink/30`} value={r.currency} onChange={(e) => edit(i, { currency: e.target.value as "ARS" | "USD" })} aria-label={`Moneda fila ${i + 1}`}><option>ARS</option><option>USD</option></select></td>
          <td data-heading="Tipo" className="p-0.5"><select className={`${cell} border-ink/30`} value={r.kind} onChange={(e) => edit(i, { kind: e.target.value as ChargeKind })} aria-label={`Tipo fila ${i + 1}`}>{Object.entries(CHARGE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
          <td data-heading="" className="p-0.5 text-xs">
            {dups.includes(i) ? <span className="flex flex-col gap-1"><b>Duplicado a confirmar</b>
              <label><input type="radio" name={`dup-${i}`} checked={choice[i] === "skip"} onChange={() => setChoice((c) => ({ ...c, [i]: "skip" }))} /> No importar</label>
              <label><input type="radio" name={`dup-${i}`} checked={choice[i] === "keep"} onChange={() => setChoice((c) => ({ ...c, [i]: "keep" }))} /> Es otro cargo real (gemelo)</label>
            </span> : <button type="button" className="underline" onClick={() => { setRows((old) => old.filter((_, j) => j !== i)); setGen((g) => g + 1); }}>Quitar</button>}
          </td>
        </tr>)}</tbody>
      </table></div>
      {invalid.some(Boolean) && <p className="mt-1 text-sm text-vermilion" role="alert">Completá fecha, concepto e importe de las filas resaltadas (no se completa nada por aproximación).</p>}
      <button type="button" disabled={busy || invalid.some(Boolean) || dups.some((d) => !choice[d])} onClick={save} className="mt-3 min-h-11 rounded-lg bg-emerald px-5 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : `Guardar ${rows.length} filas en la conciliación`}</button>
    </div>}
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
  </section>;
}
