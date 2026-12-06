import { AdminForm } from "@/components/admin-form";
import { PAYMENT_METHODS } from "@/features/facturacion/service";

const pesos = (minor: number) => (minor / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Cobro rápido de una venta sin pedido vinculado, desde un listado (Facturación o Ventas). Usa la misma acción que el detalle de la venta
 * (`/api/admin/facturacion`, action payment): idempotente y sin pasarse de lo pendiente. Propone el saldo completo; se puede cambiar por una seña.
 */
export function QuickCollect({ saleId, pendingMinor, partial }: { saleId: string; pendingMinor: number; partial: boolean }) {
  return <details className="group text-left" data-testid={`cobro-rapido-${saleId}`}>
    <summary className="inline-flex min-h-9 cursor-pointer list-none items-center rounded-md border border-emerald/40 bg-emerald/5 px-3 text-xs font-semibold text-emerald hover:bg-emerald/10">Registrar cobro</summary>
    <div className="mt-2 w-[min(22rem,80vw)] rounded-lg border border-ink/15 bg-white p-3 shadow-lg">
      <AdminForm endpoint="/api/admin/facturacion" fixed={{ action: "payment", saleId, currency: "ARS" }} submit="Registrar cobro" ok="Cobro registrado." testId={`form-cobro-rapido-${saleId}`} fields={[
        { name: "kind", label: "Tipo", type: "select", required: true, defaultValue: partial ? "saldo" : "pago", options: [{ value: "pago", label: "Pago total" }, { value: "sena", label: "Seña" }, { value: "saldo", label: "Saldo" }] },
        { name: "method", label: "Medio", type: "select", required: true, options: Object.entries(PAYMENT_METHODS).map(([value, label]) => ({ value, label })) },
        { name: "amountMinor", label: "Importe en pesos", type: "pesos", required: true, defaultValue: pesos(pendingMinor), help: `Pendiente: $ ${pesos(pendingMinor)}. Para cobros en dólares, usá el detalle de la venta.` },
        { name: "paidAt", label: "Fecha del cobro", type: "date", required: true },
      ]} />
    </div>
  </details>;
}
