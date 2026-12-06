"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { dateToMs, newKey, todayYmd } from "./admin-form";

export type ReceiveRow = {
  parcelId: number; revision: number; purchaseId: string; purchaseLabel: string; title: string; destination: string;
  quantity: number; accepted: number; damaged: number; missing: number;
};
const n = "min-h-10 w-16 rounded-md border border-ink/40 bg-white px-2 text-right tabular-nums";

/** Recepción parcial por renglón: cantidades que llegan ahora. Lo que no se informa queda pendiente. */
export function DispatchReceiveForm({ shipmentId, rows }: { shipmentId: string; rows: ReceiveRow[] }) {
  const router = useRouter();
  const pendingRows = rows.filter((r) => r.quantity - r.accepted - r.damaged - r.missing > 0);
  const [values, setValues] = useState<Record<number, { good: string; damaged: string; missing: string }>>({});
  const [date, setDate] = useState(todayYmd());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const key = useRef(newKey());
  if (!pendingRows.length) return null;
  const get = (id: number) => values[id] ?? { good: "", damaged: "", missing: "" };
  const num = (s: string) => (s === "" ? 0 : Number(s));
  function set(id: number, field: "good" | "damaged" | "missing", value: string) {
    key.current = newKey();
    setDone("");
    setValues((old) => ({ ...old, [id]: { ...get(id), [field]: value } }));
  }
  const problems = pendingRows.filter((r) => {
    const v = get(r.parcelId);
    const total = num(v.good) + num(v.damaged) + num(v.missing);
    return [v.good, v.damaged, v.missing].some((x) => x !== "" && (!Number.isInteger(Number(x)) || Number(x) < 0)) || total > r.quantity - r.accepted - r.damaged - r.missing;
  });
  const lines = pendingRows.map((r) => ({ parcelId: r.parcelId, expectedRevision: r.revision, good: num(get(r.parcelId).good), damaged: num(get(r.parcelId).damaged), missing: num(get(r.parcelId).missing) }))
    .filter((l) => l.good + l.damaged + l.missing > 0);

  async function submit() {
    const occurredAt = dateToMs(date);
    if (busy || !lines.length || problems.length || !occurredAt) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/envios", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "receive_lines", shipmentId, operationKey: key.current, occurredAt, reason: reason.trim() || undefined, lines }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo registrar la recepción."); return; }
      setDone(data?.replayed ? "Esa recepción ya estaba registrada: no cambió nada." : "Recepción registrada.");
      setValues({});
      key.current = newKey();
      router.refresh();
    } catch {
      setError("Se cortó la conexión. Podés reintentar: la misma recepción no se registra dos veces.");
    } finally { setBusy(false); }
  }

  return <details className="mt-3 rounded-lg border border-ink/15 p-3 text-sm" data-testid="recepcion-parcial">
    <summary className="cursor-pointer font-semibold">Registrar recepción parcial por producto</summary>
    <p className="mt-2 text-xs text-ink/75">Escribí lo que llegó ahora. Solo las unidades libres (reventa) recibidas en buen estado entran al stock disponible; las apartadas siguen vinculadas a su cliente y las dañadas o faltantes quedan registradas aparte.</p>
    <div className="mt-2 overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Compra · producto</th><th className="text-right">Pendiente</th><th className="text-right">Buen estado</th><th className="text-right">Dañadas</th><th className="text-right">Faltantes</th></tr></thead>
        <tbody className="divide-y divide-ink/10">{pendingRows.map((r) => {
          const pending = r.quantity - r.accepted - r.damaged - r.missing;
          const bad = problems.includes(r);
          return <tr key={r.parcelId}>
            <td className="py-2 pr-2"><b>{r.title}</b><span className="block text-xs text-ink/70">{r.purchaseLabel} · {r.destination}</span></td>
            <td className="text-right font-semibold tabular-nums">{pending}</td>
            {(["good", "damaged", "missing"] as const).map((f) => <td key={f} className="text-right">
              <input type="number" min={0} max={pending} inputMode="numeric" aria-label={`${r.title} (${r.purchaseLabel}): ${f === "good" ? "en buen estado" : f === "damaged" ? "dañadas" : "faltantes"}`}
                className={`${n} ${bad ? "border-vermilion" : ""}`} value={get(r.parcelId)[f]} placeholder="0" onChange={(e) => set(r.parcelId, f, e.target.value)} />
            </td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
    {problems.length > 0 && <p className="mt-1 text-xs text-vermilion" role="alert">Revisá las cantidades: no pueden superar lo pendiente de cada renglón.</p>}
    <div className="mt-2 flex flex-wrap items-end gap-3">
      <label className="text-xs font-semibold">Fecha real de recepción<input type="date" className="block min-h-10 rounded-md border border-ink/40 bg-white px-2" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="min-w-[200px] flex-1 text-xs font-semibold">Nota (opcional)<input className="block min-h-10 w-full rounded-md border border-ink/40 bg-white px-2 font-normal" maxLength={160} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej.: una caja con la esquina aplastada" /></label>
      <button type="button" onClick={submit} disabled={busy || !lines.length || problems.length > 0} className="min-h-10 rounded-lg bg-ink px-4 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : `Registrar recepción (${lines.reduce((s, l) => s + l.good + l.damaged + l.missing, 0)} u.)`}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-vermilion">{error}</p>}
    {done && <p role="status" className="mt-2 text-emerald">{done}</p>}
  </details>;
}
