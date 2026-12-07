import { getDb } from "@/db/client";
import { countWholesaleRequests } from "@/features/pedidos/service";
import { adminFromRequest } from "@/server/admin";
import { errorJson, json } from "@/server/http";

export const runtime = "nodejs";

/** Número del menú «Mayorista»: solicitudes de pedido por aprobar o esperando WhatsApp. Solo lectura. */
export async function GET(req: Request) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return errorJson(auth.status, auth.code, auth.message);
  return json(await countWholesaleRequests(getDb()));
}
