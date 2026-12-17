import { getDb } from "@/db/client";
import { findDuplicatePurchases } from "@/features/importaciones/fotos-server";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Avisa si la compra leída posiblemente ya está registrada (misma referencia, o mismo proveedor + fecha + importe). No bloquea nada. */
export function POST(req: Request) {
  return adminAction(req, "compras-fotos-duplicados", async ({ body }) => {
    try {
      return { duplicates: await findDuplicatePurchases(getDb(), body) };
    } catch (e) {
      if (e instanceof SaleError) throw e;
      throw new SaleError(400, "invalid_input", "Revisá los datos de la compra.");
    }
  }, { limit: 60 });
}
