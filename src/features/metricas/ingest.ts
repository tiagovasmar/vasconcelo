import { z } from "zod";
import { createHash } from "node:crypto";
import { inArray, or, lt } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { storeMetrics, singleUnits } from "@/db/schema";
import { kinds, sources, listing, localDay } from "./model";

export const batch = z.object({
  visitor: z.uuid(),
  events: z.array(z.object({
    id: z.uuid(), kind: z.enum(kinds), source: z.enum(sources),
    target: z.string().max(220), quantity: z.number().int().min(1).max(9999),
  }).strict()).min(1).max(30),
}).strict();

const products = new Map(catalog.products.map(p => ["/productos/" + p.slug, p.id]));
const ids = new Set(products.values());
export async function ingest(db: Db, data: z.infer<typeof batch>, now = Date.now()) {
  const singles = data.events.map(e => e.target).filter(t => t.startsWith("/singles/") || t.startsWith("single-"));
  const found = singles.length ? await db.select({ id: singleUnits.productId, slug: singleUnits.slug }).from(singleUnits)
    .where(or(inArray(singleUnits.productId, singles), inArray(singleUnits.slug, singles.map(t => t.slice(9))))) : [];
  const visitor = createHash("sha256").update(localDay(now) + data.visitor).digest("hex");
  const rows = data.events.flatMap(({ id, kind, source, target, quantity }) => {
    const link = kind === "click" || kind === "impression" || kind === "view";
    const productId = kind === "page" ? "" : link ? listing(target) && (products.get(target) ?? found.find(s => "/singles/" + s.slug === target)?.id)
      : ids.has(target) || found.some(s => s.id === target) ? target : null;
    if (!productId && kind !== "page") return [];
    return [{ id, visitor, kind, source, productId: productId ?? "", quantity, createdAt: now }];
  });
  if (rows.length) await db.insert(storeMetrics).values(rows).onConflictDoNothing();
  if (rows.some(r => r.kind === "page")) await db.delete(storeMetrics).where(lt(storeMetrics.createdAt, now - 90 * 86400000));
}
