"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const SOURCE = { contenido: "según su contenido", estimado: "estimado", tuyo: "cargado por vos" };

/** Tamaño de un producto (en cartas) para repartir el envío. Vacío = vuelve al valor calculado. */
export function ProductSizeInput({ productId, title, cards, source }: { productId: string; title: string; cards: number; source: keyof typeof SOURCE }) {
  const router = useRouter();
  const [value, setValue] = useState(String(cards));
  const [state, setState] = useState<{ busy?: boolean; text?: string; bad?: boolean }>({});
  async function save() {
    if (state.busy) return;
    const n = value.trim() ? Number(value) : null;
    if (n !== null && (!Number.isInteger(n) || n < 1)) return setState({ bad: true, text: "Escribí un número entero mayor que cero." });
    setState({ busy: true });
    try {
      const res = await fetch("/api/admin/costos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "product_size", productId, cards: n }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) return setState({ bad: true, text: data?.error?.message ?? "No se pudo guardar." });
      setState({ text: "Guardado." });
      router.refresh();
    } catch { setState({ bad: true, text: "Se cortó la conexión. Probá de nuevo." }); }
  }
  return <div className="flex flex-wrap items-center gap-2 text-sm">
    <span className="min-w-0 flex-1 basis-40">{title}<span className={`block text-xs ${source === "estimado" ? "font-semibold text-vermilion" : "text-ink/65"}`}>{SOURCE[source]}</span></span>
    <input aria-label={`Tamaño de ${title} en cartas`} inputMode="numeric" value={value} onChange={(e) => { setValue(e.target.value); setState({}); }} className="min-h-11 w-20 rounded-md border border-ink/40 bg-white px-2 text-right tabular-nums" />
    <button type="button" onClick={save} disabled={state.busy || value === String(cards)} className="min-h-11 rounded-md border border-emerald px-3 font-semibold text-emerald disabled:opacity-40">Guardar</button>
    {state.text && <span role={state.bad ? "alert" : "status"} className={`w-full text-xs ${state.bad ? "text-vermilion" : "text-emerald"}`}>{state.text}</span>}
  </div>;
}
