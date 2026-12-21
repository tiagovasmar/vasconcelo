import { listMovements } from "@/features/sales/service";
import { expect, it } from "vitest";
import { quote } from "@/features/admin/quote";
import { inventory, saveCount } from "@/features/admin/inventory";
import { openTestDb } from "./helpers/pg";
import { randomUUID } from "node:crypto";

it("presupuesto con descuento y envío, sin asumir precios vacíos",()=>{
  const line={title:"Caja de prueba",quantity:3,unit:1250};
  const result=quote([line],"USD","Prueba",1000,500)!;
  expect(result.total).toBe(3875);
  expect(result.text).toContain("vasconcelotiagousd");
  expect(result.text).toContain("vasconcelotiago\n");
  expect(result.text).toContain("Tiago Vasconcelo Marostica");
  expect(quote([{...line,unit:NaN}],"ARS","",0,0)).toBeNull();
  expect(quote([line],"ARS","",10001,0)).toBeNull();
});
it("control físico ajusta stock, evita duplicados y rechaza conteos desactualizados",async()=>{
  const actor={id:randomUUID(),email:"owner@example.com"};
  const db=await openTestDb();
  const product=(await inventory(db)).find(p=>p.id==="storm-caja")!;
  const row={id:randomUUID(),productId:product.id,location:"Estante A",counted:18,expected:product.stock};
  expect(await saveCount(db,{...row,expected:999999},actor)).toBeNull();
  expect(await saveCount(db,row,actor)).toMatchObject(row);
  expect(await saveCount(db,row,actor)).toBeNull();
  expect((await inventory(db)).find(p=>p.id===product.id)).toMatchObject({stock:18,last:row});
  expect(await saveCount(db,{...row,id:randomUUID(),expected:18},actor)).toBeTruthy();
  const zero={...row,id:randomUUID(),expected:18,counted:0};
  expect(await saveCount(db,zero,actor)).toBeTruthy();
  expect(await saveCount(db,{...zero,id:randomUUID(),counted:6},actor)).toBeNull();
  expect((await inventory(db)).find(p=>p.id===product.id)).toMatchObject({stock:0,last:zero});
  const moves=await listMovements(db,{productId:product.id});
  expect(moves).toHaveLength(2);
  expect(moves[0]).toMatchObject({kind:"ajuste",stockBefore:18,stockAfter:0,userId:actor.id});
});
