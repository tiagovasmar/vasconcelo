"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { dateToMs, newKey, todayYmd } from "./admin-form";

type Line = { lineId: number; title: string; sku: string; quantity: number; delivered: number; lost: number };
type Batch = { key: string; deliveredAt: number; createdAt: number; createdByEmail: string; note: string | null; items: Array<{ title: string; quantity: number }> };

const show = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "medium" }).format(ms);

/**
 * Entregas parciales de un pedido mayorista: por producto, unidades pedidas, entregadas y pendientes; formulario para registrar una entrega (varios productos a la vez)
 * e historial. La validación real (enteros, positivos, sin superar lo pendiente, sin duplicar) es del servidor; acá solo se ayuda a cargar.
 * Una clave por intento: un doble toque o un reintento tras un corte reutiliza la misma clave y el servidor no suma dos veces.
 */
export function AdminWholesalePartialDelivery({ endpoint, lines, history, editable, deliveredAt }: {
  endpoint: string; lines: Line[]; history: Batch[]; editable: boolean; deliveredAt: number | null;
}) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<number, string>>({});
  const [date, setDate] = useState(todayYmd);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const key = useRef(newKey());
  const pendingOf = (l: Line) => Math.max(0, l.quantity - l.lost - l.delivered);
  const totalUnits = lines.reduce((n, l) => n + l.quantity - l.lost, 0);
  const deliveredUnits = lines.reduce((n, l) => n + Math.min(l.delivered, l.quantity - l.lost), 0);
  const pendingUnits = totalUnits - deliveredUnits;
  const open = lines.filter((l) => pendingOf(l) > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const chosen: Array<{ lineId: number; quantity: number }> = [];
    for (const l of open) {
      const raw = (qty[l.lineId] ?? "").trim();
      if (!raw || raw === "0") continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0) { setMsg({ ok: false, text: `La cantidad de «${l.title}» tiene que ser un número entero.` }); return; }
      chosen.push({ lineId: l.lineId, quantity: n });
    }
    if (!chosen.length) { setMsg({ ok: false, text: "Escribí cuántas unidades entregaste de al menos un producto." }); return; }
    const deliveredMs = dateToMs(date);
    if (deliveredMs === null) { setMsg({ ok: false, text: "Elegí la fecha de la entrega." }); return; }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "wholesale_partial_delivery", lines: chosen, deliveredAt: deliveredMs, note: note.trim() || null, idempotencyKey: key.current }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? "No se pudo registrar la entrega." }); return; }
      setMsg({ ok: true, text: data?.replayed ? "Esa entrega ya estaba registrada: no se duplicó." : data?.complete ? "Entrega registrada. Se entregaron todas las unidades." : "Entrega parcial registrada." });
      key.current = newKey();
      setQty({});
      setNote("");
      router.refresh();
    } catch {
      setMsg({ ok: false, text: "Se cortó la conexión. No cambies nada y tocá «Registrar entrega» de nuevo: no se duplica." });
    } finally {
      setBusy(false);
    }
  }

  return <div data-testid="entregas-parciales">
    <p className="mt-1 text-sm" data-testid="entregas-estado">
      {pendingUnits <= 0 && deliveredUnits > 0 ? <b className="text-emerald">Entregado: {deliveredUnits} de {totalUnits} u.</b>
        : deliveredUnits > 0 ? <><b className="rounded-full bg-gold/40 px-2 py-0.5">Entrega parcial</b> {deliveredUnits} de {totalUnits} u. entregadas · faltan {pendingUnits}</>
        : deliveredAt !== null ? <b className="text-emerald">Marcado como entregado (sin detalle por producto).</b>
        : <span className="text-ink/75">Todavía no registraste entregas por producto.</span>}
    </p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[420px] text-sm">
        <thead><tr className="text-left text-xs text-ink/70"><th className="py-1 pr-2">Producto</th><th className="pr-2 text-right">Pedidas</th><th className="pr-2 text-right">Entregadas</th><th className="text-right">Pendientes</th></tr></thead>
        <tbody>{lines.map((l) => <tr key={l.lineId} className="border-t border-ink/10" data-testid="entrega-producto">
          <td className="py-1.5 pr-2">{l.title}{l.lost > 0 && <span className="block text-xs font-semibold text-vermilion">Perdidas: {l.lost}</span>}</td>
          <td className="pr-2 text-right tabular-nums">{l.quantity}</td>
          <td className="pr-2 text-right tabular-nums">{l.delivered}</td>
          <td className={`text-right font-semibold tabular-nums ${pendingOf(l) ? "" : "text-emerald"}`} data-testid="entrega-pendiente">{pendingOf(l)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {editable && open.length > 0 && <details className="mt-4 rounded-lg border border-ink/15 bg-paper-2 p-3" data-testid="registrar-entrega-parcial">
      <summary className="cursor-pointer text-sm font-semibold underline">Registrar entrega parcial</summary>
      <form onSubmit={submit} className="mt-3 grid gap-3">
        <p className="text-xs text-ink/75">Escribí cuántas unidades entregaste de cada producto (dejá vacío lo que no entregaste). No cambia el saldo ni registra cobros.</p>
        <ul className="grid gap-2">{open.map((l) => <li key={l.lineId} className="flex items-center justify-between gap-3">
          <label htmlFor={`entrega-${l.lineId}`} className="min-w-0 text-sm"><span className="line-clamp-2">{l.title}</span><span className="block text-xs text-ink/70">Pendientes: {pendingOf(l)}</span></label>
          <input id={`entrega-${l.lineId}`} inputMode="numeric" type="number" min={0} max={pendingOf(l)} step={1} value={qty[l.lineId] ?? ""} placeholder="0"
            onChange={(e) => setQty((q) => ({ ...q, [l.lineId]: e.target.value }))} data-testid="entrega-cantidad"
            className="min-h-11 w-20 shrink-0 rounded-md border border-ink/40 bg-white px-2 text-right text-base tabular-nums" />
        </li>)}</ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Fecha de la entrega
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="min-h-11 rounded-md border border-ink/40 bg-white px-3" data-testid="entrega-fecha" />
          </label>
          <label className="grid gap-1 text-sm">Nota (opcional, interna)
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="min-h-11 rounded-md border border-ink/40 bg-white px-3" />
          </label>
        </div>
        <button disabled={busy} className="min-h-11 w-full rounded-md bg-emerald px-4 text-sm font-bold text-paper disabled:opacity-50 sm:w-fit" data-testid="entrega-enviar">{busy ? "Registrando…" : "Registrar entrega"}</button>
      </form>
    </details>}
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
    <h3 className="mt-4 text-sm font-semibold">Historial de entregas</h3>
    {history.length === 0 ? <p className="mt-1 text-sm text-ink/75">Sin entregas registradas por producto.</p> : <ol className="mt-1 divide-y divide-ink/10 text-sm" data-testid="entregas-historial">
      {history.map((b) => <li key={b.key} className="py-2" data-testid="entrega-historial-fila">
        <b>{show(b.deliveredAt)}</b> · {b.items.map((x) => `${x.quantity} × ${x.title}`).join(", ")}
        {b.note && <span className="block text-xs text-ink/75">Nota: {b.note}</span>}
        <span className="block text-xs text-ink/60">Registrada {new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" }).format(b.createdAt)} · {b.createdByEmail}</span>
      </li>)}
    </ol>}
  </div>;
}
