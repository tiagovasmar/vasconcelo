import { getDb } from "@/db/client";
import { listCustomers, saveCustomer } from "@/features/customers/service";
import { adminAction } from "@/server/admin-api";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json } from "@/server/http";

export async function GET(req: Request) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  const response = json({ customers: await listCustomers(getDb(), new URL(req.url).searchParams.get("q") ?? "") });
  response.headers.set("Cache-Control", "no-store"); return response;
}
export function POST(req: Request) { return adminAction(req, "clientes", ({ body, user }) => saveCustomer(getDb(), body, user.email)); }
