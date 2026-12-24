import { getDb } from "@/db/client";
import { applyOffersToStore, removeStoreOffer } from "@/features/marketing/ofertas-tienda";
import { json } from "@/server/http";
import { body, failure, guard } from "../guard";

export const runtime = "nodejs";

/** Cobra en la tienda las ofertas elegidas hasta la fecha indicada (POST) o quita una antes de tiempo (DELETE). Devuelven la lista vigente. */
async function run(req: Request, action: typeof applyOffersToStore) {
  const g = await guard(req, "ofertas-tienda", 30);
  if ("response" in g) return g.response;
  const data = await body(req, 40_000);
  if (data instanceof Response) return data;
  try {
    return json({ ok: true, offers: await action(getDb(), data, { id: g.user.id, email: g.user.email }) });
  } catch (e) {
    return failure(e);
  }
}
export const POST = (req: Request) => run(req, applyOffersToStore);
export const DELETE = (req: Request) => run(req, removeStoreOffer);
