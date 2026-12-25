import { getDb } from "@/db/client";
import { addManualPrice, addSource, refreshSource, removeManualPrice, removeSource, saveMatches } from "@/features/mercado/service";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Precios de otras tiendas: páginas que se leen, precios a mano y confirmación de productos. No modifica precios propios. */
export function POST(req: Request) {
  return adminAction(req, "mercado", async ({ user, body }) => {
    const b = (body ?? {}) as Record<string, unknown>, db = getDb();
    switch (b.action) {
      case "add_source": return addSource(db, b, user.email);
      case "refresh": return refreshSource(db, String(b.id ?? ""), user.email);
      case "remove_source": return removeSource(db, String(b.id ?? ""));
      case "match": return saveMatches(db, b, user.email);
      case "add_manual": return addManualPrice(db, b, user.email);
      case "remove_manual": return removeManualPrice(db, String(b.id ?? ""));
      default: throw new SaleError(400, "invalid_input", "Acción no reconocida.");
    }
  }, { limit: 90 });
}
