import { getDb } from "@/db/client";
import { setIncomingSince } from "@/features/importaciones/incoming-since";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Fecha desde la que se cuenta el stock en camino. Solo cambia la vista: no toca compras ni despachos. */
export function PUT(req: Request) {
  return adminAction(req, "stock-en-camino-desde", async ({ user, body }) => setIncomingSince(getDb(), body, user.email), { limit: 30 });
}
