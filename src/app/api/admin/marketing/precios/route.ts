import { getDb } from "@/db/client";
import { currentRate } from "@/features/fx/service";
import { loadByRefs, parseIdList } from "@/features/marketing/fuentes";
import type { StorySourceKind } from "@/features/marketing/tipos";
import { json } from "@/server/http";
import { failure, guard } from "../guard";

export const runtime = "nodejs";

/** «Actualizar precios»: precios de catálogo y cotización vigentes para los productos de la campaña (solo datos públicos). */
export async function GET(req: Request) {
  const g = await guard(req, "precios");
  if ("response" in g) return g.response;
  try {
    const keys = parseIdList(new URL(req.url).searchParams.get("items") ?? "", 60);
    const refs = keys.map((k) => { const i = k.indexOf(":"); return { source: k.slice(0, i) as StorySourceKind, id: k.slice(i + 1) }; })
      .filter((r) => (r.source === "single" || r.source === "producto" || r.source === "demo") && r.id);
    const db = getDb();
    const fx = await currentRate(db);
    const items = await loadByRefs(db, fx, refs);
    return json({ fx: { rate10k: fx.rate10k, asOf: fx.asOf, source: fx.source, mode: fx.mode }, items });
  } catch (e) {
    return failure(e);
  }
}
