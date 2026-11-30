"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminCustomerPicker, type CustomerSelection } from "./admin-customer-picker";
import { newKey } from "./admin-form";

export function AdminCustomerEditor({ initial = {}, endpoint = "/api/admin/clientes", order = false, profile }: { initial?: CustomerSelection; endpoint?: string; order?: boolean; profile?: { id: string; version: number } }) {
  const [value, setValue] = useState(initial); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const router = useRouter();
  const operation = useRef({ signature: "", key: newKey() });
  return <form className="mt-4" onSubmit={async (e) => { e.preventDefault(); if (busy) return; setBusy(true); setError(""); try {
    const signature = JSON.stringify(value); if (operation.current.signature !== signature) operation.current = { signature, key: newKey() };
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...value, ...(profile ? { customerId: profile.id, expectedVersion: profile.version } : {}), idempotencyKey: operation.current.key, ...(order ? { action: "customer" } : {}) }) });
    const result = await response.json(); if (!response.ok) { setError(result.error?.message ?? "No se pudo guardar."); return; }
    if (!order && !profile) router.push(`/admin/clientes/${result.id}`); else router.refresh();
  } catch { setError("No se pudo confirmar el guardado. Reintentá."); } finally { setBusy(false); } }}>
    <fieldset disabled={busy}><AdminCustomerPicker value={value} onChange={setValue} allowSearch={!profile} preferNew={!order} /><button className="mt-3 min-h-11 rounded bg-ink px-4 font-semibold text-white">{busy ? "Guardando…" : order ? "Asociar cliente al pedido" : "Guardar perfil"}</button></fieldset>
    {error && <p role="alert" className="mt-2 text-sm text-vermilion">{error}</p>}
  </form>;
}
