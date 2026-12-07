import { getDb } from "@/db/client";
import { readSamuraiInvoice, rememberInvoiceProducts } from "@/features/importaciones/factura-server";
import { SaleError } from "@/features/sales/errors";
import { adminFromRequest } from "@/server/admin";
import { adminAction } from "@/server/admin-api";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";

export const runtime = "nodejs";
const MAX_BYTES = 4 * 1024 * 1024;

/** Sube una factura PDF de Samurai Sword Tokyo y devuelve el borrador de la compra. El archivo no se guarda acá (se adjunta a la compra al guardarla). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "compras-factura", 30, 60)) return errorJson(429, "rate_limited", "Esperá un momento antes de leer otra factura.");
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 16_384) return errorJson(413, "too_large", "Máximo 4 MB por factura.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return errorJson(400, "invalid_input", "Elegí el PDF de la factura.");
  if (file.size > MAX_BYTES) return errorJson(413, "too_large", "Máximo 4 MB por factura.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return errorJson(415, "unsupported", "El archivo no es un PDF.");
  try {
    return json(await readSamuraiInvoice(getDb(), bytes));
  } catch (e) {
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message);
    console.error("[compras-factura] no se pudo leer el PDF");
    return errorJson(422, "invalid_input", "No pudimos leer ese PDF. Si es una factura escaneada (imagen), cargá la compra a mano.");
  }
}

/** Recuerda las asociaciones nombre de factura → producto que el dueño confirmó al guardar. */
export function PUT(req: Request) {
  return adminAction(req, "compras-factura-mapa", async ({ user, body }) => rememberInvoiceProducts(getDb(), body, user.email), { limit: 30 });
}
