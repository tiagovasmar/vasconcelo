import { createHash } from "node:crypto";
import { getDb } from "@/db/client";
import { AiImageError } from "@/features/ia/imagenes";
import { normalizeBatch } from "@/features/importaciones/fotos";
import { PhotoReaderError, readPurchasePhotos } from "@/features/importaciones/fotos-ia";
import { matchPhotoLines } from "@/features/importaciones/fotos-server";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json, rateLimited, sameOrigin } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 26;
const MAX_TOTAL = 4.5 * 1024 * 1024;
const MAX_PHOTOS_PER_BATCH = 6;

/**
 * Analiza UNA tanda de capturas (máximo 6; el navegador parte las compras grandes en tandas para no pasar los ~26 s de Netlify) y devuelve la tanda
 * normalizada con el producto propuesto por renglón. No guarda la compra: solo la lectura (para no volver a pagarla) y el consumo.
 * Campos: `photos` (archivos, en orden), `captures` (índices globales de esas imágenes, JSON), `context` (último pedido de la tanda anterior),
 * `reanalyze` («1» ignora la lectura guardada).
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "forbidden", "Origen no permitido.");
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  if (await rateLimited(req, "compras-fotos", 30, 60)) return errorJson(429, "rate_limited", "Esperá un minuto antes de analizar más capturas.");
  if (Number(req.headers.get("content-length")) > MAX_TOTAL + 32_768) return errorJson(413, "too_large", "La tanda supera 4,5 MB. Mandá menos capturas por vez.");
  const form = await req.formData().catch(() => null);
  const files = form?.getAll("photos") ?? [];
  if (!files.length || files.length > MAX_PHOTOS_PER_BATCH) return errorJson(400, "invalid_input", `Elegí entre 1 y ${MAX_PHOTOS_PER_BATCH} capturas por tanda.`);
  const buffers: Buffer[] = [];
  const hashes = new Set<string>();
  let size = 0;
  for (const f of files) {
    if (!(f instanceof File) || !f.size || (size += f.size) > MAX_TOTAL) return errorJson(400, "invalid_input", "Revisá las capturas: máximo 4,5 MB por tanda.");
    const b = Buffer.from(await f.arrayBuffer());
    const h = createHash("sha256").update(b).digest("hex");
    if (hashes.has(h)) return errorJson(400, "invalid_input", "La tanda tiene dos capturas idénticas.");
    hashes.add(h);
    buffers.push(b);
  }
  let captures: number[];
  try {
    const raw = JSON.parse(String(form?.get("captures") ?? "null")) as unknown;
    captures = Array.isArray(raw) && raw.length === buffers.length && raw.every((n) => Number.isInteger(n) && n >= 0 && n < 200) ? raw as number[] : buffers.map((_, i) => i);
  } catch { captures = buffers.map((_, i) => i); }
  const batch = Number(form?.get("batch") ?? 0);
  const context = typeof form?.get("context") === "string" ? String(form?.get("context")) : null;
  const db = getDb();
  try {
    const reading = await readPurchasePhotos(db, buffers, { actorEmail: auth.user.email, reanalyze: form?.get("reanalyze") === "1", context });
    if (reading.output.lines.length > 150) return errorJson(422, "invalid_input", "Demasiados renglones en una tanda. Mandá menos capturas por vez.");
    const review = normalizeBatch(reading.output, { captures, previousReference: context, batch: Number.isInteger(batch) ? batch : 0 });
    const matches = await matchPhotoLines(db, review.lines);
    return json({ batch: review, matches, cached: reading.cached, model: reading.model, images: reading.images });
  } catch (e) {
    if (e instanceof PhotoReaderError || e instanceof AiImageError) return errorJson(e.status, e.code, e.message);
    throw e;
  }
}
