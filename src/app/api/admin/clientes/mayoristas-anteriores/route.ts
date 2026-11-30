import { getDb } from "@/db/client";
import { createProfilesFromWholesaleOrders } from "@/features/customers/service";
import { adminAction } from "@/server/admin-api";

export function POST(req: Request) {
  return adminAction(req, "clientes-mayoristas-anteriores", ({ body, user }) => createProfilesFromWholesaleOrders(getDb(), body, user.email));
}
