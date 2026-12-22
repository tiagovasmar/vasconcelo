"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RemoveWebInquiry({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (!window.confirm(`¿Eliminar la consulta ${id} de esta lista? Quedará en Consultas como «No concretada». Podés recuperarla desde ahí. El seguimiento y el stock se conservan.`)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/consultas/" + encodeURIComponent(id), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_status", status: "no_concretada", reason: "Quitada de Todas las ventas" }),
      });
      if (response.ok) { router.refresh(); return; }
      const data = await response.json();
      setError(data.error?.message ?? "Actualizá la lista y volvé a intentar.");
    } catch { setError("Revisá tu conexión y volvé a intentar."); }
    finally { setBusy(false); }
  }
  return <><button type="button" disabled={busy} className="min-h-10 px-2 font-semibold text-vermilion underline" onClick={remove}>{busy ? "Quitando…" : "Eliminar"}</button>
    {error && <p role="alert" className="text-vermilion">{error}</p>}</>;
}
