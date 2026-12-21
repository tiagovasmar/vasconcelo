import { getDb } from "@/db/client";
import { reviewCharge, confirmMatch, createCard, createCycle, importCharges, registerExpenseFromCharge, rejectSuggestion, setChargeFlags, undoMatch, updateCycleTotals, uploadCycleFile } from "@/features/contabilidad/tarjetas";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, sameOrigin } from "@/server/http";

export const runtime = "nodejs";

/** Conciliación de tarjeta. Todo salvo «register_expense» modifica únicamente la conciliación. */
export async function POST(req: Request) {
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
    const auth = await adminFromRequest(req);
    if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
    try {
      const form = await req.formData();
      const file = form.get("file");
      const cycleId = String(form.get("cycleId") ?? "");
      if (!(file instanceof File)) return errorJson(400, "invalid_input", "Elegí un archivo.");
      return json(await uploadCycleFile(getDb(), cycleId, file));
    } catch (e) {
      if (e instanceof SaleError) return errorJson(e.status, e.code, e.message);
      throw e;
    }
  }
  return adminAction(req, "contabilidad-tarjetas", async ({ body, user }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "card": return createCard(db, b);
      case "cycle": return createCycle(db, b, user.email);
      case "totals": return updateCycleTotals(db, b);
      case "import": return importCharges(db, b, user.email);
      case "match": return confirmMatch(db, b, user.email);
      case "reject": return rejectSuggestion(db, b, user.email);
      case "undo": return undoMatch(db, b);
      case "review": return reviewCharge(db, b);
      case "flags": return setChargeFlags(db, b);
      case "register_expense": return registerExpenseFromCharge(db, b, user.email);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 120, bodyLimit: 400_000 });
}
