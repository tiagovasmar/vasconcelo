"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { newKey } from "./admin-form";

type Order = { id: string; name: string | null; quantity: number };

export function WholesaleDispatchForm({ orders }: { orders: Order[] }) {
  const router = useRouter();
  const key = useRef(newKey());
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const matching = orders.filter((order) =>
    selected.includes(order.id) || `${order.name ?? ""} ${order.id}`.toLowerCase().includes(search.trim().toLowerCase()));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || selected.length < 2) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    saving.current = true;
    setBusy(true);
    setError("");
    setCreated("");
    try {
      const response = await fetch("/api/admin/envios", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "wholesale_dispatch", orderIds: selected, idempotencyKey: key.current,
          label: data.get("label"), carrier: data.get("carrier"), trackingNumber: data.get("trackingNumber"),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error?.message ?? "No se pudo crear el despacho.");
        return;
      }
      form.reset();
      setSelected([]);
      setCreated(result.id);
      key.current = newKey();
      router.refresh();
    } catch {
      setError("Se cortó la conexión. Podés reintentar con la misma selección.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const input = "block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3";
  return <section id="despacho-mayorista" className="mt-6 scroll-mt-4 rounded-xl border border-ink/15 bg-white p-4 sm:p-5">
    <h2 className="font-semibold">Agrupar pedidos mayoristas en un despacho</h2>
    <p className="mt-1 text-sm text-ink/75">Elegí dos o más pedidos que viajan juntos. Se incluyen sus unidades pendientes de despachar.</p>
    {orders.length < 2 ? <p className="mt-3 text-sm">Los pedidos aparecen acá cuando figuran comprados al proveedor y tienen unidades pendientes de enviar.</p>
      : <form onSubmit={submit} className="mt-3">
        <fieldset disabled={busy} className="space-y-3">
          <legend className="sr-only">Datos y pedidos del despacho</legend>
          <label className="block text-sm font-semibold">Nombre del despacho
            <input className={input} name="label" minLength={2} maxLength={80} required />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">Transportista (opcional)<input className={input} name="carrier" maxLength={80} /></label>
            <label className="block text-sm">Número de seguimiento (opcional)<input className={input} name="trackingNumber" maxLength={100} /></label>
          </div>
          <label className="block text-sm">Buscar por cliente o referencia
            <input className={input} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <div className="max-h-56 divide-y divide-ink/10 overflow-y-auto">
            {matching.map((order) => <label key={order.id} className="flex min-h-11 items-center gap-3 py-2 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={selected.includes(order.id)} disabled={selected.length === 50 && !selected.includes(order.id)} onChange={(event) =>
                setSelected(event.target.checked ? [...selected, order.id] : selected.filter((id) => id !== order.id))} />
              <span><b>{order.name ?? "Sin nombre"}</b> · {order.id} · {order.quantity} u.</span>
            </label>)}
            {matching.length === 0 && <p className="py-2 text-sm">No encontramos pedidos con esa búsqueda.</p>}
          </div>
          <button type="submit" disabled={selected.length < 2} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper disabled:opacity-50">
            {busy ? "Guardando…" : `Crear despacho (${selected.length})`}
          </button>
        </fieldset>
      </form>}
    {error && <p className="mt-2 text-sm text-vermilion" role="alert">{error}</p>}
    {created && <p className="mt-2 text-sm" role="status">Despacho guardado. <Link href={`#${created}`} className="font-semibold underline">Abrir para cargar envío y aduana</Link></p>}
  </section>;
}
