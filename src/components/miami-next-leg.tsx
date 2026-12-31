"use client";

import { useState } from "react";
import { DEFAULT_USD_CENTS_PER_KG, freightCents, weightRate, type WeightRate } from "@/lib/miami-weight";
import { AdminForm } from "./admin-form";

export type WaitingItem = { itemId: number; title: string; quantity: number };

/**
 * Subdespacho Miami → Argentina, desde la tarjeta del envío a Miami. Con mercadería en Miami se eligen las unidades (vienen todas) y se crea el despacho;
 * lo que queda se puede mandar en otro. Antes de llegar, solo se anotan el peso y la tarifa.
 */
export function MiamiNextLeg({ id, waiting, saved, another = false }: { id: string; waiting: WaitingItem[]; saved?: WeightRate & { rateText: string | null }; another?: boolean }) {
  const [quantities, setQuantities] = useState<Record<number, string>>(() => Object.fromEntries(waiting.map((w) => [w.itemId, String(w.quantity)])));
  const arrived = waiting.length > 0;
  const total = waiting.reduce((n, w) => n + (Number(quantities[w.itemId]) || 0), 0);
  return <div className="space-y-3">
    {arrived && <fieldset className="max-w-xl divide-y divide-ink/10">
      <legend className="pb-1 font-semibold">Qué sale en este despacho</legend>
      {waiting.map((w) => <label key={w.itemId} className="flex items-center gap-3 py-1.5" data-testid="subdespacho-renglon">
        <span className="min-w-0 flex-1 leading-snug">{w.title}</span>
        <input inputMode="numeric" value={quantities[w.itemId] ?? ""} onChange={(e) => setQuantities((q) => ({ ...q, [w.itemId]: e.target.value.replace(/\D/g, "").slice(0, 6) }))}
          aria-label={`Unidades de ${w.title}`} className="min-h-11 w-16 rounded-md border border-ink/40 bg-white px-2 text-center text-base tabular-nums" />
        <span className="w-12 whitespace-nowrap text-xs text-ink/75">de {w.quantity}</span>
      </label>)}
    </fieldset>}
    <AdminForm key={arrived ? "despachar" : "anotar"} endpoint="/api/admin/envios" compact resetAfterSave={false} testId="miami-argentina"
      fixed={{ action: "miami_next", shipmentId: id, dispatch: arrived, ...(arrived ? { lines: waiting.map((w) => ({ itemId: w.itemId, quantity: Number(quantities[w.itemId]) || 0 })) } : {}) }}
      fields={[
        { name: "kg", label: "Peso (kg)", required: true, placeholder: "Ej. 2,5", defaultValue: saved && !another ? String(saved.grams / 1000).replace(".", ",") : "" },
        { name: "price", label: "Precio por kg", currency: "USD", required: true, defaultValue: String((saved?.cents ?? DEFAULT_USD_CENTS_PER_KG) / 100).replace(".", ",") },
        { name: "freightRateText", label: "Pesos por USD", currency: "ARS", placeholder: "Cotización de la tienda", defaultValue: saved?.rateText ?? "" },
      ]} preview={(v) => {
        const w = weightRate(String(v.kg).trim(), String(v.price).trim());
        return <p aria-live="polite" className="font-semibold text-emerald">{w ? `Total USD ${(freightCents(w) / 100).toFixed(2).replace(".", ",")}` : "Ingresá el peso y el precio por kilo."}</p>;
      }} submit={arrived ? `Crear despacho a Argentina con ${total} ${total === 1 ? "unidad" : "unidades"}` : "Guardar para cuando llegue"} ok={arrived ? "Despacho a Argentina creado." : "Guardado. Lo usás cuando llegue a Miami."} />
  </div>;
}
