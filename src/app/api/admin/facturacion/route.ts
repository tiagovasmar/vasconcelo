import { getDb } from "@/db/client";
import { registerSaleDocument, registerSalePayment, voidSaleDocument, voidSalePayment } from "@/features/facturacion/service";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

/** Comprobantes y cobros de ventas. Registrar un comprobante nunca crea cobros ni ingresos. */
export function POST(req: Request) {
  return adminAction(req, "facturacion", async ({ body, user }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "payment": return registerSalePayment(db, b, user.email);
      case "void_payment": return voidSalePayment(db, b, user.email);
      case "document": return registerSaleDocument(db, b, user.email);
      case "void_document": return voidSaleDocument(db, b, user.email);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 60 });
}
