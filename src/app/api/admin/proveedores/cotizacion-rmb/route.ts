import { getDb } from "@/db/client";
import { currentRate } from "@/features/fx/service";
import { jpyQuote, rmbQuote } from "@/features/fx/ecb";
import { adminAction } from "@/server/admin-api";

export function POST(req: Request) {
  return adminAction(req, "proveedores-cotizacion-rmb", async () => {
    if (new URL(req.url).searchParams.get("compras") !== "1") return rmbQuote();
    const [rmb, jpy, ars] = await Promise.all([rmbQuote().catch(() => null), jpyQuote().catch(() => null), currentRate(getDb())]);
    return { rmb, jpy, usdToArs10k: ars.rate10k };
  }, { body: false, limit: 15 });
}
