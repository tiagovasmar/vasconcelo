"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { todayYmd } from "./admin-form";

export type CmpCharge = { id: number; occurredOn: string; postedOn: string | null; description: string; merchant: string | null; installmentNo: number | null; installmentTotal: number | null; amountMinor: number; currency: "ARS" | "USD"; kind: string; personal: boolean; note: string | null; discardReason: string | null; createdExpenseId: string | null; state: string; expenseId: string | null };
export type CmpExpense = { id: string; day: string; description: string; category: string; amountMinor: number; currency: "ARS" | "USD"; state: string };
export type CmpSuggestion = { chargeId: number; expenseId: string; reasons: string[]; ambiguous: boolean };

const KIND: Record<string, string> = { consumo: "Consumo", cuota: "Cuota", devolucion: "Devolución", impuesto: "Impuesto", comision: "Comisión", saldo_anterior: "Saldo anterior", pago: "Pago de la tarjeta" };
const fmt = (m: number, cur: string) => `${cur === "USD" ? "US$" : "$"} ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const d = (s: string) => s.split("-").reverse().join("/");
const chip = (state: string) => ({
  coincide: ["Coincide", "bg-emerald/15 text-emerald"], diferencia: ["Coincide con diferencia de monto", "bg-gold/30 text-ink"], solo_tarjeta: ["Solo en tarjeta", "bg-vermilion/10 text-vermilion"],
  solo_registros: ["Solo en mis registros", "bg-vermilion/10 text-vermilion"], personal: ["Personal / no del negocio", "bg-ink/10 text-ink"], descartada: ["Fila descartada", "bg-ink/10 text-ink/60"],
  saldo_anterior: ["Saldo anterior", "bg-ink/10 text-ink"], pago: ["Pago de la tarjeta", "bg-ink/10 text-ink"], sugerido: ["Sugerido: confirmar o rechazar", "bg-gold/20 text-ink"],
}[state] ?? [state, "bg-ink/10"]);
const CATEGORY: Record<string, string> = { general: "Gastos generales", publicidad: "Publicidad", mercaderia: "Mercadería", envio: "Envío", impuestos: "Impuestos" };
const btn = "min-h-9 rounded-md border border-ink/30 px-2.5 text-xs font-semibold hover:border-emerald disabled:opacity-40";

/**
 * «Mis gastos registrados» frente a «Cargos de la tarjeta», con el concepto original de cada fuente. Confirmar, rechazar, deshacer, marcar
 * o vincular solo cambia la conciliación. Crean gastos «Registrar este gasto» (de a uno) y «Marcar como…» (todas las líneas tildadas a la vez).
 */
export function CardComparison({ cycleId, charges, expenses, suggestions }: { cycleId: string; charges: CmpCharge[]; expenses: CmpExpense[]; suggestions: CmpSuggestion[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [target, setTarget] = useState("");
  const [registering, setRegistering] = useState<number | null>(null);
  const [form, setForm] = useState({ description: "", category: "general", date: todayYmd(), note: "" });
  const exp = new Map(expenses.map((e) => [e.id, e]));

  async function act(body: Record<string, unknown>, ok: string) {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/contabilidad/tarjetas", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cycleId, ...body }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No se pudo guardar." }); return false; }
      setMsg({ ok: true, text: data?.replayed ? "Ya estaba hecho: no se duplicó nada." : data?.note ? `${ok} ${data.note}` : ok });
      router.refresh();
      return true;
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá: no se duplica." }); return false; } finally { setBusy(false); }
  }

  const live = charges.filter((c) => !["descartada", "personal", "saldo_anterior", "pago"].includes(c.state));
  const others = charges.filter((c) => ["descartada", "personal", "saldo_anterior", "pago"].includes(c.state));
  const matchedGroups = [...Map.groupBy(live.filter((c) => c.expenseId), (c) => c.expenseId!).entries()];
  const suggested = new Map<number, CmpSuggestion[]>();
  for (const s of suggestions) suggested.set(s.chargeId, [...(suggested.get(s.chargeId) ?? []), s]);
  const onlyCard = live.filter((c) => !c.expenseId);
  const onlyMine = expenses.filter((e) => e.state === "solo_registros");
  const chosen = charges.filter((c) => picked.includes(c.id));
  const pickedSum = chosen.reduce((n, c) => n + Math.abs(c.amountMinor), 0);
  const pickedCur = chosen[0]?.currency ?? "ARS";
  const sums = (["USD", "ARS"] as const).filter((cur) => chosen.some((c) => c.currency === cur)).map((cur) => fmt(chosen.filter((c) => c.currency === cur).reduce((n, c) => n + Math.abs(c.amountMinor), 0), cur)).join(" + ");
  // Vincular con un gasto existente solo tiene sentido con líneas sueltas y de una misma moneda.
  const canLink = chosen.every((c) => !c.expenseId && c.currency === pickedCur);
  const notExpense = chosen.filter((c) => c.amountMinor <= 0 || !["consumo", "cuota", "impuesto", "comision"].includes(c.kind));
  const similar = chosen.filter((c) => !c.expenseId && suggested.has(c.id));
  const cannotClassify = notExpense.length ? `No se puede clasificar como gasto: ${notExpense.map((c) => c.description).join(", ")}.`
    : similar.length ? `Ya hay un gasto parecido para ${similar.map((c) => c.description).join(", ")}: confirmalo o rechazalo primero, así no se duplica.` : null;
  const toggle = (id: number, on: boolean) => setPicked((p) => on ? [...p, id] : p.filter((x) => x !== id));
  async function classify(category: string) {
    if (await act({ action: "classify", chargeIds: picked, category }, `${picked.length === 1 ? "1 línea marcada" : `${picked.length} líneas marcadas`} como ${CATEGORY[category].toLowerCase()}.`)) { setPicked([]); setTarget(""); }
  }
  const targetExp = exp.get(target);

  const ChargeCell = ({ c }: { c: CmpCharge }) => <div>
    <p className="font-semibold">{c.description}{c.installmentNo && <span className="ml-1 font-normal text-ink/70">cuota {c.installmentNo}/{c.installmentTotal}</span>}</p>
    <p className="text-xs text-ink/70">{d(c.occurredOn)}{c.postedOn ? ` · presentado ${d(c.postedOn)}` : ""}{c.merchant ? ` · ${c.merchant}` : ""} · {KIND[c.kind] ?? c.kind}</p>
    <p className={`tabular-nums font-semibold ${c.amountMinor < 0 ? "text-emerald" : ""}`}>{fmt(c.amountMinor, c.currency)}</p>
    {c.note && <p className="text-xs italic">Nota: {c.note}</p>}
  </div>;
  const ExpenseCell = ({ e }: { e: CmpExpense }) => <div>
    <p className="font-semibold">{e.description}</p>
    <p className="text-xs text-ink/70">{d(e.day)} · {CATEGORY[e.category] ?? e.category} · {e.id.slice(0, 18)}</p>
    <p className="tabular-nums font-semibold">{fmt(e.amountMinor, e.currency)}</p>
  </div>;
  const Chip = ({ state, extra }: { state: string; extra?: string }) => { const [label, cls] = chip(state); return <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${cls}`}>{label}{extra ? ` · ${extra}` : ""}</span>; };

  return <div className="mt-3">
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mb-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
    <div className="overflow-x-auto rounded-xl border border-ink/15 bg-white">
      <table className="w-full min-w-[980px] text-sm" data-testid="tabla-conciliacion">
        <thead className="bg-paper-2 text-left text-xs"><tr><th className="w-[38%] px-3 py-2">Mis gastos registrados</th><th className="w-[38%] px-3">Cargos de la tarjeta</th><th className="px-3">Estado y acciones</th></tr></thead>
        <tbody className="divide-y divide-ink/10 align-top">
          {matchedGroups.map(([eid, cs]) => {
            const e = exp.get(eid);
            const sum = cs.reduce((n, c) => n + Math.abs(c.amountMinor), 0);
            const state = cs.some((c) => c.state === "coincide") ? "coincide" : "diferencia";
            return <tr key={`m-${eid}`} data-testid={`par-${eid}`}>
              <td className="px-3 py-2">{e ? <ExpenseCell e={e} /> : <span className="text-ink/60">Gasto {eid}</span>}</td>
              <td className="space-y-2 px-3 py-2">{cs.map((c) => c.createdExpenseId === eid ? <label key={c.id} className="flex gap-2"><input type="checkbox" className="mt-1 size-4" checked={picked.includes(c.id)} onChange={(ev) => toggle(c.id, ev.target.checked)} aria-label={`Elegir ${c.description} para cambiar la categoría`} /><ChargeCell c={c} /></label> : <ChargeCell key={c.id} c={c} />)}{cs.length > 1 && <p className="text-xs font-semibold">Suma de {cs.length} líneas: {fmt(sum, cs[0].currency)}</p>}</td>
              <td className="space-y-2 px-3 py-2"><Chip state={state} extra={state === "diferencia" && e ? `diferencia ${fmt(sum - e.amountMinor, cs[0].currency)}` : cs[0].createdExpenseId ? "gasto creado desde el cargo" : undefined} />
                <div className="flex flex-wrap gap-1">{cs.map((c) => <button key={c.id} type="button" className={btn} disabled={busy} onClick={() => act({ action: "undo", chargeId: c.id }, "Vínculo deshecho.")}>Deshacer{cs.length > 1 ? ` línea ${c.id}` : ""}</button>)}</div></td>
            </tr>;
          })}
          {onlyCard.map((c) => {
            const sug = suggested.get(c.id) ?? [];
            return <tr key={`c-${c.id}`} data-testid={`cargo-${c.id}`}>
              <td className="px-3 py-2">{sug.length ? <div className="space-y-2">{sug.map((s) => { const e = exp.get(s.expenseId); return e ? <div key={s.expenseId} className="rounded border border-dashed border-gold p-2"><ExpenseCell e={e} />
                <p className="mt-1 text-xs">Motivo: {s.reasons.join(" · ")}</p>
                <div className="mt-1 flex gap-1"><button type="button" className={btn} disabled={busy} onClick={() => act({ action: "match", chargeIds: [c.id], expenseId: s.expenseId }, "Vínculo confirmado.")}>Confirmar</button>
                  <button type="button" className={btn} disabled={busy} onClick={() => act({ action: "reject", chargeId: c.id, expenseId: s.expenseId }, "Sugerencia rechazada.")}>Rechazar</button></div></div> : null; })}
                {sug[0]?.ambiguous && <p className="text-xs font-semibold text-vermilion">Ambiguo: hay más de un gasto posible. Queda pendiente hasta que elijas.</p>}</div>
                : <span className="text-xs text-ink/60">—</span>}</td>
              <td className="px-3 py-2"><label className="flex gap-2"><input type="checkbox" className="mt-1 size-4" checked={picked.includes(c.id)} onChange={(ev) => toggle(c.id, ev.target.checked)} aria-label={`Elegir ${c.description} para marcar o vincular`} /><ChargeCell c={c} /></label></td>
              <td className="space-y-2 px-3 py-2"><Chip state={sug.length ? "sugerido" : "solo_tarjeta"} />
                <div className="flex flex-wrap gap-1">
                  {c.amountMinor > 0 && ["consumo", "cuota", "impuesto", "comision"].includes(c.kind) && <button type="button" className={btn} disabled={busy} onClick={() => { setRegistering(c.id); setForm({ description: c.description, category: "general", date: c.occurredOn, note: "" }); }}>Registrar este gasto</button>}
                  <button type="button" className={btn} disabled={busy} onClick={() => { const note = window.prompt("Nota (opcional): por qué es personal o no del negocio") ?? ""; void act({ action: "flags", chargeId: c.id, personal: true, note }, "Marcado como personal; sigue visible."); }}>Personal / no del negocio</button>
                  <button type="button" className={btn} disabled={busy} onClick={() => act({ action: "flags", chargeId: c.id, discard: true, discardReason: "Fila duplicada" }, "Fila descartada (queda en el historial).")}>Descartar duplicada</button>
                </div>
                {registering === c.id && <div className="rounded-lg border border-emerald p-2 text-xs" data-testid="registrar-gasto">
                  <p className="font-semibold">Revisá los datos. Se creará UN gasto pagado con tarjeta y quedará vinculado a este cargo.</p>
                  <label className="mt-1 block">Concepto<input className="block min-h-9 w-full rounded border border-ink/30 px-1.5" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
                  <label className="mt-1 block">Categoría<select className="block min-h-9 w-full rounded border border-ink/30" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{[["general", "Gastos generales"], ["publicidad", "Publicidad"], ["mercaderia", "Mercadería"], ["envio", "Envíos"], ["impuestos", "Impuestos"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label className="mt-1 block">Fecha<input type="date" className="block min-h-9 rounded border border-ink/30 px-1.5" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
                  <p className="mt-1">Importe: <b>{fmt(c.amountMinor, c.currency)}</b> (el del cargo)</p>
                  <div className="mt-2 flex gap-2"><button type="button" className="min-h-9 rounded bg-emerald px-3 font-semibold text-paper disabled:opacity-50" disabled={busy || !form.description.trim()} onClick={async () => {
                    if (await act({ action: "register_expense", chargeId: c.id, description: form.description, category: form.category, spentAt: Date.parse(`${form.date}T12:00:00-03:00`) }, "Gasto registrado y vinculado.")) setRegistering(null);
                  }}>Confirmar y registrar</button><button type="button" className="underline" onClick={() => setRegistering(null)}>Cancelar</button></div>
                </div>}
              </td>
            </tr>;
          })}
          {onlyMine.map((e) => <tr key={`e-${e.id}`} data-testid={`gasto-${e.id}`}>
            <td className="px-3 py-2"><ExpenseCell e={e} /></td><td className="px-3 py-2 text-xs text-ink/60">No aparece en el resumen de este ciclo</td>
            <td className="px-3 py-2"><Chip state="solo_registros" /></td>
          </tr>)}
          {!matchedGroups.length && !onlyCard.length && !onlyMine.length && <tr><td colSpan={3} className="px-3 py-4 text-ink/70">Todavía no hay cargos ni gastos para comparar.</td></tr>}
        </tbody>
      </table>
    </div>

    {picked.length > 0 && <div className="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald bg-white p-3 text-sm shadow" data-testid="vinculo-manual">
      <span><b>{picked.length}</b> {picked.length === 1 ? "línea elegida" : "líneas elegidas"} · suma <b>{sums}</b></span>
      <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Marcar las líneas elegidas"><span className="font-semibold">Marcar como</span>
        {["mercaderia", "impuestos", "envio"].map((k) => <button key={k} type="button" className="min-h-9 rounded bg-emerald px-3 font-semibold text-paper disabled:opacity-50" disabled={busy || Boolean(cannotClassify)} onClick={() => classify(k)}>{CATEGORY[k]}</button>)}
      </span>
      {canLink && <><label>o vincular con<select className="ml-1 min-h-9 rounded border border-ink/30" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Elegí un gasto…</option>{expenses.filter((e) => e.currency === pickedCur).map((e) => <option key={e.id} value={e.id}>{d(e.day)} · {e.description} · {fmt(e.amountMinor, e.currency)}{e.state !== "solo_registros" ? " (ya vinculado)" : ""}</option>)}</select></label>
      {targetExp && <span className={pickedSum === targetExp.amountMinor ? "text-emerald" : "text-vermilion"}>{pickedSum === targetExp.amountMinor ? "La suma coincide" : `Diferencia ${fmt(pickedSum - targetExp.amountMinor, pickedCur)}`}</span>}
      <button type="button" className="min-h-9 rounded bg-ink px-3 font-semibold text-paper disabled:opacity-50" disabled={busy || !target} onClick={async () => { if (await act({ action: "match", chargeIds: picked, expenseId: target }, "Líneas vinculadas.")) { setPicked([]); setTarget(""); } }}>Vincular</button></>}
      <button type="button" className="underline" onClick={() => setPicked([])}>Limpiar</button>
      <p className={`w-full text-xs ${cannotClassify ? "font-semibold text-vermilion" : "text-ink/70"}`}>{cannotClassify ?? "Se registran como gastos del negocio pagados con tarjeta. Si te equivocás, tildalas de nuevo y elegí otra categoría."}</p>
    </div>}

    {others.length > 0 && <details className="mt-4 rounded-xl border border-ink/15 bg-white p-3 text-sm" open>
      <summary className="cursor-pointer font-semibold">Otras líneas del resumen ({others.length}): saldo anterior, pagos, personales y descartadas</summary>
      <ul className="mt-2 divide-y divide-ink/10">{others.map((c) => <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-2">
        <ChargeCell c={c} />
        <div className="space-y-1 text-right"><Chip state={c.state} extra={c.discardReason ?? undefined} />
          {c.state === "personal" && <button type="button" className={`${btn} block`} disabled={busy} onClick={() => act({ action: "flags", chargeId: c.id, personal: false }, "Ya no está marcado como personal.")}>Quitar marca personal</button>}
          {c.state === "descartada" && <button type="button" className={`${btn} block`} disabled={busy} onClick={() => act({ action: "flags", chargeId: c.id, discard: false }, "Fila restaurada.")}>Restaurar fila</button>}
        </div>
      </li>)}</ul>
    </details>}
  </div>;
}
