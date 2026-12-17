import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { inventory } from "@/features/admin/inventory";
import { Counts } from "./counts";

export default async function Page(){
  await requireAdmin("/admin/productos/control");
  const rows=await inventory(getDb());
  return <Counts initial={rows}/>;
}
