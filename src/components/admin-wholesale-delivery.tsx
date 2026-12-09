"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const TZ = "America/Argentina/Buenos_Aires";
/** «2026-12-08T15:30» en hora de Buenos Aires (UTC−3, sin horario de verano). */
const toLocalInput = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16);
const fromLocalInput = (value: string) => { const ms = Date.parse(`${value}:00-03:00`); return Number.isFinite(ms) ? ms : null; };
const show = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: TZ, dateStyle: "full", timeStyle: "short" }).format(ms);

/**
 * Casilla «Pedido entregado al cliente» del resumen del pedido mayorista. Independiente del pago: marcarla guarda la fecha y hora (se puede corregir) y
 * desmarcarla la borra. Cada cambio queda en el historial. Con el pago completo, el pedido pasa a «Finalizados».
 */
export function AdminWholesaleDelivery({ endpoint, deliveredAt, version, paid, editable }: {
  endpoint: string; deliveredAt: number | null; version: number; paid: boolean; editable: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(deliveredAt ? toLocalInput(deliveredAt) : "");

  async function save(body: { delivered: boolean; deliveredAt?: number }, okText: string) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "customer_delivery", version, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage({ error: true, text: data?.error?.message ?? "No se pudo guardar." }); return; }
      setMessage({ error: false, text: okText });
      setEditing(false);
      router.refresh();
    } catch {
      setMessage({ error: true, text: "Se cortó la conexión. Podés reintentar." });
    } finally {
      setBusy(false);
    }
  }

  const delivered = deliveredAt !== null;
  return <div className={`mt-4 rounded-xl border-2 p-3 ${delivered ? "border-emerald bg-emerald/10" : "border-ink/25 bg-paper-2"}`} data-testid="entrega-cliente">
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base font-bold">
      <input type="checkbox" className="size-6 accent-emerald" checked={delivered} disabled={busy || !editable} data-testid="casilla-entregado"
        onChange={(e) => {
          if (e.target.checked) void save({ delivered: true }, "Entrega registrada.");
          else if (window.confirm("¿Desmarcar la entrega? El pedido vuelve a «pendiente de entrega» y, si estaba finalizado, a Activos. Queda en el historial.")) void save({ delivered: false }, "Entrega desmarcada.");
        }} />
      Pedido entregado al cliente
    </label>
    {delivered ? <p className="mt-1 text-sm" data-testid="fecha-entrega">Entregado el <b>{show(deliveredAt)}</b>.{" "}
      {editable && !editing && <button type="button" className="font-semibold underline" onClick={() => { setDate(toLocalInput(deliveredAt)); setEditing(true); }}>Cambiar fecha</button>}
    </p> : <p className="mt-1 text-sm text-ink/75">Al marcarla se guarda la fecha y hora de ahora; después podés corregirla.</p>}
    {editing && <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      const ms = fromLocalInput(date);
      if (ms === null) { setMessage({ error: true, text: "Elegí una fecha y hora válidas." }); return; }
      void save({ delivered: true, deliveredAt: ms }, "Fecha de entrega corregida.");
    }}>
      <label className="grid gap-1 text-sm">Fecha y hora de entrega
        <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} required className="min-h-11 rounded-md border border-ink/40 bg-white px-3" />
      </label>
      <button disabled={busy} className="min-h-11 rounded-md bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50">Guardar fecha</button>
      <button type="button" onClick={() => setEditing(false)} className="min-h-11 px-2 text-sm underline">Cancelar</button>
    </form>}
    <p className="mt-2 text-xs text-ink/75">{delivered && paid ? "Pago completo y entregado: el pedido figura en Finalizados." : delivered ? "Entregado con saldo pendiente: sigue en Activos hasta completar el pago." : paid ? "Pagado por completo: falta la entrega para que pase a Finalizados." : "El pedido pasa a Finalizados con el pago completo y la entrega marcada."}</p>
    {message && <p role={message.error ? "alert" : "status"} className={`mt-1 text-sm font-semibold ${message.error ? "text-vermilion" : "text-emerald"}`}>{message.text}</p>}
  </div>;
}
