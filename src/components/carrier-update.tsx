"use client";

import { useEffect, useState } from "react";

type Update = { label?: string; eta?: string; unavailable?: string };
const pending = new Map<string, Promise<Update>>();

function lookup(id: string, key: string) {
  const existing = pending.get(key);
  if (existing) return existing;
  const request = fetch("/api/admin/envios", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "carrier_status", shipmentId: id }) })
    .then((r) => r.ok ? r.json() : { unavailable: "error" }).catch(() => ({ unavailable: "error" }))
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function CarrierUpdate({ id, guide, fallback, enabled, verbose = false }: {
  id: string; guide: string; fallback: string; enabled: boolean; verbose?: boolean;
}) {
  const [result, setResult] = useState<Update>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      const data = await lookup(id, id + guide);
      if (active) setResult(data);
    };
    void refresh();
    const timer = setInterval(refresh, 30 * 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [id, guide, enabled]);
  const error = !enabled || result?.unavailable === "disabled" ? "Consulta automática sin configurar" :
    result?.unavailable === "unsupported" ? "Consulta manual para esta guía" : result?.unavailable ? "No se pudo consultar la guía" : "";
  return <span className="block text-xs">
    {result?.label && result.label !== "Sin novedades" ? <b>{result.label}</b> : fallback}
    {result?.eta && <strong className="block text-emerald">Llegada estimada · {result.eta.split("-").reverse().join("/")}</strong>}
    {error && (verbose || enabled) && <span className="block font-normal text-ink/65">{error}</span>}
  </span>;
}
