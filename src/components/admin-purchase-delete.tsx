import Link from "next/link";
import { AdminButton } from "./admin-form";
import { AdminRecordDelete } from "./admin-record-delete";
import type { PurchaseDependency } from "@/features/importaciones/purchase-delete";

/** Eliminar compra: sin dependencias va a Eliminadas; con dependencias se muestran y se ofrece archivarla conservando los movimientos. Restaurar vuelve a la lista. */
export function AdminPurchaseDelete({ purchaseId, archived, mode, deps, compact = false }: { purchaseId: string; archived: boolean; mode?: string; deps: PurchaseDependency[]; compact?: boolean }) {
  if (archived) return <span className="inline-flex flex-col items-end gap-1">
    <span className="text-xs text-ink/70">{mode === "archivada" ? "Archivada · movimientos conservados" : "Eliminada"}</span>
    <AdminRecordDelete kind="purchase" recordId={purchaseId} archived />
  </span>;
  if (!deps.length) return <AdminButton endpoint="/api/admin/compras" body={{ action: "delete_purchase", purchaseId, mode: "eliminar" }} label="Eliminar compra" danger
    confirmText="¿Eliminar esta compra? Va a Eliminadas y la podés restaurar cuando quieras." ok="Compra eliminada. Está en Eliminadas." />;
  return <details className={`text-sm ${compact ? "text-right" : ""}`} data-testid="eliminar-con-dependencias">
    <summary className="cursor-pointer font-semibold text-vermilion underline">Eliminar compra</summary>
    <div className="mt-2 rounded-lg border border-vermilion/30 bg-vermilion/5 p-3 text-left">
      <p className="font-semibold">No se puede eliminar: tiene movimientos.</p>
      <ul className="ml-4 list-disc">{deps.map((d) => <li key={d.text}>{d.href ? <Link href={d.href} className="underline">{d.text}</Link> : d.text}</li>)}</ul>
      <p className="mt-2 text-xs">Podés archivarla: sale de la lista principal y se conservan reservas, ventas, costos, pagos, despachos y stock. Se restaura desde Eliminadas.</p>
      <div className="mt-2"><AdminButton endpoint="/api/admin/compras" body={{ action: "delete_purchase", purchaseId, mode: "archivar" }} label="Archivar compra" danger
        confirmText="¿Archivar esta compra? No se anula nada: solo sale de la lista principal." ok="Compra archivada. Está en Eliminadas." /></div>
    </div>
  </details>;
}
