import { getDb } from "@/db/client";
import { saveCaptureMedia } from "@/features/importaciones/item-media";
import { SaleError } from "@/features/sales/errors";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";
import { StorageError } from "@/server/storage";

export const runtime = "nodejs";
const MAX = 4.5 * 1024 * 1024;

/** Guarda una captura de la compra (privada) y los recortes de sus artículos en los renglones. Una captura por pedido HTTP; idempotente. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "compras-fotos-guardar", 120, 60)) return errorJson(429, "rate_limited", "Esperá un momento.");
  if (Number(req.headers.get("content-length")) > MAX + 65_536) return errorJson(413, "too_large", "La captura supera 4,5 MB.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const purchaseId = form?.get("purchaseId");
  if (!(file instanceof File) || !file.size || file.size > MAX || typeof purchaseId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(purchaseId)) return errorJson(400, "invalid_input", "Falta la captura o la compra.");
  let manifest: unknown;
  try { manifest = JSON.parse(String(form?.get("manifest") ?? "")); } catch { return errorJson(400, "invalid_input", "Las fotos de la compra no tienen el formato esperado."); }
  try {
    return json(await saveCaptureMedia(getDb(), purchaseId, Buffer.from(await file.arrayBuffer()), manifest, auth.user.email));
  } catch (e) {
    if (e instanceof SaleError || e instanceof StorageError) return errorJson(e.status, e.code, e.message);
    throw e;
  }
}
