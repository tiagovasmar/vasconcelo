import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { inventoryCounts, productOverrides } from "@/db/schema";
import type { Db } from "@/db/client";
import { adminProducts } from "./operations";

import { catalog } from "@/content/catalog";
import { lockKey } from "@/db/lock";
import { defaultStock } from "@/features/catalog/commercial";
import type { Actor } from "@/features/catalog/overrides";
import { moveStockInTransaction } from "@/features/sales/service";

export const countInput=z.object({ id:z.uuid(), productId:z.string().min(1).max(180), counted:z.number().int().min(0).max(1000000),
  expected:z.number().int().nullable(), location:z.string().trim().max(100) }).strict();
export async function saveCount(db: Db, input: z.infer<typeof countInput>, actor: Actor) {
  const product = catalog.products.find(p => p.id === input.productId && !p.retired);
  if (!product) return null;
  return db.transaction(async tx => {
    // Mismo bloqueo que las ventas y recepciones, incluso si el conteo coincide.
    await lockKey(tx, "override:" + product.id);
    const [row] = await tx.select().from(productOverrides).where(eq(productOverrides.productId, product.id));
    if ((row ? row.stockQuantity : defaultStock(product)) !== input.expected) return null;
    const now = Date.now();
    const [saved] = await tx.insert(inventoryCounts).values({ ...input, createdAt: now }).onConflictDoNothing().returning();
    if (!saved) return null;
    if (input.counted !== input.expected) {
      await moveStockInTransaction(tx, {
        kind: "ajuste", productId: product.id, newQuantity: input.counted,
        reason: "Control físico" + (input.location ? " · " + input.location : ""),
        idempotencyKey: "count-" + input.id,
      }, actor, now);
    }
    return saved;
  });
}
export async function inventory(db:Db){
  const [{products},counts]=await Promise.all([adminProducts(db),db.selectDistinctOn([inventoryCounts.productId]).from(inventoryCounts).orderBy(inventoryCounts.productId,desc(inventoryCounts.createdAt),desc(inventoryCounts.id))]);
  const latest=new Map(counts.map(c=>[c.productId,c]));
  return products.map(p=>({...p,last:latest.get(p.id)??null}));
}
