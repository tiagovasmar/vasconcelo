import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { countInput, saveCount } from "@/features/admin/inventory";
import { adminFromRequest } from "@/server/admin";
import { json, readJson, sameOrigin, rateLimited } from "@/server/http";
export async function POST(req:Request) {
  if(!sameOrigin(req)) return json({},403);
  const admin=await adminFromRequest(req);
  if(!("user" in admin)) return json({},admin.status);
  if(await rateLimited(req,"conteo-fisico",120,60)) return json({},429);
  const data=countInput.safeParse(await readJson(req,2000).catch(()=>null));
  if(!data.success) return json({},400);
  const saved=await saveCount(getDb(),data.data,admin.user);
  if (saved) revalidatePath("/", "layout");
  return saved?json(saved):json({},409);
}
