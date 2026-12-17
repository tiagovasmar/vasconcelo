import { getDb } from "@/db/client";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";
import { MAX_UPLOAD_BYTES, MediaError } from "@/server/media";
import { StorageError } from "@/server/storage";
import { SaleError } from "@/features/sales/errors";
import { addPhoto, createFromPhoto, photoForAdmin } from "@/features/singles/servicio";

/**
 * Fotos de singles (solo administrador).
 *  POST multipart: `file` + (`singleId` para agregar una foto a una carta | `crear=1` para crear una carta desde la foto), `vista` (frente/reverso/detalle),
 *  `propia=1` si es una foto propia del ejemplar (si no, queda como referencia del proveedor y no se publica sin confirmación) y `texto` opcional.
 *  GET `?id=<foto>&modo=vista|original`: la vista previa recortada o el original PRIVADO (nunca se sirven desde una ruta pública).
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "singles-fotos", 60, 60)) return errorJson(429, "rate_limited", "Esperá antes de subir otra foto.");
  if (Number(req.headers.get("content-length")) > MAX_UPLOAD_BYTES + 16_384) return errorJson(413, "too_large", "Máximo 5 MB por foto.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return errorJson(400, "invalid_input", "Elegí una foto.");
  if (file.size > MAX_UPLOAD_BYTES) return errorJson(413, "too_large", "Máximo 5 MB por foto.");
  const data = Buffer.from(await file.arrayBuffer());
  const own = form?.get("propia") === "1";
  const view = String(form?.get("vista") ?? "frente");
  const actor = { id: auth.user.id, email: auth.user.email };
  try {
    if (form?.get("crear") === "1") return json(await createFromPhoto(getDb(), { data, ownPhoto: own, text: String(form?.get("texto") ?? "") }, actor));
    const singleId = String(form?.get("singleId") ?? "");
    if (!singleId) return errorJson(400, "invalid_input", "Falta la carta.");
    return json(await addPhoto(getDb(), singleId, { data, ownPhoto: own, view: view === "reverso" || view === "detalle" ? view : "frente" }, actor));
  } catch (e) {
    if (e instanceof MediaError || e instanceof StorageError) return errorJson(e.status, e.code, e.message);
    if (e instanceof SaleError) return errorJson(e.status, e.code, e.message, e.details);
    throw e;
  }
}

export async function GET(req: Request) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  const url = new URL(req.url);
  const id = Number(url.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return errorJson(404, "not_found", "La foto no existe.");
  const got = await photoForAdmin(getDb(), id, url.searchParams.get("modo") === "original" ? "original" : "vista").catch(() => null);
  if (!got) return errorJson(404, "not_found", "La foto no está disponible.");
  return new Response(new Uint8Array(got.data), { headers: { "Content-Type": got.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
