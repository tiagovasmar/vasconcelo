"use client";

import { freightCents, weightRate, type WeightRate } from "@/lib/miami-weight";
import { AdminForm } from "./admin-form";

/** Peso y tarifa del tramo Miami → Argentina, desde la tarjeta del envío a Miami. `units` > 0 = ya hay mercadería en Miami y se puede despachar. */
export function MiamiNextLeg({ id, units, saved }: { id: string; units: number; saved?: WeightRate & { rateText: string | null } }) {
  return <AdminForm key={units ? "despachar" : "anotar"} endpoint="/api/admin/envios" compact resetAfterSave={false} testId="miami-argentina" fixed={{ action: "miami_next", shipmentId: id, dispatch: units > 0 }}
    fields={[
      { name: "kg", label: "Peso (kg)", required: true, placeholder: "Ej. 2,5", defaultValue: saved ? String(saved.grams / 1000).replace(".", ",") : "" },
      { name: "price", label: "Precio por kg", currency: "USD", required: true, defaultValue: String((saved?.cents ?? 4000) / 100).replace(".", ",") },
      { name: "freightRateText", label: "Pesos por USD", currency: "ARS", placeholder: "Cotización de la tienda", defaultValue: saved?.rateText ?? "" },
    ]} preview={(v) => {
      const w = weightRate(String(v.kg).trim(), String(v.price).trim());
      return <p aria-live="polite" className="font-semibold text-emerald">{w ? `Total USD ${(freightCents(w) / 100).toFixed(2).replace(".", ",")}` : "Ingresá el peso y el precio por kilo."}</p>;
    }} submit={units ? `Despachar ${units} ${units === 1 ? "unidad" : "unidades"} a Argentina` : "Guardar para cuando llegue"} ok={units ? "Despacho a Argentina creado." : "Guardado. Lo usás cuando llegue a Miami."} />;
}
