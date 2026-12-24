import { getDb } from "@/db/client";
import { setIncomingSince, setPurchaseCounted } from "@/features/importaciones/incoming-since";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Qué se cuenta como stock en camino: `{ since }` cambia la fecha; `{ purchaseId, counted }` saca o vuelve a contar una compra. Solo cambia la vista: no toca compras ni despachos. */
export function PUT(req: Request) {
  return adminAction(req, "stock-en-camino-desde", async ({ user, body }) => body && typeof body === "object" && "purchaseId" in body
    ? setPurchaseCounted(getDb(), body, user.email) : setIncomingSince(getDb(), body, user.email), { limit: 60 });
}
