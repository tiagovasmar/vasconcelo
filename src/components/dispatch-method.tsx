"use client";

import { useState, type ReactNode } from "react";
import { DEFAULT_USD_CENTS_PER_KG, weightRate, freightCents, type WeightRate } from "@/lib/miami-weight";
import { AdminForm } from "./admin-form";

export function DispatchMethod({ id, weight, rate, children }: { id: string; weight?: WeightRate; rate: number | null; children: ReactNode }) {
  const [kg, setKg] = useState(!!weight);
  return <div className="space-y-3">
    <label className="block text-sm font-semibold">Método de envío
      <select className="mt-1 block min-h-11 w-full rounded border border-ink/40 bg-white px-2" value={kg ? "kg" : "normal"} onChange={(e) => setKg(e.target.value === "kg")}>
        <option value="normal">Envío con costos separados</option>
        <option value="kg">Miami → Argentina · por kilo, todo incluido</option>
      </select>
    </label>
    {kg ? <>
      <p className="text-sm">Sin guía ni aduana adicional. El total reemplaza el flete anterior y se reparte según el tamaño de cada producto. Cuando salga, tocá «Registrar salida a Argentina».</p>
      <AdminForm endpoint="/api/admin/envios" compact resetAfterSave={false} fixed={{ action: "costs", shipmentId: id, method: "miami_kg" }}
        fields={[
          { name: "kg", label: "Peso facturado (kg)", required: true, placeholder: "Ej. 2,5", defaultValue: weight ? String(weight.grams / 1000) : "" },
          { name: "price", label: "USD por kg", currency: "USD", required: true, defaultValue: String((weight?.cents ?? DEFAULT_USD_CENTS_PER_KG) / 100) },
          { name: "freightRateText", label: "Pesos por USD", currency: "ARS", placeholder: "Cotización de la tienda", defaultValue: rate ? String(rate / 10000).replace(".", ",") : "" },
        ]} preview={(v) => {
          const w = weightRate(String(v.kg).trim(), String(v.price).trim());
          return <p aria-live="polite" className="font-semibold text-emerald">{w ? "Total USD " + (freightCents(w) / 100).toFixed(2).replace(".", ",") : "Ingresá el peso y la tarifa."}</p>;
        }} submit="Guardar envío por kilo" ok="Envío por kilo guardado." />
    </> : children}
  </div>;
}
