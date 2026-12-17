import { getDb } from "@/db/client";
import { adminAction } from "@/server/admin-api";
import { SaleError } from "@/features/sales/errors";
import { analyzeSingle, applyAction, autoCropPhoto, createFromPurchase, deletePhoto, setPrices, updatePhoto, updateSingle } from "@/features/singles/servicio";
import { sellSingle } from "@/features/singles/panel";

/**
 * Operaciones de singles del panel (solo el administrador). `op` elige la operación; cada una valida su cuerpo en el servidor.
 * «analizar» es UNA carta por pedido (el panel recorre la selección con progreso y permite reintentar cada una).
 */
type Body = { op?: string; [k: string]: unknown };
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function POST(req: Request) {
  return adminAction(req, "singles", async ({ user, body }) => {
    const b = (body ?? {}) as Body;
    const db = getDb();
    switch (b.op) {
      case "crear_compra":
        return createFromPurchase(db, { purchaseId: str(b.purchaseId), itemIds: Array.isArray(b.itemIds) ? b.itemIds.filter((n): n is number => Number.isInteger(n)) : undefined }, user);
      case "analizar":
        return analyzeSingle(db, str(b.id), user, { force: b.force === true });
      case "editar":
        return updateSingle(db, str(b.id), b.patch, user);
      case "precios":
        return setPrices(db, { prices: b.prices }, user);
      case "accion":
        return applyAction(db, { ids: b.ids, action: b.action, reservedFor: b.reservedFor, reason: b.reason }, user);
      case "foto":
        return updatePhoto(db, Number(b.photoId), b.patch, user);
      case "recortar_ia":
        return autoCropPhoto(db, { photoId: Number.isInteger(b.photoId) ? Number(b.photoId) : undefined, singleId: str(b.id) || undefined }, user, { force: b.force === true, preview: b.preview === true });
      case "foto_borrar":
        return deletePhoto(db, Number(b.photoId));
      case "vender":
        return sellSingle(db, str(b.id), { priceUsdMinor: typeof b.priceUsdMinor === "number" ? b.priceUsdMinor : undefined, paymentMethod: str(b.paymentMethod), customerName: str(b.customerName), idempotencyKey: str(b.idempotencyKey) || undefined }, user);
      default:
        throw new SaleError(400, "invalid_input", "Operación desconocida.");
    }
  }, { limit: 240, bodyLimit: 256_000 });
}
