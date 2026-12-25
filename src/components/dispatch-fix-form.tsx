"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { newKey } from "./admin-form";
import type { ReceiveRow } from "./dispatch-receive-form";

const box = "min-h-11 w-20 rounded-md border border-ink/40 bg-white px-2 text-right tabular-nums";
const int = (s: string) => /^\d{1,5}$/.test(s.trim()) ? Number(s) : null;

/** Después de recibir: qué faltó, qué vino dañado y qué sobró. Los números son el total final de cada renglón; el stock se corrige con la diferencia. */
export function DispatchFixForm({ shipmentId, rows, extras, products }: {
  shipmentId: string; rows: Array<ReceiveRow & { productId: string }>; extras: Array<{ productId: string; title: string; quantity: number }>; products: Array<{ id: string; title: string }>;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<number, { missing: string; damaged: string }>>({});
  const [more, setMore] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const operation = useRef({ content: "", key: newKey() });
  if (!rows.length) return null;
  const get = (r: ReceiveRow) => values[r.parcelId] ?? { missing: String(r.missing), damaged: String(r.damaged) };
  const known = [...new Map([...rows.map((r) => [r.productId, r.title] as const), ...extras.map((e) => [e.productId, e.title] as const), ...added.map((id) => [id, products.find((p) => p.id === id)?.title ?? id] as const)])]
    .filter(([id]) => products.some((p) => p.id === id));
  const saved = (id: string) => extras.find((e) => e.productId === id)?.quantity ?? 0;
  const lines = rows.map((r) => ({ r, missing: int(get(r).missing), damaged: int(get(r).damaged) }));
  const bad = lines.find((l) => l.missing === null || l.damaged === null || l.missing + l.damaged > l.r.quantity);
  const badExtra = known.find(([id]) => more[id] !== undefined && int(more[id]) === null);
  const edits = lines.filter((l) => l.missing !== l.r.missing || l.damaged !== l.r.damaged);
  const extraEdits = known.filter(([id]) => more[id] !== undefined && int(more[id]) !== saved(id));
  const nothing = !edits.length && !extraEdits.length;

  async function submit() {
    if (busy || bad || badExtra || nothing) return;
    const payload = { reason: reason.trim(), lines: edits.map((l) => ({ parcelId: l.r.parcelId, expectedRevision: l.r.revision, missing: l.missing, damaged: l.damaged })),
      extras: extraEdits.map(([id]) => ({ productId: id, quantity: int(more[id]), expected: saved(id) })) };
    const content = JSON.stringify(payload);
    if (operation.current.content !== content) operation.current = { content, key: newKey() };
    setBusy(true); setMessage(null);
    try {
      const res = await fetch("/api/admin/envios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "correct_dispatch", shipmentId, operationKey: operation.current.key, ...payload }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setMessage({ error: true, text: data?.error?.message ?? "No se pudo guardar la corrección." }); return; }
      setMessage({ error: false, text: "Corrección guardada. El stock ya quedó actualizado." });
      setValues({}); setMore({}); setAdded([]); setReason(""); operation.current = { content: "", key: newKey() };
      router.refresh();
    } catch { setMessage({ error: true, text: "Se cortó la conexión. Podés reintentar: no se duplica." }); }
    finally { setBusy(false); }
  }

  return <details className="w-full text-sm" data-testid="corregir-despacho">
    <summary className="min-h-11 cursor-pointer content-center font-semibold underline underline-offset-4">Corregir lo que llegó (faltó, vino dañado o sobró)</summary>
    <p className="mt-1 text-ink/75">Poné el total de cada producto. Lo que faltó o vino dañado sale de tu stock; lo que sobró se suma.</p>
    <ul className="mt-2 divide-y divide-ink/10 border-y border-ink/10">{lines.map(({ r }) => <li key={r.parcelId} className="flex flex-wrap items-end gap-x-4 gap-y-2 py-2" data-testid="corregir-despacho-linea">
      <span className="min-w-[12rem] flex-1"><b>{r.title}</b><span className="block text-xs text-ink/75">Venían {r.quantity} · {r.purchaseLabel} · {r.destination}</span></span>
      {(["missing", "damaged"] as const).map((f) => <label key={f} className="text-xs font-semibold">{f === "missing" ? "Faltaron" : "Dañadas"}
        <input inputMode="numeric" className={`block ${box}`} value={get(r)[f]} disabled={busy} aria-label={`${r.title}: ${f === "missing" ? "faltaron" : "dañadas"}`}
          onChange={(e) => setValues((old) => ({ ...old, [r.parcelId]: { ...get(r), [f]: e.target.value } }))} /></label>)}
    </li>)}</ul>
    <h4 className="mt-4 font-semibold">¿Sobró algo?</h4>
    <ul className="mt-1 divide-y divide-ink/10">{known.map(([id, title]) => <li key={id} className="flex items-center justify-between gap-3 py-1.5"><span>{title}</span>
      <input inputMode="numeric" className={box} value={more[id] ?? String(saved(id))} disabled={busy} aria-label={`${title}: sobraron`} onChange={(e) => setMore((old) => ({ ...old, [id]: e.target.value }))} /></li>)}</ul>
    <label className="mt-2 grid gap-1 text-xs font-semibold">Vino otro producto que no estaba en el despacho
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre" className="min-h-11 rounded-md border border-ink/40 bg-white px-3 text-base font-normal" /></label>
    {search.trim().length >= 2 && <ul className="max-h-48 overflow-y-auto rounded border border-ink/20">{products.filter((p) => p.title.toLowerCase().includes(search.trim().toLowerCase()) && !known.some(([id]) => id === p.id)).slice(0, 20)
      .map((p) => <li key={p.id}><button type="button" className="min-h-11 w-full px-2 text-left hover:bg-paper-2" onClick={() => { setAdded((a) => [...a, p.id]); setMore((m) => ({ ...m, [p.id]: "1" })); setSearch(""); }}>{p.title}</button></li>)}</ul>}
    {(bad || badExtra) && <p role="alert" className="mt-2 text-vermilion">{bad ? `Revisá «${bad.r.title}»: las faltantes y dañadas no pueden sumar más de ${bad.r.quantity}.` : "Revisá los sobrantes: van números enteros."}</p>}
    <div className="mt-3 flex flex-wrap items-end gap-3">
      <label className="min-w-[200px] flex-1 text-xs font-semibold">Qué pasó<input value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} placeholder="Ej.: faltó una caja" className="block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base font-normal" /></label>
      <button type="button" onClick={() => void submit()} disabled={busy || nothing || Boolean(bad) || Boolean(badExtra) || reason.trim().length < 3} className="min-h-11 rounded-lg bg-ink px-5 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Guardar corrección"}</button>
    </div>
    {message && <p role={message.error ? "alert" : "status"} className={`mt-2 font-semibold ${message.error ? "text-vermilion" : "text-emerald"}`}>{message.text}</p>}
  </details>;
}
