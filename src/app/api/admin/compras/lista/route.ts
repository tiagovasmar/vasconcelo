import { getDb } from "@/db/client";
import { readSupplierList } from "@/features/importaciones/lista-server";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Lee una lista pegada de un proveedor y devuelve los renglones con el producto propuesto. No guarda nada. */
export function POST(req: Request) {
  return adminAction(req, "compras-lista", async ({ body }) => readSupplierList(getDb(), body), { limit: 60, bodyLimit: 32_000 });
}
