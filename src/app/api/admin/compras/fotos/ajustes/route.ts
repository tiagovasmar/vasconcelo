import { getDb } from "@/db/client";
import { setTaobaoFeeBps } from "@/features/importaciones/taobao-settings";
import { adminAction } from "@/server/admin-api";

export const runtime = "nodejs";

/** Porcentaje predeterminado de la comisión de Taobao (Configuración → Cotizaciones). */
export function PUT(req: Request) {
  return adminAction(req, "compras-taobao-fee", async ({ user, body }) => setTaobaoFeeBps(getDb(), body, user.email), { limit: 30 });
}
