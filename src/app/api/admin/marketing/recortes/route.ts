import { getDb } from "@/db/client";
import { saveStoryCrop } from "@/features/marketing/recortes";
import { json } from "@/server/http";
import { body, failure, guard } from "../guard";

export const runtime = "nodejs";

/** Guarda o borra el recorte de un producto hecho en el editor de historias (solo la receta: recuadro, giro y huella de la foto). */
export async function PUT(req: Request) {
  const g = await guard(req, "recortes", 120);
  if ("response" in g) return g.response;
  const data = await body(req, 4_000);
  if (data instanceof Response) return data;
  try {
    return json({ ok: true, crop: await saveStoryCrop(getDb(), data, { email: g.user.email }) });
  } catch (e) {
    return failure(e);
  }
}
