import { getDb } from "@/db/client";
import { saveSettings } from "@/features/asistente/servicio";
import { adminAction } from "@/server/admin-api";

export function PATCH(req: Request) {
  return adminAction(req, "asistente", ({ body, user }) => saveSettings(getDb(), body, user.email), { limit: 20 });
}
