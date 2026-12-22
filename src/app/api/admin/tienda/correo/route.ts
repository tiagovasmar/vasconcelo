import { getDb } from "@/db/client";
import { saveShippingRates } from "@/features/inquiries/envio-tarifas";
import { adminAction } from "@/server/admin-api";

export function PATCH(req: Request) {
  return adminAction(req, "tienda-correo", ({ body, user }) => saveShippingRates(getDb(), body, user.email), { limit: 30 });
}
