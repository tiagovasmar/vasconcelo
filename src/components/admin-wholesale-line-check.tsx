"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { WholesaleLineCheck } from "@/features/pedidos/wholesale-line-checks";

export function AdminWholesaleLineCheck({ endpoint, lineId, title, initial, editable }: {
  endpoint: string; lineId: number; title: string; initial: WholesaleLineCheck; editable: boolean;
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
    <p>{initial.ordered ? "Pedido al proveedor" : "Compra sin marcar"}</p>
    {initial.note && <p className="mt-1 whitespace-pre-wrap break-words"><b>Nota interna</b> {initial.note}</p>}
  </div>;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (note.trim() !== saved.note) void save({ note });
  }

  return <div className="text-sm">
    <label className="flex min-h-9 items-center gap-2 font-semibold">
      <input type="checkbox" checked={pendingOrdered ?? saved.ordered} disabled={busy} aria-label={`Pedido al proveedor: ${title}`}
        onChange={(event) => { void save({ ordered: event.currentTarget.checked }); }} className="h-5 w-5 shrink-0 accent-emerald" />
      {(pendingOrdered ?? saved.ordered) ? "Pedido al proveedor" : "Sin marcar como pedido"}
    </label>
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
