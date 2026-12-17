"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Media = { id: number; role: string; unitIndex: number | null; source: string };
type Row = { id: number; title: string; quantity: number; media: Media[] };
const src = (id: number) => `/api/admin/compras/fotos/${id}`;

/** Fotos por renglón de la compra (privadas): recortes de la captura o fotos propias, y las capturas completas. Permite agregar o reemplazar la foto. */
export function PurchaseItemMedia({ rows }: { rows: Row[] }) {
  return <ul className="divide-y divide-ink/10" data-testid="fotos-renglones">
    {rows.map((r) => <ItemMediaRow key={r.id} row={r} />)}
  </ul>;
}

function ItemMediaRow({ row }: { row: Row }) {
  const router = useRouter();
  const [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photos = row.media.filter((m) => m.role === "producto");
  const captures = [...new Map(row.media.filter((m) => m.role === "captura").map((m) => [m.id, m])).values()];
  async function upload(file: File) {
    setBusy(true); setError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("itemId", String(row.id));
    if (unit) form.append("unitIndex", unit);
    try {
      const res = await fetch("/api/admin/compras/fotos/renglon", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data?.error?.message ?? "No se pudo guardar la foto.");
      else router.refresh();
    } catch { setError("No hay conexión. Volvé a intentar."); } finally { setBusy(false); }
  }
  return <li className="flex flex-wrap items-start gap-3 py-2">
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      {photos.length ? photos.map((m) => <a key={m.id} href={src(m.id)} target="_blank" rel="noreferrer" className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src(m.id)} alt={`${row.title}${m.unitIndex ? ` · ejemplar ${m.unitIndex}` : ""}`} className="size-14 rounded border border-ink/20 object-cover" loading="lazy" />
        {m.unitIndex && <span className="absolute bottom-0 right-0 rounded-tl bg-ink/80 px-1 text-[.6rem] font-bold text-paper">#{m.unitIndex}</span>}
      </a>) : <span className="grid size-14 place-items-center rounded bg-paper-2 text-[.65rem] text-ink/50">Sin foto</span>}
      <div className="min-w-0 text-sm">
        <p className="break-words font-semibold">{row.title}</p>
        <p className="text-xs text-ink/70">{row.quantity} u.{photos.some((m) => m.source === "foto_propia") ? " · foto propia" : photos.length ? " · foto del proveedor (referencia)" : ""}
          {captures.map((c, k) => <a key={c.id} href={src(c.id)} target="_blank" rel="noreferrer" className="ml-2 underline">Captura {k + 1}</a>)}</p>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {row.quantity > 1 && row.quantity <= 50 && <label className="flex items-center gap-1">Para
        <select value={unit} onChange={(e) => setUnit(e.target.value)} className="min-h-10 rounded border border-ink/30 bg-white px-1">
          <option value="">todo el renglón</option>
          {Array.from({ length: row.quantity }, (_, k) => <option key={k} value={k + 1}>ejemplar {k + 1}</option>)}
        </select></label>}
      <label className={`inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-ink/40 bg-white px-3 font-semibold ${busy ? "opacity-50" : ""}`}>
        {busy ? "Subiendo…" : photos.length ? "Reemplazar foto" : "Agregar foto"}
        <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
      </label>
    </div>
    {error && <p role="alert" className="w-full text-sm font-semibold text-vermilion">{error}</p>}
  </li>;
}
