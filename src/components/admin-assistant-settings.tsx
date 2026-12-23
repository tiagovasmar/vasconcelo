"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AssistantSettings } from "@/features/asistente/servicio";
import { parseMoney } from "@/lib/money-input";
import { MoneyField } from "./money-field";

export function AdminAssistantSettings({ initial, ready }: { initial: AssistantSettings; ready: boolean }) {
  const [cap, setCap] = useState(initial.capUsdMinor === null ? "" : String(initial.capUsdMinor / 100).replace(".", ","));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  async function save(enabled: boolean) {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const response = await fetch("/api/admin/asistente", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, capUsdMinor: parseMoney(cap) }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage({ ok: false, text: data.error?.message ?? "No se pudo guardar." }); return; }
      setMessage({ ok: true, text: enabled === initial.enabled ? "Tope guardado." : enabled ? "Activado: ya se ve en la tienda." : "Apagado: ya no se ve en la tienda." });
      router.refresh();
    } catch { setMessage({ ok: false, text: "No se pudo guardar. Revisá la conexión." }); }
    finally { setBusy(false); }
  }
  return <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void save(initial.enabled); }}>
    <label className="grid gap-1 text-sm font-semibold">Tope de gasto por mes
      <MoneyField currency="USD"><input value={cap} onChange={(e) => setCap(e.target.value)} inputMode="decimal" required className="min-h-11 w-32 rounded-lg border border-ink/30 bg-white px-3" /></MoneyField></label>
    <button disabled={busy} className="min-h-11 rounded-lg border border-ink/30 bg-white px-4 text-sm font-semibold disabled:opacity-50">Guardar tope</button>
    <button type="button" disabled={busy || (!initial.enabled && (!ready || !cap.trim()))} onClick={() => void save(!initial.enabled)} className={`min-h-11 rounded-lg px-4 text-sm font-bold text-white disabled:opacity-50 ${initial.enabled ? "bg-vermilion" : "bg-emerald"}`}>{initial.enabled ? "Apagar" : "Activar en la tienda"}</button>
    {message && <p role="status" className={`w-full text-sm font-semibold ${message.ok ? "text-emerald" : "text-vermilion"}`}>{message.text}</p>}
  </form>;
}
