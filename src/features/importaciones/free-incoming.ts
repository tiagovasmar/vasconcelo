import type { Db } from "@/db/client";
import { incomingProducts } from "./service";
import { shoppingListOrders } from "./shopping-list";

/**
 * «Próximamente» de la tienda: solo las unidades que vienen y no son de nadie.
 *
 * Solo cuenta lo que el dueño destinó a reventa y marcó «Próximamente» o «Preventa» en la compra. Las unidades SIN asignar de compras en
 * borrador ya no se publican solas (corrección del dueño, 11/12/2026): aparecían cajas compradas para mayoristas. A eso se le resta lo que todavía
 * necesitan los pedidos abiertos (mayoristas aprobados y encargos) y no tiene unidades vinculadas: cantidad − cubierto, con el mismo criterio
 * que «Armar lista» (`shoppingListOrders`). Así una compra hecha para clientes no aparece como disponible mientras falte vincular sus
 * unidades a los pedidos. Lo que se descuenta primero es lo que no viaja todavía.
 */
export async function freeIncomingProducts(db: Db, productId?: string, now = Date.now()) {
  const [incoming, orders] = await Promise.all([incomingProducts(db, productId, now, { includeUnassigned: false }), shoppingListOrders(db)]);
  const demand = new Map<string, number>();
  for (const o of orders) for (const l of o.lines) {
    const need = l.quantity - l.covered;
    if (need > 0) demand.set(l.productId, (demand.get(l.productId) ?? 0) + need);
  }
  const result = new Map<string, { quantity: number; traveling: number; availableAt: number | null; reserved: number }>();
  for (const [id, v] of incoming) {
    const reserved = Math.min(v.quantity, demand.get(id) ?? 0);
    const quantity = v.quantity - reserved;
    if (quantity <= 0) continue;
    result.set(id, { ...v, quantity, traveling: Math.min(v.traveling, quantity), reserved });
  }
  return result;
}
