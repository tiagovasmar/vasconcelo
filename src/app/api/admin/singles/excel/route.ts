import { getDb } from "@/db/client";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";
import { SaleError } from "@/features/sales/errors";
import { MAX_EXCEL_BYTES, singlesTemplate } from "@/features/singles/excel";
import { importSinglesExcel, reviewSinglesExcel } from "@/features/singles/excel-import";

/**
 * Carga de singles desde planilla (solo administrador).
 *  GET: descarga la plantilla vacía (.xlsx).
 *  POST multipart: `file` (.xlsx o .csv) + `modo` = revisar (no escribe nada) | importar (crea la compra y las cartas sin precio de venta).
 */
export async function GET(req: Request) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  const data = await singlesTemplate();
  return new Response(new Uint8Array(data), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": "attachment; filename=\"plantilla-singles.xlsx\"", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "singles-excel", 30, 60)) return errorJson(429, "rate_limited", "Esperá un momento antes de volver a subir la planilla.");
  if (Number(req.headers.get("content-length")) > MAX_EXCEL_BYTES + 16_384) return errorJson(413, "too_large", "La planilla puede pesar hasta 4 MB.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return errorJson(400, "invalid_input", "Elegí la planilla.");
  if (file.size > MAX_EXCEL_BYTES) return errorJson(413, "too_large", "La planilla puede pesar hasta 4 MB.");
  const data = Buffer.from(await file.arrayBuffer());
  const actor = { id: auth.user.id, email: auth.user.email };
  try {
    if (form?.get("modo") === "importar") return json(await importSinglesExcel(getDb(), data, file.name, actor));
    return json(await reviewSinglesExcel(getDb(), data, file.name));
  } catch (e) {
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details);
    throw e;
  }
}
