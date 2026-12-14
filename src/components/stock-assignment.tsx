"use client";

import { AdminButton } from "./admin-form";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { stockAssignmentView } from "@/features/importaciones/dispatch-lines";

type Row = Awaited<ReturnType<typeof stockAssignmentView>>[number] & { title: string };

export function StockAssignment({ purchaseId, rows }: { purchaseId: string; rows: Row[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState(() => rows.map((r) => String(r.stock)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const busy = saving || pending;
  const qty = values.map((v) => /^[0-9]+$/.test(v) ? Number(v) : NaN);
  const valid = rows.every((r, i) => qty[i] >= r.min && qty[i] <= r.max);
  const total = qty.reduce((a, b) => a + b, 0);
  const max = rows.reduce((n, r) => n + r.max, 0);
  const lines = rows.flatMap((r, i) => qty[i] === r.stock ? [] : [{
    itemId: r.itemId, productId: r.productId, expected: r.stock, expectedMax: r.max, stock: qty[i],
  }]);
  async function save() {
    if (!valid || busy || !lines.length) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/admin/compras", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "own_stock", purchaseId, lines }) });
      if (!response.ok) {
        const result = await response.json();
        setError(result.error?.message ?? "No se pudo guardar.");
        return;
      }
      startTransition(() => router.refresh());
    } catch { setError("No se pudo confirmar el cambio. Revisá la conexión y volvé a intentar."); }
    finally { setSaving(false); }
  }
  return <section id="stock-propio" className="scroll-mt-24 rounded-xl border border-ink/20 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">Stock propio</h2>
      <b className="rounded-md bg-emerald/10 px-3 py-1 text-sm text-emerald" aria-live="polite">{valid ? `${total} u. para la tienda · ${max-total} sin asignar` : "Revisá las cantidades"}</b>
    </div>
    <p className="mt-1 text-sm text-ink/75">Al guardar, las unidades asignadas aparecen en Próximamente. Pasan a stock disponible cuando las recibís.</p>
    {!rows.length ? <p className="mt-3 text-sm">Esta compra solo contiene artículos internos.</p> : <>
      <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold underline">
        <button type="button" className="min-h-10 disabled:opacity-50" disabled={busy || total === max && valid} onClick={() => setValues(rows.map((r) => String(r.max)))}>Asignar todo lo libre</button>
        <button type="button" disabled={busy || !lines.length} className="min-h-10 disabled:opacity-50" onClick={() => {setValues(rows.map((r) => String(r.stock))); setError("");}}>Deshacer cambios</button>
      </div>
      <ul className="max-h-80 divide-y divide-ink/10 overflow-y-auto pr-2">
        {rows.map((r, i) => <li key={r.itemId} className="flex items-center justify-between gap-3 py-2 text-sm">
          <div className="min-w-0 break-words"><b>{r.title}</b>
            <div className="text-xs text-ink/75">{r.purchased} compradas · {r.stock} propias{r.other > 0 && ` · ${r.other} con otro destino`}{r.suggested > 0 && ` · ${r.suggested} previstas para pedidos`}{r.min > 0 && ` · ${r.min} propias ya comprometidas`}</div>
            {r.privateRows.map((a) => <div key={a.id} className="mt-2 text-xs">
              <p className="mb-1">{a.quantity} u. privadas, fuera de Próximamente</p>
              <AdminButton endpoint="/api/admin/compras" body={{ action: "publication", allocationId: a.id, visibility: "proximamente" }} label={`Mostrar ${a.quantity} en Próximamente`} />
            </div>)}
          </div>
          <label className="shrink-0 text-xs">Para stock
            <input className="my-2 block min-h-10 w-24 rounded-md border border-ink/40 px-2 text-base disabled:bg-paper" type="number" inputMode="numeric" min={r.min} max={r.max} value={values[i]}
              aria-label={`Stock propio de ${r.title}`} disabled={busy || r.min === r.max} onChange={(e) => setValues(values.map((v, k) => k === i ? e.target.value : v))} />
            <span className="text-ink/70">{r.min} a {r.max} u.</span>
          </label>
        </li>)}
      </ul>
      {error && <p role="alert" className="my-2 text-sm text-vermilion">{error}</p>}
      <button type="button" disabled={busy || !valid || !lines.length} onClick={save} className="mt-3 min-h-11 w-full rounded-lg bg-emerald px-4 font-semibold text-white disabled:bg-paper disabled:text-ink/70 sm:w-auto">{busy ? "Guardando…" : lines.length ? "Guardar asignación" : "Sin cambios pendientes"}</button>
    </>}
  </section>;
}
