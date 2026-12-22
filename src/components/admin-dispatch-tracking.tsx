import type { WeightRate } from "@/lib/miami-weight";
import { AdminButton, AdminForm } from "@/components/admin-form";

const endpoint = "/api/admin/envios";

/** Datos de seguimiento del despacho (internos del panel) y, si corresponde, el botón para ocultarlo de la lista. */
export function DispatchTracking({ shipment: s, hidden, weight }: {
  weight?: WeightRate;
  shipment: { id: string; carrier: string | null; trackingNumber: string | null; internalNote: string | null; leg: string };
  hidden?: boolean;
}) {
  return <div className="space-y-4">
    {weight ? <p className="text-sm">Envío por kilo: viaja sin número de seguimiento.</p> :
      <AdminForm endpoint={endpoint} fixed={{ action: "metadata", shipmentId: s.id }} resetAfterSave={false} idempotent={false} fields={[
        { name: "carrier", suggestions: ["FedEx", "DHL Express", "UPS", "USPS", "Japan Post EMS"], label: s.leg === "miami" ? "Transportista o casilla en Miami" : "Transportista", defaultValue: s.carrier ?? "", maxLength: 80 },
        { name: "trackingNumber", label: "Número de seguimiento", defaultValue: s.trackingNumber ?? "", maxLength: 100 },
        { name: "internalNote", label: "Nota interna", type: "textarea", defaultValue: s.internalNote ?? "", maxLength: 500 },
      ]} submit="Guardar seguimiento" ok="Seguimiento actualizado en los pedidos vinculados." />}
    {hidden !== undefined && <AdminButton endpoint={endpoint} body={{ action: "visibility", shipmentId: s.id, hidden: !hidden }}
      label={hidden ? "Volver a mostrar en la lista" : "Ocultar de la lista"} />}
  </div>;
}
