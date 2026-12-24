"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

async function put(body: unknown) {
  const res = await fetch("/api/admin/productos/en-camino", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message);
}
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

/** Saca o vuelve a contar una compra. `busy` dura hasta que la pantalla ya muestra los totales nuevos. */
function useCounted() {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState("");
  async function change(purchaseId: string, counted: boolean) {
    setSending(true); setError("");
    try { await put({ purchaseId, counted }); refresh(() => router.refresh()); }
    catch (e) { setError(message(e, "No se pudo guardar.")); }
    finally { setSending(false); }
  }
  return { change, busy: sending || refreshing, error };
}

/** Lista con tildes: tildada = suma como stock en camino. */
export function AdminIncomingPurchases({ purchases }: { purchases: { id: string; title: string; day: string; units: number; status: string }[] }) {
  const { change, busy, error } = useCounted();
  return <div className="pb-2">
    <p className="text-xs text-ink/70">Destildá la que no quieras contar. La compra no se borra y la podés volver a tildar.</p>
    <ul className="mt-1 grid gap-x-4 sm:grid-cols-2" aria-busy={busy}>{purchases.map((p) => <li key={p.id}>
      <label className={`flex min-h-11 cursor-pointer items-center gap-2 lg:min-h-9 ${p.status === "quitada" ? "text-ink/60" : ""}`}>
        <input type="checkbox" checked={p.status === "cuenta"} disabled={busy} onChange={(e) => void change(p.id, e.target.checked)} className="size-5 shrink-0 accent-emerald" />
        <span className="min-w-0 [overflow-wrap:anywhere]"><b className={p.status === "quitada" ? "line-through" : ""}>{p.title}</b> · {p.day.split("-").reverse().join("/")} · {p.units} u.</span>
      </label>
    </li>)}</ul>
    {error && <p role="alert" className="text-vermilion">{error}</p>}
  </div>;
}

/** «Quitar» al lado de cada compra, dentro del producto. */
export function AdminIncomingRemove({ purchaseId, title }: { purchaseId: string; title: string }) {
  const { change, busy, error } = useCounted();
  return <>
    <button type="button" disabled={busy} onClick={() => void change(purchaseId, false)} aria-label={`Quitar toda la compra ${title} del stock en camino`} className="ml-1 min-h-8 rounded-md border border-ink/30 bg-white px-2 font-semibold hover:border-vermilion hover:text-vermilion disabled:opacity-50">{busy ? "Quitando…" : "Quitar compra"}</button>
    {error && <span role="alert" className="ml-1 text-vermilion">{error}</span>}
  </>;
}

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
      await put({ since: value });
      router.refresh();
    } catch (e) { setError(message(e, "No se pudo guardar la fecha.")); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="flex flex-wrap items-center gap-2 text-sm">
    <label htmlFor="en-camino-desde" className="font-semibold">Contar compras desde</label>
    <input id="en-camino-desde" type="date" required value={value} onChange={(e) => setValue(e.target.value)} className="min-h-11 rounded-lg border border-ink/30 bg-white px-3" />
    {value !== since && <button disabled={busy} className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-paper disabled:opacity-50">{busy ? "Guardando…" : "Guardar"}</button>}
    {error && <p role="alert" className="w-full text-vermilion">{error}</p>}
  </form>;
}
