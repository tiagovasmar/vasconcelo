import { getDb } from "@/db/client";
import { classifyCharges, deleteCardFile, reviewCharge, confirmMatch, createCard, createCycle, importCharges, registerExpenseFromCharge, rejectSuggestion, setChargeFlags, undoMatch, updateCycleTotals, uploadCycleFile } from "@/features/contabilidad/tarjetas";
import { deleteCycle, previewCycleDeletion } from "@/features/contabilidad/borrar-ciclo";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, sameOrigin } from "@/server/http";
import { StorageError } from "@/server/storage";

export const runtime = "nodejs";

/** Conciliación de tarjeta. Todo salvo «register_expense» y «classify» modifica únicamente la conciliación. */
export async function POST(req: Request) {
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
    const auth = await adminFromRequest(req);
    if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return errorJson(400, "bad_upload", "El archivo llegó incompleto (se cortó la conexión o es demasiado grande). Reintentá.");
    }
    const file = form.get("file");
    const cycleId = String(form.get("cycleId") ?? "");
    if (!(file instanceof File)) return errorJson(400, "invalid_input", "No llegó ningún archivo. Elegilo de nuevo.");
    try {
      return json(await uploadCycleFile(getDb(), cycleId, file));
    } catch (e) {
      if (e instanceof SaleError || e instanceof StorageError) {
        if (e.status >= 500) console.error("[tarjetas/subida]", e.code, e.message, { cycleId, name: file.name, type: file.type, size: file.size });
        return errorJson(e.status, e.code, e.message);
      }
      // Antes un error no previsto (por ejemplo del almacenamiento) se propagaba y el navegador recibía una página de error sin explicación.
      console.error("[tarjetas/subida] error inesperado", e, { cycleId, name: file.name, type: file.type, size: file.size });
      return errorJson(500, "upload_failed", "El servidor no pudo registrar la captura en la conciliación. Revisá la conexión al almacenamiento y la base de datos. Reintentá sin duplicar.");
    }
  }
  return adminAction(req, "contabilidad-tarjetas", async ({ body, user }) => {
    const b = (body ?? {}) as Record<string, unknown>;
    const db = getDb();
    switch (b.action) {
      case "delete_file": return deleteCardFile(db, b);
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
      case "classify": return classifyCharges(db, b, user.email);
      case "delete_cycle_preview": return previewCycleDeletion(db, b);
      case "delete_cycle": return deleteCycle(db, b);
      default: throw new SaleError(400, "invalid_input", "Acción desconocida.");
    }
  }, { limit: 120, bodyLimit: 400_000 });
}
