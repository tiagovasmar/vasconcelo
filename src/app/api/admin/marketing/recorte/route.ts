import { getDb } from "@/db/client";
import { CropError, detectCrop } from "@/features/ia/recorte";
import { errorJson, json } from "@/server/http";
import { failure, guard } from "../guard";

export const runtime = "nodejs";

const MAX_BYTES = 8_000_000;

/**
 * «Recortar con IA» del generador de historias: recibe la foto que se está usando (multipart `file`) y devuelve dónde está el producto
 * (fracciones 0–1) y el giro. No guarda la foto ni cambia la ficha: el recorte lo hace el navegador. Solo cuando el dueño lo pide.
 */
export async function POST(req: Request) {
  const g = await guard(req, "recorte", 60);
  if ("response" in g) return g.response;
  if (Number(req.headers.get("content-length")) > MAX_BYTES + 16_384) return errorJson(413, "too_large", "La foto es demasiado grande (máximo 8 MB).");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return errorJson(400, "invalid_input", "Falta la foto.");
  if (file.size > MAX_BYTES) return errorJson(413, "too_large", "La foto es demasiado grande (máximo 8 MB).");
  try {
    const r = await detectCrop(getDb(), Buffer.from(await file.arrayBuffer()), { refId: String(form?.get("ref") ?? "").slice(0, 80) || null, actorEmail: g.user.email });
    return json({ crop: r.crop, rotation: r.rotation, note: r.note, cached: r.cached });
  } catch (e) {
    if (e instanceof CropError) return errorJson(e.status, e.code, e.message);
    return failure(e);
  }
}
