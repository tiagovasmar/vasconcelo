import { getDb } from "@/db/client";
import { listCampaigns, saveCampaign } from "@/features/marketing/campanas";
import { json } from "@/server/http";
import { body, failure, guard } from "../guard";

export const runtime = "nodejs";

/** Campañas guardadas (solo la receta: ids, orden, plantillas, ajustes, cotización y precios usados). */
export async function GET(req: Request) {
  const g = await guard(req, "campanas");
  if ("response" in g) return g.response;
  try {
    return json({ campaigns: await listCampaigns(getDb()) });
  } catch (e) {
    return failure(e);
  }
}

/** Guarda una campaña nueva como borrador. */
export async function POST(req: Request) {
  const g = await guard(req, "guardar", 30);
  if ("response" in g) return g.response;
  const data = await body(req);
  if (data instanceof Response) return data;
  try {
    return json({ ok: true, campaign: await saveCampaign(getDb(), data, { email: g.user.email }) }, 201);
  } catch (e) {
    return failure(e);
  }
}
