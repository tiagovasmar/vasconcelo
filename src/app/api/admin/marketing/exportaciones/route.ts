import { getDb } from "@/db/client";
import { recordExport } from "@/features/marketing/campanas";
import { json } from "@/server/http";
import { body, failure, guard } from "../guard";

export const runtime = "nodejs";

/** Anota una descarga en el historial de diseños (nombres de archivo, ids y plantillas; nunca la imagen). */
export async function POST(req: Request) {
  const g = await guard(req, "exportar", 60);
  if ("response" in g) return g.response;
  const data = await body(req, 20_000);
  if (data instanceof Response) return data;
  try {
    const row = await recordExport(getDb(), data, { email: g.user.email });
    return json({ ok: true, id: row.id }, 201);
  } catch (e) {
    return failure(e);
  }
}
