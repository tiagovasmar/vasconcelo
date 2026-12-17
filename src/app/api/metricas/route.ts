import { getDb } from "@/db/client";
import { batch, ingest } from "@/features/metricas/ingest";
import { isAdmin } from "@/server/admin";
import { userFromRequest } from "@/server/session";
import { sameOrigin, rateLimited, readJson } from "@/server/http";

export async function POST(req: Request) {
  if (!sameOrigin(req) || !req.headers.get("origin") || !req.headers.get("content-type")?.startsWith("application/json")) return new Response(null, { status: 403 });
  const done = () => new Response(null, { status: 204 });
  if (req.headers.get("sec-gpc") === "1" || req.headers.get("dnt") === "1" || /bot\b|spider|crawler/i.test(req.headers.get("user-agent") ?? "")) return done();
  const payload = batch.safeParse(await readJson(req, 16000).catch(() => null));
  if (!payload.success) return new Response(null, { status: 400 });
  if (await rateLimited(req, "metricas", 120, 60)) return new Response(null, { status: 429 });
  if (!isAdmin(await userFromRequest(req))) await ingest(getDb(), payload.data);
  return done();
}
