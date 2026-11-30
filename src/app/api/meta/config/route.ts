import { getDb } from "@/db/client";
import { readMetaConfig } from "@/features/meta/config";
import { json } from "@/server/http";

export const dynamic = "force-dynamic";
export async function GET() {
  const { config } = await readMetaConfig(getDb());
  const response = json(config);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
