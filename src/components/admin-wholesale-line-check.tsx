"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { WholesaleLineCheck } from "@/features/pedidos/wholesale-line-checks";

/** Estado de compra de la línea: sale de las unidades asignadas desde compras (pueden venir de varias). No se marca a mano. */
function OrderStatus({ assigned, quantity, legacy, fromStock }: { assigned: number; quantity: number; legacy: boolean; fromStock: boolean }) {
  if (fromStock) return <p className="text-sm font-semibold text-emerald" data-testid="linea-de-stock">📦 Sale de tu stock · ya descontado</p>;
  const full = assigned >= quantity && quantity > 0;
  const shown = legacy && !full ? quantity : assigned;
  const state = full || legacy ? "comprado" : assigned > 0 ? "parcial" : "sin_comprar";
  return <p className="flex flex-wrap items-center gap-x-2 font-semibold" data-testid="estado-pedido-proveedor" data-asignadas={`${assigned}/${quantity}`} data-estado={state}>
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs tabular-nums ${state === "comprado" ? "bg-emerald text-paper" : state === "parcial" ? "bg-amber-100 text-ink" : "bg-paper-2 text-ink/80"}`}>
      {state === "comprado" ? "✅" : state === "parcial" ? "🟡" : "⬜"} {shown}/{quantity}
    </span>
    <span>{full ? "Comprado" : legacy ? "Comprado (marcado a mano antes)" : assigned > 0 ? `Parcialmente comprado · falta asignar ${quantity - assigned}` : "Sin comprar"}</span>
  </p>;
}

export function AdminWholesaleLineCheck({ endpoint, lineId, title, initial, editable, assigned, quantity, legacy, fromStock = false }: {
  endpoint: string; lineId: number; title: string; initial: WholesaleLineCheck; editable: boolean; assigned: number; quantity: number; legacy: boolean; fromStock?: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [note, setNote] = useState(initial.note);
  const [busy, setBusy] = useState(false);
  const [pendingOrdered, setPendingOrdered] = useState<boolean | null>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const saving = useRef(false);

  async function save(change: { ordered: boolean } | { note: string }) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    if ("ordered" in change) setPendingOrdered(change.ordered);
    setMessage(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "wholesale_line_check", lineId, version: saved.version, ...change }),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage({ error: true, text: result.error?.message ?? "No se pudo guardar." });
        return;
      }
      setSaved(result);
      if ("note" in change) setNote(result.note);
      setMessage({ error: false, text: "Guardado." });
      router.refresh();
    } catch {
      setMessage({ error: true, text: "Se cortó la conexión. Podés reintentar." });
    } finally {
      saving.current = false;
      setPendingOrdered(null);
      setBusy(false);
    }
  }

  if (!editable) return <div className="text-xs text-ink/75">
    <OrderStatus fromStock={fromStock} assigned={assigned} quantity={quantity} legacy={legacy} />
    {initial.note && <p className="mt-1 whitespace-pre-wrap break-words"><b>Nota interna</b> {initial.note}</p>}
  </div>;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (note.trim() !== saved.note) void save({ note });
  }

  return <div className="text-sm">
    <OrderStatus fromStock={fromStock} assigned={assigned} quantity={quantity} legacy={legacy && (pendingOrdered ?? saved.ordered)} />
    {assigned < quantity && !(legacy && (pendingOrdered ?? saved.ordered)) && <p className="mt-0.5 text-xs text-ink/75">Se marca solo cuando asignás las unidades desde una compra (en «Asignar unidades de una compra», más arriba).</p>}
    {legacy && (pendingOrdered ?? saved.ordered) && <p className="mt-0.5 text-xs text-ink/75">
      Quedó marcado con la casilla anterior. Ahora la marca sale de las unidades asignadas.{" "}
      <button type="button" disabled={busy} onClick={() => { void save({ ordered: false }); }} className="font-semibold underline disabled:opacity-50" aria-label={`Quitar la marca manual de ${title}`}>Quitar marca</button>
    </p>}
    <details className="mt-1">
      <summary className="cursor-pointer text-xs font-semibold underline">{saved.note ? "Ver o editar nota interna" : "Agregar nota interna"}</summary>
      <form onSubmit={submit} className="mt-2">
        <label htmlFor={`wholesale-note-${lineId}`} className="sr-only">{`Nota interna de ${title}`}</label>
        <textarea id={`wholesale-note-${lineId}`} className="block w-full rounded-md border border-ink/30 px-2 py-1" rows={2}
          maxLength={500} disabled={busy} value={note} onChange={(event) => setNote(event.target.value)} />
        <button type="submit" disabled={busy || note.trim() === saved.note} className="mt-2 min-h-9 rounded-md bg-ink px-3 text-xs font-semibold text-paper disabled:opacity-50">Guardar nota</button>
      </form>
    </details>
    {message && <p className={`mt-1 text-xs ${message.error ? "text-vermilion" : "text-emerald"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
  </div>;
}
