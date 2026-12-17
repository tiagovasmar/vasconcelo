import { z } from "zod";
import { getDb } from "@/db/client";
import { duplicateCampaign, getCampaign, saveCampaign, setCampaignStatus } from "@/features/marketing/campanas";
import { errorJson, json } from "@/server/http";
import { body, failure, guard } from "../../guard";

export const runtime = "nodejs";

const validId = (id: string) => /^camp-[a-f0-9]{12}$/.test(id);

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard(req, "campana");
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  if (!validId(id)) return errorJson(404, "not_found", "No existe esa campaña.");
  const c = await getCampaign(getDb(), id);
  return c ? json({ campaign: c }) : errorJson(404, "not_found", "No existe esa campaña.");
}

/** Actualiza la campaña (mismo formato que al crearla). */
export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard(req, "guardar", 30);
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  if (!validId(id)) return errorJson(404, "not_found", "No existe esa campaña.");
  const data = await body(req);
  if (data instanceof Response) return data;
  try {
    return json({ ok: true, campaign: await saveCampaign(getDb(), data, { email: g.user.email }, id) });
  } catch (e) {
    return failure(e);
  }
}

const ActionSchema = z.object({ action: z.enum(["duplicar", "archivar", "restaurar"]) }).strict();

/** Duplicar, archivar o restaurar. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard(req, "accion", 30);
  if ("response" in g) return g.response;
  const { id } = await ctx.params;
  if (!validId(id)) return errorJson(404, "not_found", "No existe esa campaña.");
  const data = await body(req, 2_000);
  if (data instanceof Response) return data;
  const parsed = ActionSchema.safeParse(data);
  if (!parsed.success) return errorJson(400, "invalid_input", "Acción no válida.");
  try {
    const db = getDb();
    const actor = { email: g.user.email };
    if (parsed.data.action === "duplicar") return json({ ok: true, campaign: await duplicateCampaign(db, id, actor) }, 201);
    return json({ ok: true, campaign: await setCampaignStatus(db, id, parsed.data.action === "archivar" ? "archivada" : "borrador", actor) });
  } catch (e) {
    return failure(e);
  }
}
