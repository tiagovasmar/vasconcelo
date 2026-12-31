import { getDb } from "@/db/client";
import { saveBuyLink } from "@/features/importaciones/buy-links";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Link de compra de un producto: `{ productId, link }`. Vacío lo borra. No toca compras, precios ni stock. */
export function PUT(req: Request) {
  return adminAction(req, "link-compra", ({ user, body }) => saveBuyLink(getDb(), body, user.email), { limit: 60 });
}
