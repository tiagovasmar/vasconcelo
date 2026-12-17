import { z } from "zod";
import { getDb } from "@/db/client";
import { setStoryInstagram } from "@/features/marketing/campanas";
import { errorJson, json } from "@/server/http";
import { body, failure, guard } from "../guard";

export const runtime = "nodejs";

const Schema = z.object({ instagram: z.string().max(300) }).strict();

/** Usuario de Instagram que se imprime en las historias (se guarda en admin_settings). */
export async function PATCH(req: Request) {
  const g = await guard(req, "ajustes", 20);
  if ("response" in g) return g.response;
  const data = await body(req, 2_000);
  if (data instanceof Response) return data;
  const parsed = Schema.safeParse(data);
  if (!parsed.success) return errorJson(400, "invalid_input", "Revisá el usuario de Instagram.");
  try {
    return json({ ok: true, instagram: await setStoryInstagram(getDb(), parsed.data.instagram, { email: g.user.email }) });
  } catch (e) {
    return failure(e);
  }
}
