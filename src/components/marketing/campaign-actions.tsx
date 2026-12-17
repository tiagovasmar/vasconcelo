"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Duplicar / archivar / restaurar una campaña guardada. */
export function CampaignActions({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (action: "duplicar" | "archivar" | "restaurar") => {
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/admin/marketing/campanas/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo completar.");
      if (action === "duplicar") router.push(`/admin/marketing/historias?campana=${data.campaign.id}`);
      else router.refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const cls = "inline-flex min-h-10 items-center rounded-lg border border-ink/25 bg-white px-3 text-sm font-semibold hover:border-emerald disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => act("duplicar")} disabled={busy} className={cls}>Duplicar</button>
      <button type="button" onClick={() => act(archived ? "restaurar" : "archivar")} disabled={busy} className={cls}>{archived ? "Restaurar" : "Archivar"}</button>
      {error && <p role="alert" className="w-full text-sm text-vermilion">{error}</p>}
    </div>
  );
}
