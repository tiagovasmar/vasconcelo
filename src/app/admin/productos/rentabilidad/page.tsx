import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { profitProducts } from "@/features/admin/operations";
import { Prices } from "./prices";
export default async function Page(){
  await requireAdmin("/admin/productos/rentabilidad");
  const data=await profitProducts(getDb());
  return <Prices {...data}/>;
}
