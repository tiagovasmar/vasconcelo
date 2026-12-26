import { AdminButton, AdminForm } from "@/components/admin-form";

/** Producto del pedido sin comprar que ya está en el stock propio: se usa ese stock y se descuenta en el acto. */
export function AdminStockCover({ endpoint, lineId, title, room, stock }: { endpoint: string; lineId: number; title: string; room: number; stock: number }) {
  const max = Math.min(room, stock);
  if (max <= 0) return null;
  return <details className="mt-2 rounded-lg border-2 border-emerald/40 bg-emerald/5" data-testid="cubrir-con-stock">
    <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-bold">📦 Usar mi stock · tenés {stock}</summary>
    <div className="border-t border-ink/10 p-3">
      <p className="mb-2 text-sm">{room === 1 ? "Falta comprar 1 unidad" : `Faltan comprar ${room} unidades`}. Las que saques de tu stock se descuentan ahora y ya no hay que comprarlas. El total del pedido no cambia.</p>
      <AdminForm key={`${room}-${stock}`} endpoint={endpoint} compact fixed={{ action: "cover_from_stock", lineId }} fields={[{ name: "quantity", label: `Unidades (hasta ${max})`, type: "int", required: true, defaultValue: String(max) }]}
        submit="Sacar de mi stock" ok="Listo: se descontó de tu stock." confirmText={`Las unidades de «${title}» se descuentan de tu stock ahora. ¿Continuar?`} />
    </div>
  </details>;
}

export function AdminStockRelease({ endpoint, lineId, title, quantity }: { endpoint: string; lineId: number; title: string; quantity: number }) {
  return <div className="mt-1" data-testid="deshacer-stock"><AdminButton endpoint={endpoint} body={{ action: "release_stock_cover", lineId }} label="Devolver a mi stock y comprarlo" ok="Volvió a tu stock y queda por comprar."
    confirmText={`${quantity} × «${title}» vuelven a tu stock y quedan por comprar para este pedido. ¿Continuar?`} /></div>;
}
