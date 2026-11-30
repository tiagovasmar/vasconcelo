import { getDb } from "@/db/client";
import { revokeMetaAttribution } from "@/features/meta/server";
import { json, rateLimited, sameOrigin } from "@/server/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false }, 403);
  if (await rateLimited(req, "meta-consent", 30, 60)) return json({ ok: false }, 429);
  await revokeMetaAttribution(getDb(), req);
  return json({ ok: true });
}
