"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MetaConfig } from "@/features/meta/model";

export function AdminMetaSettings({ initial, version, capiReady }: { initial: MetaConfig; version: number; capiReady: boolean }) {
  const [config, setConfig] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  async function submit(action: "save" | "flush") {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/admin/meta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, config, expectedVersion: version }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setMessage(data.error?.message ?? "No se pudo guardar."); return; }
      setMessage(action === "save" ? "Configuración guardada. Abrí o recargá la tienda para probarla." : `Se enviaron ${data.sent ?? 0} conversiones. Revisá el historial y el Administrador de eventos.`);
      router.refresh();
    } catch { setMessage("No se pudo confirmar la operación. Revisá la conexión y reintentá."); }
    finally { setBusy(false); }
  }
  return <>
    <form className="mt-5 grid max-w-xl gap-4 rounded-xl border border-ink/20 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void submit("save"); }}>
      <label className="grid gap-1 text-sm font-semibold">ID del píxel o conjunto de datos de Meta
        <input value={config.pixelId} onChange={(e) => setConfig({ ...config, pixelId: e.target.value })} inputMode="numeric" pattern="[0-9]{5,25}" maxLength={25} placeholder="Pegá el ID numérico cuando lo tengas" className="min-h-11 rounded border border-ink/40 px-3" />
      </label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={config.enabled} onChange={(e) => setConfig({ ...config, enabled: e.target.checked })} className="mt-1 h-5 w-5" />Activar medición de Meta Ads</label>
      <p className="text-sm text-ink/75">Sin ID o con esta opción desactivada no se carga el píxel. Una vez activo, el visitante elige si acepta cookies de publicidad. El panel del dueño y las páginas privadas quedan excluidos.</p>
      <button disabled={busy} className="min-h-11 rounded bg-emerald px-4 font-semibold text-white disabled:opacity-50">{busy ? "Guardando…" : "Guardar configuración"}</button>
    </form>
    <section className="mt-5 rounded-xl border border-ink/20 bg-white p-4">
      <h2 className="font-semibold">Compras confirmadas · API de conversiones</h2>
      <p className="mt-2 text-sm">{capiReady ? "El servidor tiene un token configurado. Los eventos se registran automáticamente al confirmar el pago completo o una venta vinculada a una consulta de la web." : "Pendiente de conectar el token de Meta en el servidor. El píxel del navegador funciona con el ID; para informar ventas confirmadas después por WhatsApp también necesitás este token."}</p>
      <p className="mt-2 text-sm text-ink/75">Una seña, una reserva o un carrito armado no se cuentan como compra. Cada pedido tiene un identificador único para evitar duplicados. Las ventas ajenas a una consulta atribuida no se inventan como conversiones.</p>
      <button type="button" disabled={busy || !capiReady} onClick={() => void submit("flush")} className="mt-3 min-h-11 rounded border border-ink/30 px-4 text-sm font-semibold disabled:opacity-50">Reintentar conversiones pendientes</button>
    </section>
    <div className="mt-4 flex flex-wrap gap-3"><Link href="/" target="_blank" className="min-h-11 py-3 font-semibold underline">Abrir tienda para probar ↗</Link><a href="https://business.facebook.com/events_manager2/" target="_blank" rel="noopener noreferrer" className="min-h-11 py-3 font-semibold underline">Abrir Administrador de eventos ↗</a></div>
    {message && <p role="status" className="mt-3 rounded bg-emerald/10 p-3 text-sm">{message}</p>}
  </>;
}
