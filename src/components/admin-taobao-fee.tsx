"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Porcentaje predeterminado de la comisión de Taobao (se propone en cada compra en RMB; en cada compra se puede cambiar o desactivar). */
export function AdminTaobaoFee({ bps, custom, updatedBy }: { bps: number; custom: boolean; updatedBy: string | null }) {
  const router = useRouter();
  const [value, setValue] = useState(String(bps / 100).replace(".", ","));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!/^\d{1,2}(?:[.,]\d{1,2})?$/.test(v)) { setMsg({ ok: false, text: "Escribí un porcentaje entre 0 y 20, con hasta dos decimales." }); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/admin/compras/fotos/ajustes", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bps: Math.round(Number(v.replace(",", ".")) * 100) }) });
      const data = await res.json().catch(() => ({}));
      setMsg(res.ok ? { ok: true, text: "Guardado. Se usa en las próximas compras." } : { ok: false, text: data?.error?.message ?? "No se pudo guardar." });
      if (res.ok) router.refresh();
    } catch { setMsg({ ok: false, text: "No hay conexión." }); } finally { setBusy(false); }
  }
  return <form onSubmit={save} className="space-y-2 rounded-xl border border-ink/20 bg-white p-4" data-testid="ajuste-comision-taobao">
    <h2 className="text-lg font-semibold">Comisión de Taobao</h2>
    <p className="text-sm text-ink/75">Porcentaje que se propone en cada compra de Taobao o Tmall en yuanes. Se calcula sobre la mercadería neta y en cada compra se puede cambiar, desactivar o reemplazar por el total real pagado en USD.{custom && updatedBy ? ` Último cambio: ${updatedBy}.` : " Valor predeterminado."}</p>
    <div className="flex flex-wrap items-end gap-2">
      <label className="text-sm font-semibold">Porcentaje (%)<input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="mt-1 block min-h-11 w-28 rounded-md border border-ink/40 px-3" /></label>
      <button disabled={busy} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Guardar"}</button>
    </div>
    {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm font-semibold ${msg.ok ? "text-emerald" : "text-vermilion"}`}>{msg.text}</p>}
  </form>;
}
