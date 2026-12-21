"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Preview = {
  cycleId: string; card: string; startsOn: string; endsOn: string; files: number; charges: number; proposals: number; matches: number;
  keptExpenses: Array<{ id: string; description: string; amountMinor: number }>; removedExpenses: Array<{ id: string; description: string; amountMinor: number }>; blocked: string | null;
};
const ENDPOINT = "/api/admin/contabilidad/tarjetas";
const d = (s: string) => s.split("-").reverse().join("/");
const pesos = (m: number) => `$ ${(m / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

/** «Eliminar ciclo»: primero muestra qué se borra y qué queda en Contabilidad, y recién después pide confirmar. */
export function CardCycleDelete({ cycleId, label, afterDelete = "refresh", compact }: { cycleId: string; label: string; afterDelete?: "refresh" | "list"; compact?: boolean }) {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<"" | "preview" | "delete">("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function post(body: Record<string, unknown>) {
    const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cycleId, ...body }) });
    const data = await res.json().catch(() => null);
    return { res, data };
  }
  async function open() {
    if (busy) return;
    setBusy("preview"); setMsg(null);
    try {
      const { res, data } = await post({ action: "delete_cycle_preview" });
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? `No se pudo revisar el ciclo (HTTP ${res.status}).` }); return; }
      setPreview(data);
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá." }); } finally { setBusy(""); }
  }
  async function remove() {
    if (busy || !preview || preview.blocked) return;
    setBusy("delete"); setMsg(null);
    try {
      const { res, data } = await post({ action: "delete_cycle" });
      if (!res.ok) { setMsg({ ok: false, text: data?.error?.message ?? `No se pudo eliminar el ciclo (HTTP ${res.status}).` }); return; }
      setPreview(null);
      setMsg({ ok: true, text: data.alreadyDeleted ? "Ese ciclo ya estaba eliminado." : `Ciclo eliminado.${data.keptExpenses ? ` ${n(data.keptExpenses, "gasto quedó", "gastos quedaron")} en Contabilidad.` : ""}${data.storageErrors ? ` ${n(data.storageErrors, "archivo no se pudo", "archivos no se pudieron")} borrar del almacén privado (quedan ocultos).` : ""}` });
      if (afterDelete === "list") router.push("/admin/contabilidad/tarjetas"); else router.refresh();
    } catch { setMsg({ ok: false, text: "Se cortó la conexión. Reintentá: si ya se había eliminado, no pasa nada." }); } finally { setBusy(""); }
  }

  const nothing = preview && !preview.files && !preview.charges && !preview.proposals;
  return <div className={compact ? "" : "mt-2"} data-testid={`eliminar-ciclo-${cycleId}`}>
    {!preview && <button type="button" onClick={open} disabled={!!busy} className="min-h-10 rounded-lg border border-vermilion/60 px-3 text-sm font-semibold text-vermilion hover:bg-vermilion/5 disabled:opacity-50" aria-label={`Eliminar el ${label}`}>
      {busy === "preview" ? "Revisando…" : "Eliminar ciclo"}
    </button>}
    {preview && <div role="dialog" aria-label={`Eliminar el ${label}`} className="mt-2 max-w-xl rounded-lg border-2 border-vermilion bg-white p-3 text-left text-sm shadow-sm">
      <p className="font-semibold">¿Eliminar el ciclo {d(preview.startsOn)} al {d(preview.endsOn)} de {preview.card}?</p>
      {nothing ? <p className="mt-1">El ciclo está vacío: no tiene archivos ni filas.</p> : <>
        <p className="mt-1">Se borran del ciclo, sin forma de recuperarlos:</p>
        <ul className="mt-1 list-disc pl-5">
          {preview.files > 0 && <li>{n(preview.files, "archivo (captura o PDF)", "archivos (capturas o PDF)")}, también del almacén privado</li>}
          {preview.charges > 0 && <li>{n(preview.charges, "fila de la tarjeta", "filas de la tarjeta")}{preview.matches ? ` y sus ${n(preview.matches, "vínculo", "vínculos")} con gastos` : ""}</li>}
          {preview.proposals > 0 && <li>{n(preview.proposals, "propuesta leída con IA", "propuestas leídas con IA")}</li>}
          {preview.removedExpenses.length > 0 && <li>{n(preview.removedExpenses.length, "gasto que ya habías quitado del balance", "gastos que ya habías quitado del balance")} ({preview.removedExpenses.map((e) => `${e.description} ${pesos(e.amountMinor)}`).join(", ")}): el balance no cambia</li>}
        </ul>
      </>}
      {preview.keptExpenses.length > 0 && <p className="mt-2 rounded bg-gold/20 p-2"><b>Quedan en Contabilidad</b> (no se borran ni se anulan): {preview.keptExpenses.map((e) => `${e.description} ${pesos(e.amountMinor)}`).join(", ")}. Si también querés sacarlos del balance, primero usá «Quitar» en la comparación del ciclo.</p>}
      <p className="mt-2 text-xs text-ink/70">La tarjeta y los demás ciclos no se tocan.</p>
      {preview.blocked && <p className="mt-2 font-semibold text-vermilion" role="alert">{preview.blocked}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={remove} disabled={!!busy || !!preview.blocked} className="min-h-10 rounded-lg bg-vermilion px-4 font-semibold text-white disabled:opacity-50">{busy === "delete" ? "Eliminando…" : "Sí, eliminar ciclo"}</button>
        <button type="button" onClick={() => setPreview(null)} disabled={busy === "delete"} className="min-h-10 rounded-lg border border-ink/30 px-4 font-semibold">Cancelar</button>
      </div>
    </div>}
    {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-1 text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
  </div>;
}
