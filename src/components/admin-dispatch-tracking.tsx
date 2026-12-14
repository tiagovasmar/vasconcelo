import { CarrierUpdate } from "./carrier-update";
import type { WeightRate } from "@/lib/miami-weight";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { trackingUrl } from "@/lib/tracking-url";

const endpoint = "/api/admin/envios";

export function DispatchTracking({ shipment: s, hidden, weight }: {
  weight?: WeightRate;
  shipment: { id: string; carrier: string | null; trackingNumber: string | null; internalNote: string | null; leg: string; status: string };
  hidden?: boolean;
}) {
  const url = trackingUrl(s.carrier, s.trackingNumber);
  return <div className="mt-3 flex flex-wrap items-start gap-2">
    {weight ? <p className="flex-1 rounded-lg bg-emerald/5 p-3 text-sm font-semibold">Miami → Argentina · {weight.grams / 1000} kg × USD {weight.cents / 100} · Todo incluido, sin guía</p> :
    <details className="min-w-0 flex-[1_1_17rem] rounded-lg bg-emerald/5 px-3 text-sm">
      <summary className="cursor-pointer break-words py-3 font-semibold text-emerald">
        {s.trackingNumber ? <>Seguimiento · {s.carrier} <span className="break-all">{s.trackingNumber}</span> · Editar</> : "Cargar seguimiento del despacho"}
        {s.trackingNumber && s.status !== "recibido_argentina" && !(s.leg === "miami" && s.status === "recibido_origen") &&
          <CarrierUpdate key={s.carrier + s.trackingNumber} id={s.id} guide={s.trackingNumber} fallback="" verbose enabled={!!process.env.SHIPPO_API_TOKEN && process.env.SHIPPO_TRACKING_ENABLED === "true"} />}
      </summary>
      <div className="pb-3">
        <p className="mb-2 text-xs">Se actualiza en los pedidos vinculados. Solo lo ve el equipo de la tienda. Sin conexión automática, registrá la salida manualmente.
          {url && <a href={url} target="_blank" rel="noopener noreferrer" className="ml-2 font-semibold underline">Seguir envío ↗</a>}
        </p>
        <AdminForm endpoint={endpoint} fixed={{ action: "metadata", shipmentId: s.id }} compact resetAfterSave={false} idempotent={false} fields={[
          { name: "carrier", suggestions: ["FedEx", "DHL Express", "UPS", "USPS", "Japan Post EMS"], label: s.leg === "miami" ? "Transportista o casilla en Miami" : "Transportista", defaultValue: s.carrier ?? "", maxLength: 80 },
          { name: "trackingNumber", label: "Número de seguimiento", defaultValue: s.trackingNumber ?? "", maxLength: 100 },
          { name: "internalNote", label: "Nota interna", type: "textarea", defaultValue: s.internalNote ?? "", maxLength: 500 },
        ]} submit="Guardar seguimiento" ok="Seguimiento actualizado en los pedidos vinculados." />
      </div>
    </details>}
    {hidden !== undefined && <AdminButton endpoint={endpoint} body={{ action: "visibility", shipmentId: s.id, hidden: !hidden }}
      label={hidden ? "Volver a mostrar" : "Ocultar de activos"} />}
  </div>;
}
