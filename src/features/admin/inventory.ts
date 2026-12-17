import { z } from "zod";
import { desc } from "drizzle-orm";
import { inventoryCounts } from "@/db/schema";
import type { Db } from "@/db/client";
import { adminProducts } from "./operations";

export const countInput=z.object({ id:z.uuid(), productId:z.string().min(1).max(180), counted:z.number().int().min(0).max(1000000),
  expected:z.number().int().nullable(), location:z.string().trim().max(100) }).strict();
export async function saveCount(db:Db,input:z.infer<typeof countInput>) {
  const {products}=await adminProducts(db);
  const product=products.find(p=>p.id===input.productId);
  if (!product || product.stock!==input.expected) return null;
  const [saved]=await db.insert(inventoryCounts).values({...input,createdAt:Date.now()}).onConflictDoNothing().returning();
  return saved??null;
}
export async function inventory(db:Db){
  const [{products},counts]=await Promise.all([adminProducts(db),db.selectDistinctOn([inventoryCounts.productId]).from(inventoryCounts).orderBy(inventoryCounts.productId,desc(inventoryCounts.createdAt),desc(inventoryCounts.id))]);
  const latest=new Map(counts.map(c=>[c.productId,c]));
  return products.map(p=>({...p,last:latest.get(p.id)??null}));
}
