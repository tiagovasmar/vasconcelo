import { getDb } from "@/db/client";
import { getStatementReader } from "@/features/contabilidad/lector-ia";
import { confirmProposal, discardProposal, readFileWithAi } from "@/features/contabilidad/lectura-ia";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";
/** La lectura espera al proveedor de IA (tope propio de 24 s). */
export const maxDuration = 26;

/**
 * Lectura con IA y bandeja de propuestas.
 * «read» envía el archivo al proveedor y guarda PROPUESTAS (no toca la conciliación ni la contabilidad).
 * «confirm» crea el cargo y, solo si figura en costos, el gasto con «Registrar este gasto». «discard» descarta la propuesta.
 */
export async function POST(req: Request) {
  return adminAction(req, "contabilidad-tarjetas-ia", async ({ body, user }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "read": return readFileWithAi(db, b, user.email, getStatementReader());
      case "confirm": return confirmProposal(db, b, user.email);
      case "discard": return discardProposal(db, b, user.email);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 60, bodyLimit: 50_000 });
}
