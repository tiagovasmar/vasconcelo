"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const show = (cents: number) => String(cents / 100).replace(".", ",");
/** Tarifa por kilo con la que se estima el envío a Argentina de lo comprado en Samurai. No cambia lo ya pagado. */
export function KiloRateInput({ cents }: { cents: number }) {
  const router = useRouter();
  const [value, setValue] = useState(show(cents));
  const [state, setState] = useState<{ busy?: boolean; text?: string; bad?: boolean }>({});
  async function save() {
    if (state.busy) return;
    setState({ busy: true });
    try {
      const res = await fetch("/api/admin/costos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "kilo_rate", price: value }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) return setState({ bad: true, text: data?.error?.message ?? "No se pudo guardar." });
      setState({ text: "Guardado." });
      router.refresh();
    } catch { setState({ bad: true, text: "Se cortó la conexión. Probá de nuevo." }); }
  }
  return <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
    <label className="flex items-center gap-2 font-semibold">Pagás por kilo a Argentina: USD
      <input inputMode="decimal" value={value} onChange={(e) => { setValue(e.target.value); setState({}); }} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} className="min-h-11 w-20 rounded-md border border-ink/40 bg-white px-2 text-right text-base tabular-nums" /></label>
    <button type="button" onClick={() => void save()} disabled={state.busy || value.trim() === show(cents)} className="min-h-11 rounded-md border border-emerald px-3 font-semibold text-emerald disabled:opacity-40">Guardar</button>
    {state.text && <span role={state.bad ? "alert" : "status"} className={state.bad ? "text-vermilion" : "text-emerald"}>{state.text}</span>}
  </div>;
}
