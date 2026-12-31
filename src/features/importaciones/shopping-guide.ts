import { and, eq, inArray, sql } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { costPurchases, costPurchaseItems, importAllocations } from "@/db/schema";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { loadGalleries, parseGallery } from "@/features/catalog/overrides";
import { calendarDaysBetween } from "@/features/pedidos/estado-mayorista";
import { loadBuyLinks } from "./buy-links";
import type { ShoppingOrder } from "./shopping-list";

type History = { productId:string; purchaseId:string; supplier:string; at:number; number:number; lineId:number|null };
export function supplierHistory(history:History[]) {
  const products = new Map<string,Map<string,{name:string; ids:Set<string>; last:number; number:number}>>();
  for (const row of history) {
    const name = row.supplier.trim().replace(/\s+/g," ");
    if (!name) continue;
    const key = name.toLowerCase();
    const suppliers = products.get(row.productId) ?? new Map<string,{name:string; ids:Set<string>; last:number; number:number}>();
    products.set(row.productId,suppliers);
    const entry = suppliers.get(key) ?? {name,ids:new Set<string>(),last:row.at,number:row.number};
    entry.ids.add(row.purchaseId);
    if (row.at > entry.last || (row.at === entry.last && row.number > entry.number)) {
      entry.name = name;
      entry.last = row.at;
      entry.number = row.number;
    }
    suppliers.set(key,entry);
  }
  return new Map([...products].map(([id,suppliers])=>[id,[...suppliers.values()]
    .sort((a,b)=>b.ids.size-a.ids.size || b.last-a.last || b.number-a.number)[0].name]));
}

export function orderAge(o:ShoppingOrder, lineDates:Map<number,number>, purchaseDates:Map<string,number>, now:number) {
  let last = o.createdAt;
  for (const line of o.lines) {
    last = Math.max(last,lineDates.get(line.lineId) ?? 0);
    for (const ref of line.inPurchaseRefs) last = Math.max(last,purchaseDates.get(ref.purchaseId) ?? 0);
  }
  return calendarDaysBetween(last,now);
}

export const languageGroup = (lang?:string) => lang==="ja" ? 0 : lang==="zh" || lang==="zh-TW" ? 1 : 2;

export async function shoppingGuide(db:Db, orders:ShoppingOrder[], now=Date.now()) {
  const ids = [...new Set(orders.flatMap(o=>o.lines.map(l=>l.productId)))];
  const [history,galleries,links] = await Promise.all([
    db.select({productId:costPurchaseItems.productId,purchaseId:costPurchases.id,supplier:costPurchases.supplier,
      at:costPurchases.purchasedAt,number:costPurchases.number,lineId:importAllocations.orderLineId})
      .from(costPurchaseItems).innerJoin(costPurchases,eq(costPurchases.id,costPurchaseItems.purchaseId))
      .leftJoin(importAllocations,and(eq(importAllocations.itemId,costPurchaseItems.id),sql`${importAllocations.quantity} > 0`))
      .where(and(inArray(costPurchaseItems.productId,ids),recordArchiveFilter("purchase",sql`${costPurchases.id}`))),
    loadGalleries(db),
    loadBuyLinks(db,ids),
  ]);
  const purchaseDates = new Map(history.map(r=>[r.purchaseId,r.at]));
  const lineDates = new Map<number,number>();
  for (const r of history) if (r.lineId !== null) lineDates.set(r.lineId,Math.max(lineDates.get(r.lineId) ?? 0,r.at));
  const ages = new Map(orders.map(o=>[o.inquiryId,orderAge(o,lineDates,purchaseDates,now)]));
  const suppliers = supplierHistory(history);
  const catalogById = new Map(catalog.products.map(p=>[p.id,p]));
  const details = new Map(ids.map(id=>{
    const product = catalogById.get(id);
    const photos = parseGallery(galleries.get(id)) ?? product?.images;
    return [id,{photo:photos?.[0]?.src,language:product?.language,group:languageGroup(product?.language),supplier:suppliers.get(id),link:links.get(id)}];
  }));
  return { ages, details };
}
