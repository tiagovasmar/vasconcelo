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
it("conteo privado, detecta stock desactualizado y no modifica existencias",async()=>{
  const db=await openTestDb();
  const product=(await inventory(db)).find(p=>p.id==="storm-caja")!;
  const row={id:randomUUID(),productId:product.id,location:"Estante A",counted:18,expected:product.stock};
  expect(await saveCount(db,{...row,expected:999999})).toBeNull();
  expect(await saveCount(db,row)).toMatchObject(row);
  expect(await saveCount(db,row)).toBeNull();
  expect((await inventory(db)).find(p=>p.id===product.id)).toMatchObject({stock:product.stock,last:row});
});
