"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { newKey } from "@/components/admin-form";

const step = "h-10 w-9 text-lg leading-none hover:bg-paper-2 disabled:opacity-30";

/** Cantidad de un producto dentro de un despacho que todavía no salió: − cantidad + y quitar, en el mismo renglón. «Guardar» aparece solo si cambió. */
export function DispatchQuantity({ endpoint, body, title, quantity }: { endpoint: string; body: Record<string, unknown>; title: string; quantity: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(quantity));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(newKey());
  const n = /^\d+$/.test(value.trim()) ? Number(value) : 0;
  const changed = value.trim() !== String(quantity);

  function change(next: string) { setValue(next); setError(""); }
  async function save(next: number) {
    if (busy) return;
    if (next === 0 && !window.confirm(`¿Quitar ${quantity} × ${title} de este despacho? Quedarán pendientes en su compra.`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, quantity: next, idempotencyKey: key.current }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo guardar."); return; }
      router.refresh();
    } catch {
      setError("No hay conexión con el servidor. Reintentá.");
    } finally {
      key.current = newKey();
      setBusy(false);
    }
  }

  return <form className="contents" onSubmit={(e) => { e.preventDefault(); if (changed && n > 0) void save(n); }}>
    <div className="flex shrink-0 items-center gap-1">
      <div className="flex items-center overflow-hidden rounded-lg border border-ink/25 bg-white">
        <button type="button" className={step} disabled={busy || n <= 1} aria-label={`Una menos de ${title}`} onClick={() => change(String(n - 1))}>−</button>
        <input className="h-10 w-10 text-center font-semibold tabular-nums" inputMode="numeric" maxLength={5} value={value} disabled={busy} aria-label={`Cantidad de ${title}`} onChange={(e) => change(e.target.value)} />
        <button type="button" className={step} disabled={busy} aria-label={`Una más de ${title}`} onClick={() => change(String(n + 1))}>+</button>
      </div>
      <button type="button" className="h-10 w-10 rounded-lg text-ink/65 hover:bg-vermilion/10 hover:text-vermilion disabled:opacity-30" disabled={busy} aria-label={`Quitar ${title}`} title="Quitar del despacho" onClick={() => void save(0)}>✕</button>
    </div>
    {(changed || error) && <div className="flex w-full flex-wrap items-center justify-end gap-3 text-sm">
      {error && <span role="alert" className="font-semibold text-vermilion">{error}</span>}
      {changed && <><button type="button" className="min-h-10 underline" disabled={busy} onClick={() => change(String(quantity))}>Deshacer</button>
        <button type="submit" className="min-h-10 rounded-lg bg-emerald px-4 font-semibold text-paper disabled:opacity-50" disabled={busy || n < 1}>{busy ? "Guardando…" : "Guardar"}</button></>}
    </div>}
  </form>;
}
