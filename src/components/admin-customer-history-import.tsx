"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = { id: string; name: string | null; phone: string | null };
type Result = { linked: number; skipped: number; errors: Array<{ id: string; message: string }> };
const eligible = (row: Row) => (row.name?.trim().length ?? 0) >= 2 && (row.phone?.replace(/\D/g, "").length ?? 0) >= 6;

export function AdminCustomerHistoryImport({ orders }: { orders: Row[] }) {
  const [selected, setSelected] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null); const [error, setError] = useState(""); const router = useRouter();
  const ids = selected.filter((id) => orders.some((o) => o.id === id && eligible(o)));
  return <section className="mt-5 rounded-xl border border-ink/15 bg-white p-4" data-testid="clientes-mayoristas-anteriores">
    <h2 className="font-semibold">Clientes de pedidos mayoristas anteriores</h2>
    <p className="mt-2 text-sm">Seleccioná los pedidos sin perfil. Los pedidos eliminados no se incluyen. Se usará el perfil del mismo teléfono o se creará uno, reuniendo pedidos, pagos y ventas vinculadas. No se cambia ningún importe.</p>
    {orders.length > 0 ? <>
      <p className="mt-2 text-xs text-ink/70">Hasta 50 pedidos por vez. Sin nombre o teléfono válido, abrí el pedido para elegir o completar su cliente. No se unen personas solo por su nombre.</p>
      <button type="button" disabled={busy} className="mt-2 min-h-11 text-sm underline" onClick={() => setSelected(orders.filter(eligible).slice(0, 50).map((o) => o.id))}>Seleccionar hasta 50 pedidos con datos completos</button>
      <ul className="mt-2 max-h-80 divide-y divide-ink/15 overflow-y-auto">{orders.map((row) => <li key={row.id} className="flex items-start gap-3 py-3 text-sm">
        <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" aria-label={`Incluir pedido ${row.id}`} disabled={busy || !eligible(row) || (!ids.includes(row.id) && ids.length >= 50)} checked={ids.includes(row.id)} onChange={(e) => setSelected((current) => e.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id))} />
        <div><b>{row.name || "Sin nombre"}</b><p>{row.phone || "Sin teléfono"}</p><Link href={`/admin/pedidos/${row.id}`} className="underline">{row.id} · Revisar cliente del pedido</Link>{!eligible(row) && <p className="text-xs text-ink/70">Requiere completar datos o seleccionar un perfil.</p>}</div>
      </li>)}</ul>
      <button type="button" disabled={busy || !ids.length} className="mt-3 min-h-11 rounded bg-ink px-4 font-semibold text-white disabled:opacity-50" onClick={async () => {
        if (busy) return; setBusy(true); setError(""); setResult(null);
        try {
          const response = await fetch("/api/admin/clientes/mayoristas-anteriores", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inquiryIds: ids }) });
          const data = await response.json();
          if (!response.ok) { setError(data.error?.message ?? "No se pudieron asociar los pedidos."); return; }
          setResult(data); setSelected(data.errors.map((e: { id: string }) => e.id)); router.refresh();
        } catch { setError("No se pudo confirmar la operación. Podés reintentar: los pedidos ya asociados no se duplican."); }
        finally { setBusy(false); }
      }}>{busy ? "Guardando perfiles…" : `Crear o asociar perfiles de ${ids.length} pedidos`}</button>
    </> : <p className="mt-2 text-sm">Todos los pedidos mayoristas tienen un perfil asociado.</p>}
    {result && <div role="status" className="mt-3 text-sm"><p>{result.linked} pedidos asociados. {result.skipped} ya tenían perfil.</p>{result.errors.map((e) => <p key={e.id} className="mt-1 text-vermilion">{e.id}: {e.message}</p>)}</div>}
    {error && <p role="alert" className="mt-3 text-sm text-vermilion">{error}</p>}
  </section>;
}
