"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** «Contar compras desde»: guarda la fecha y recalcula la pantalla. */
export function AdminIncomingSince({ since }: { since: string }) {
  const router = useRouter();
  const [value, setValue] = useState(since);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/productos/en-camino", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ since: value }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error?.message);
      router.refresh();
    } catch (e) { setError((e instanceof Error && e.message) || "No se pudo guardar la fecha."); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="flex flex-wrap items-center gap-2 text-sm">
    <label htmlFor="en-camino-desde" className="font-semibold">Contar compras desde</label>
    <input id="en-camino-desde" type="date" required value={value} onChange={(e) => setValue(e.target.value)} className="min-h-11 rounded-lg border border-ink/30 bg-white px-3" />
    {value !== since && <button disabled={busy} className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Guardar"}</button>}
    {error && <p role="alert" className="w-full text-vermilion">{error}</p>}
  </form>;
}
