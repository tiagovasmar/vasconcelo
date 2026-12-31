import { saveEta } from "@/features/importaciones/dispatch-eta";
import { renewStorefront } from "@/server/paginas";
import { saveDispatchBasis } from "@/features/importaciones/order-assignments";
import { getDb } from "@/db/client";
import { addCommission, applyLineCost, confirmPurchase, createPurchase } from "@/features/costos/service";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";
import { saveProductLogistics } from "@/features/costos/product-logistics";
import { saveKiloRate } from "@/features/costos/samurai-rate";
import { saveProductSize } from "@/features/costos/product-size";
import { saveProductCost } from "@/features/costos/product-costs";

export const runtime = "nodejs";

/** Costos privados (solo el dueño): compras, confirmación, costo de una línea y comisiones. Nada de esto se expone fuera del panel. */
export async function POST(req: Request) {
  return adminAction(req, "costos", async ({ user, body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    const actor = { id: user.id, email: user.email };
    switch (b.action) {
      case "create_purchase": return createPurchase(db, b, actor);
      case "confirm_purchase": return confirmPurchase(db, String(b.purchaseId ?? ""), actor);
      case "apply_cost": return applyLineCost(db, b, actor);
      case "product_cost": return saveProductCost(db, b, user.email);
      case "product_logistics": return saveProductLogistics(db, b, user.email);
      case "dispatch_eta": { const result=await saveEta(db,b,user.email); renewStorefront(); return result; }
      case "dispatch_basis": return saveDispatchBasis(db, b, user.email);
      case "product_size": return saveProductSize(db, b, user.email);
      case "kilo_rate": return saveKiloRate(db, b, user.email);
      case "commission": return addCommission(db, b, actor);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 120 });
}
