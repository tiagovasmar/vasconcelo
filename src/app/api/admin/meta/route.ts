import { getDb } from "@/db/client";
import { saveMetaConfig } from "@/features/meta/config";
import { flushMetaConversions } from "@/features/meta/server";
import { SaleError } from "@/features/sales/errors";
import { adminAction } from "@/server/admin-api";

export function POST(req: Request) {
  return adminAction(req, "meta-settings", async ({ body, user }) => {
    const b = body as Record<string, unknown>;
    if (b?.action === "save") return saveMetaConfig(getDb(), body, user.email);
    if (b?.action === "flush") return flushMetaConversions(getDb(), { limit: 3 });
    throw new SaleError(400, "invalid_input", "Acción no válida.");
  }, { limit: 15 });
}
