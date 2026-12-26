import { sellIncoming } from "@/features/importaciones/incoming-sale";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { assignOwnStock } from "@/features/importaciones/dispatch-lines";
import { renamePurchase } from "@/features/importaciones/purchase-names";
import { releaseReservation } from "@/features/importaciones/preorders";
import { getDb } from "@/db/client";
import { flushQuietly } from "@/features/avisos/outbox";
import { confirmPurchase, createPurchase } from "@/features/costos/service";
import { createImportCustomerSale, markOrdered, payPurchase, receiveParcel, receivePurchase, removeDestination, saveDestination, setParcel, setPublication } from "@/features/importaciones/service";
import { SaleError } from "@/features/sales/errors";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { deletePurchase } from "@/features/importaciones/purchase-delete";
import { adminAction } from "@/server/admin-api";

export async function POST(req: Request) {
  return adminAction(req, "compras", async ({ user, body }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "stock_source": return assignStockSource(db, b);
      case "own_stock": return assignOwnStock(db, b);
      case "rename": return renamePurchase(db, b, user.email);
      case "create": return createPurchase(db, b, user, Date.now(), { managedImport: true });
      case "edit": return createPurchase(db, b, user, Date.now(), { editId: String(b.purchaseId ?? ""), managedImport: true });
      case "internal_article": return createInternalArticle(db, b, user);
      case "delete_purchase": return deletePurchase(db, b, user);
      case "close": return confirmPurchase(db, String(b.purchaseId ?? ""), user);
      case "customer_sale": return createImportCustomerSale(db, b, user);
      case "incoming_sale": return sellIncoming(db, b, user);
      case "destination": return saveDestination(db, b);
      case "remove_destination": return removeDestination(db, b);
      case "publication": return setPublication(db, b);
      case "ordered": return markOrdered(db, b);
      case "parcel": return setParcel(db, b);
      case "pay": return payPurchase(db, b, user);
      case "release": return releaseReservation(db, String(b.inquiryId ?? ""));
      case "receive_purchase": {
        const result = await receivePurchase(db, b, user);
        await flushQuietly(db);
        return result;
      }
      case "receive": {
        const result = await receiveParcel(db, b, user);
        await flushQuietly(db);
        return result;
      }
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 120, bodyLimit: 128_000 });
}
