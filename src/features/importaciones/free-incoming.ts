import type { Db } from "@/db/client";
import { incomingProducts } from "./service";

// La asignación real ya descuenta ventas, reservas y pedidos. Otra solicitud del
// mismo SKU no debe ocultar unidades que se eligieron para la tienda.
export function freeIncomingProducts(db: Db, productId?: string, now = Date.now()) {
  return incomingProducts(db, productId, now, { includeUnassigned: false });
}
