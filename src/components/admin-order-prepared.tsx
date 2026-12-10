"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const show = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(ms);

/**
 * Casilla «Pedido preparado». Independiente del pago y de la entrega: un pedido puede estar preparado y sin pagar.
 * En la lista va debajo de la vista previa de productos (`compact`); en la ficha, en el resumen. Desmarcar pide confirmación.
 */
export function AdminOrderPrepared({ endpoint, preparedAt, editable, compact = false }: { endpoint: string; preparedAt: number | null; editable: boolean; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const prepared = optimistic ?? preparedAt !== null;

  async function save(next: boolean) {
    setBusy(true);
    setError("");
    setOptimistic(next);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "prepared", prepared: next }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setOptimistic(null); setError(data?.error?.message ?? "No se pudo guardar."); return; }
      router.refresh();
    } catch {
      setOptimistic(null);
      setError("Se cortó la conexión. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return <div data-testid="pedido-preparado" data-preparado={prepared ? "si" : "no"}
    className={compact ? `mt-2 inline-flex flex-col rounded-md border px-2 py-1 ${prepared ? "border-emerald bg-emerald/10" : "border-ink/20 bg-white"}`
      : `mt-3 rounded-xl border-2 p-3 ${prepared ? "border-emerald bg-emerald/10" : "border-ink/25 bg-paper-2"}`}>
    <label className={`flex cursor-pointer items-center gap-2 font-bold ${compact ? "min-h-9 text-xs" : "min-h-11 text-base"}`}>
      <input type="checkbox" className={`${compact ? "size-5" : "size-6"} accent-emerald`} checked={prepared} disabled={busy || !editable} data-testid="casilla-preparado"
        onChange={(e) => {
          if (e.target.checked) void save(true);
          else if (window.confirm("¿Quitar la marca «Pedido preparado»? Queda en el historial.")) void save(false);
        }} />
      Pedido preparado
    </label>
    {prepared && preparedAt !== null && optimistic === null && <span className={`${compact ? "text-[0.7rem]" : "text-sm"} text-ink/75`}>Desde el {show(preparedAt)}</span>}
    {!compact && <p className="mt-1 text-xs text-ink/75">No depende del pago: un pedido puede estar preparado y sin pagar. No avisa al cliente ni cambia la etapa.</p>}
    {error && <span role="alert" className="text-xs font-semibold text-vermilion">{error}</span>}
  </div>;
}
