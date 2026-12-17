import { getDb } from "@/db/client";
import { replaceItemPhoto } from "@/features/importaciones/item-media";
import { SaleError } from "@/features/sales/errors";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";
import { StorageError } from "@/server/storage";

export const runtime = "nodejs";
const MAX = 6 * 1024 * 1024;

/** Agrega o reemplaza la foto de un renglón de compra (o de un ejemplar). Queda en el almacén privado. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "compras-fotos-renglon", 60, 60)) return errorJson(429, "rate_limited", "Esperá un momento.");
  if (Number(req.headers.get("content-length")) > MAX + 16_384) return errorJson(413, "too_large", "Máximo 6 MB por foto.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const itemId = Number(form?.get("itemId"));
  const unitRaw = form?.get("unitIndex");
  const unitIndex = unitRaw === null || unitRaw === undefined || unitRaw === "" ? null : Number(unitRaw);
  if (!(file instanceof File) || !file.size || file.size > MAX || !Number.isSafeInteger(itemId) || itemId <= 0 || (unitIndex !== null && !Number.isSafeInteger(unitIndex)))
    return errorJson(400, "invalid_input", "Elegí una foto y un renglón.");
  try {
    return json(await replaceItemPhoto(getDb(), { itemId, unitIndex, bytes: Buffer.from(await file.arrayBuffer()) }, auth.user.email));
  } catch (e) {
    if (e instanceof SaleError || e instanceof StorageError) return errorJson(e.status, e.code, e.message);
    throw e;
  }
}
