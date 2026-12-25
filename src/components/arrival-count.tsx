"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { newKey } from "@/components/admin-form";
import type { ArrivalCount } from "@/features/importaciones/ingreso-stock";

/** Aviso grande del Inicio: contá lo que llegó de cada despacho y confirmá. Corrige el stock con la diferencia y desaparece. */
export function ArrivalCounts({ dispatches }: { dispatches: ArrivalCount[] }) {
  // El mensaje vive acá porque la tarjeta desaparece al confirmar.
  const [done, setDone] = useState("");
  if (!dispatches.length && !done) return null;
  return <div className="mt-4 space-y-4" data-testid="conteo-inicio">
    {done && <p role="status" className="rounded-xl border-2 border-emerald bg-white p-4 text-lg font-semibold text-emerald">{done}</p>}
    {dispatches.map((d) => <CountCard key={d.shipmentId} dispatch={d} onDone={setDone} />)}
  </div>;
}

function CountCard({ dispatch: d, onDone }: { dispatch: ArrivalCount; onDone: (text: string) => void }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef({ content: "", key: newKey() });
  const rows = d.lines.map((l) => { const text = values[l.productId] ?? String(l.counted); return { ...l, text, received: /^\d{1,5}$/.test(text.trim()) ? Number(text) : null }; });
  const bad = rows.find((r) => r.received === null || (r.received > r.ordered && !r.canExceed));
  const missing = rows.reduce((n, r) => n + Math.max(0, r.ordered - (r.received ?? r.ordered)), 0), extra = rows.reduce((n, r) => n + Math.max(0, (r.received ?? 0) - r.ordered), 0);
  const total = d.lines.reduce((n, l) => n + l.ordered, 0);
  const summary = [missing && `${missing === 1 ? "faltó" : "faltaron"} ${missing}`, extra && `${extra === 1 ? "sobró" : "sobraron"} ${extra}`].filter(Boolean).join(" y ");
  const set = (id: string, n: number) => setValues((v) => ({ ...v, [id]: String(Math.max(0, n)) }));

  async function submit() {
    if (busy || bad) return;
    if (!window.confirm(summary ? `¿Confirmás que ${summary}? Se corrige el stock.` : `¿Confirmás que llegaron las ${total} unidades?`)) return;
    const lines = rows.map((r) => ({ productId: r.productId, ordered: r.ordered, received: r.received })), content = JSON.stringify(lines);
    if (operation.current.content !== content) operation.current = { content, key: newKey() };
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/envios", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "confirm_arrival", shipmentId: d.shipmentId, operationKey: operation.current.key, lines }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) { setError(data?.error?.message ?? "No se pudo confirmar."); return; }
      onDone(`«${d.label}»: ${summary ? `${summary}. El stock ya está corregido.` : "llegó todo. Listo."}`);
      router.refresh();
    } catch { setError("Se cortó la conexión. Podés reintentar: no se duplica."); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby={`conteo-${d.shipmentId}`} className="rounded-2xl border-4 border-gold bg-white p-4 shadow-lg sm:p-6" data-testid="conteo-despacho">
    <h2 id={`conteo-${d.shipmentId}`} className="text-2xl font-bold tracking-tight sm:text-3xl">Contá lo que llegó</h2>
    <p className="mt-1 text-base"><b>{d.label}</b> · {total} {total === 1 ? "unidad" : "unidades"}. {d.inStock ? "Tu parte ya está en stock: si falta o sobra algo, se corrige al confirmar." : "Al confirmar, tu parte pasa al stock."}</p>
    <ul className="mt-4 divide-y divide-ink/15 border-y border-ink/15">{rows.map((r) => { const diff = r.received === null ? 0 : r.received - r.ordered; return <li key={r.productId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <span className="min-w-[12rem] flex-1"><b className="block leading-snug">{r.title}</b><span className="text-sm">Pediste <b>{r.ordered}</b>{diff !== 0 && <b className="text-vermilion"> · {diff < 0 ? `falta${diff === -1 ? "" : "n"} ${-diff}` : `sobra${diff === 1 ? "" : "n"} ${diff}`}</b>}</span>
        {diff > 0 && !r.canExceed && <span className="block text-sm text-vermilion">Este artículo no está en la tienda: el sobrante no se puede sumar.</span>}</span>
      <span className="flex items-end gap-1"><button type="button" aria-label={`Una menos de ${r.title}`} disabled={busy || !r.received} onClick={() => set(r.productId, (r.received ?? r.ordered) - 1)} className="h-12 w-12 rounded-lg border border-ink/40 text-xl font-bold disabled:opacity-40">−</button>
        <label className="text-center text-xs font-semibold">Llegaron<input inputMode="numeric" value={r.text} disabled={busy} onChange={(e) => setValues((v) => ({ ...v, [r.productId]: e.target.value }))} className="block h-12 w-20 rounded-lg border border-ink/40 text-center text-xl font-bold tabular-nums" /></label>
        <button type="button" aria-label={`Una más de ${r.title}`} disabled={busy} onClick={() => set(r.productId, (r.received ?? r.ordered) + 1)} className="h-12 w-12 rounded-lg border border-ink/40 text-xl font-bold disabled:opacity-40">+</button></span></li>; })}</ul>
    {error && <p role="alert" className="mt-3 font-semibold text-vermilion">{error}</p>}
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
      <button type="button" onClick={() => void submit()} disabled={busy || Boolean(bad)} className="min-h-14 w-full rounded-xl bg-emerald px-6 text-lg font-bold text-white disabled:opacity-50 sm:w-auto">{busy ? "Guardando…" : summary ? `Confirmar: ${summary}` : "Llegó todo"}</button>
      <Link href={`/admin/compras?vista=despachos#${d.shipmentId}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Vino algo dañado u otro producto</Link>
    </div>
  </section>;
}
