import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { listCustomers } from "@/features/customers/service";
import { QuoteEditor } from "./editor";

export default async function Page({searchParams}:{searchParams:Promise<{producto?:string;cliente?:string}>}) {
  await requireAdmin("/admin/ventas/presupuesto");
  const params=await searchParams;
  const db=getDb();
  const [{products},customers]=await Promise.all([adminProducts(db),listCustomers(db)]);
  return <QuoteEditor products={products} customers={customers.map(c=>({id:c.id,name:c.name}))} initial={params.producto} customer={params.cliente}/>;
}
