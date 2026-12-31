import {eq,sql} from "drizzle-orm";
import type {Db} from "@/db/client";
import {adminSettings,shipments} from "@/db/schema";
import {lockKey} from "@/db/lock";
import {SaleError} from "@/features/sales/errors";
import {z} from "zod";

export async function dispatchDates(db: Db) {
  const rows=await db.select({id:shipments.id,label:shipments.label,leg:shipments.leg,date:adminSettings.value,version:adminSettings.updatedAt})
    .from(shipments).leftJoin(adminSettings,sql`${adminSettings.key} = 'dispatch_eta:' || ${shipments.id}`)
    .where(sql`${shipments.status} <> 'recibido_argentina' and not (${shipments.leg}='miami' and ${shipments.status}='recibido_origen')`)
    .orderBy(shipments.createdAt);
  return rows.map(r=>({...r,date:r.date?new Date(Number(r.date)-10800000).toISOString().slice(0,10):""}));
}

export async function saveEta(db: Db,body:unknown,email:string,now=Date.now()){
  const parsed=z.object({id:z.string().min(1),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),version:z.number().int().nullable()}).safeParse(body);
  if(!parsed.success) throw new SaleError(400,"invalid_input","Elegí una fecha válida.");
  const {id,date,version}=parsed.data;
  const start=Date.parse(date+"T00:00:00-03:00");
  const end=start+86400000-1;
  if(!Number.isFinite(start)||new Date(start).toISOString().slice(0,10)!==date||end<now)
    throw new SaleError(400,"invalid_input","Elegí hoy o una fecha futura.");
  return db.transaction(async tx=>{
    await lockKey(tx,"shipment:"+id);
    const [sh]=await tx.select().from(shipments).where(eq(shipments.id,id));
    const key="dispatch_eta:"+id;
    const [prev]=await tx.select().from(adminSettings).where(eq(adminSettings.key,key));
    if(!sh||sh.status==="recibido_argentina"||(sh.leg==="miami"&&sh.status==="recibido_origen")||(prev?.updatedAt??null)!==version)
      throw new SaleError(409,"stale","El despacho cambió. Actualizá la página.");
    const values={value:String(end),updatedByEmail:email,updatedAt:Math.max(now,(version??0)+1)};
    await tx.insert(adminSettings).values({key,...values}).onConflictDoUpdate({target:adminSettings.key,set:values});
    return {ok:true};
  });
}
