import { getDb } from "@/db/client";
import { saveCampaign, archiveCampaign } from "@/features/promos/campaign-service";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";
export function POST(req: Request) {
  return adminAction(req, "promotion-save", async ({ user, body }) => ({ ok: true, ...await saveCampaign(getDb(), body, user) }), { limit: 30 });
}
export function DELETE(req: Request) {
  return adminAction(req, "promotion-archive", async ({ user, body }) => archiveCampaign(getDb(), body, user), { limit: 30 });
}
