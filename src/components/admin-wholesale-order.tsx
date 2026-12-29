import { AccessLinkButton } from "@/components/access-link-button";
import { AdminForm } from "@/components/admin-form";

export function AdminWholesaleTracking({ id, carrier, trackingNumber }: {
  id: string; carrier: string | null; trackingNumber: string | null;
}) {
  const endpoint = "/api/admin/pedidos/" + id;
  return (
    <section className="mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="admin-mayorista-guia">
      <h2 id="admin-mayorista-guia" className="text-base font-semibold">Seguimiento para el cliente</h2>
      <p className="my-2 text-sm text-ink/75">Usá esta guía solo para la entrega final al cliente. El seguimiento de importación es interno.</p>
      <AccessLinkButton inquiryId={id} />
      <div className="mt-4">
        <AdminForm key={JSON.stringify([carrier, trackingNumber])} endpoint={endpoint} fixed={{ action: "wholesale_guide" }} fields={[
          { name: "carrier", label: "Transportista", defaultValue: carrier ?? "", maxLength: 80 },
          { name: "trackingNumber", label: "Número de guía", defaultValue: trackingNumber ?? "", maxLength: 100 },
        ]} submit="Guardar guía" ok="Guía actualizada." idempotent={false} testId="form-mayorista-guia" />
      </div>
    </section>
  );
}
