import { expect, it } from "vitest";
import { costExpenses } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { normalizePhotos, photoMinor, type PhotoOutput } from "@/features/importaciones/fotos";
import { savedTaobaoRate, taobaoFee } from "@/lib/taobao-fee";
import { openTestDb } from "./helpers/pg";

const output: PhotoOutput = {
  supplier:"tiendas", currency:"RMB", taobao:true, date:"2026-12-17", warnings:[], feeIncluded:false,
  references:["1234567890123456789"], merchandise:"5215.00",
  lines: [[2,84.5],[2,180],[10,88],[2,139],[1,1189],[1,192.34],[1,749],[3,105.89],[3,360]].map(([quantity,price],i)=>({
    name:"Producto "+i,original:"原"+i,unitPrice:String(price),quantity,uncertain:false,reference:"1234567890123456789",
  })),
};

it("conserva los descuentos y el número largo, y avisa por un centavo",()=>{
  const r=normalizePhotos(output);
  expect(r.reference).toBe(output.references[0]);
  expect(r.lines.reduce((n,l)=>n+l.quantity!,0)).toBe(25);
  expect(r.sum).toBe(521501);
  expect(r.warnings).toHaveLength(1);
  expect(taobaoFee(r.sum,300)).toBe(15645);
  expect(photoMinor("1,234.56")).toBeNull();
  expect(photoMinor("84,50")).toBe(8450);
});

it("señala repetidos, importes ilegibles y comisión ya incluida",()=>{
  const l=output.lines[0];
  const r=normalizePhotos({...output,feeIncluded:true,date:"2026-02-30",lines:[l,l,{...l,reference:"otra"},{...l,unitPrice:null,quantity:1.5}]});
  expect(r.lines.map(x=>x.uncertain)).toEqual([false,true,false,true]);
  expect(r.date).toBeNull();
  expect(r.lines[3].quantity).toBeNull();
  expect(r.warnings.join(" ")).toContain("incluida");
});

it("guarda una comisión por valor, recalcula al editar y permite sustituirla por el pago real",async()=>{
  const db=await openTestDb();
  const actor={id:"admin",email:"admin@example.test"};
  const now=Date.now();
  const body={supplier:"Taobao",currency:"RMB",rateToArs10k:2000000,rmbPerUsd10k:70000,usdToArs10k:14000000,
    purchasedAt:now,items:[{productId:"storm-caja",quantity:2,unitPriceOriginalMinor:8450}],taobaoBps:300,idempotencyKey:"compra-fotos-taobao-001"};
  const {id}=await createPurchase(db,body,actor,now,{managedImport:true});
  const expenses=()=>db.select().from(costExpenses);
  const [fee]=await expenses();
  expect(fee).toMatchObject({kind:"comisiones_compra",currency:"RMB",amountOriginalMinor:507,amountMinor:101400,certainty:"estimado",allocation:"valor"});
  expect(savedTaobaoRate(fee.description)).toBe("3");
  const options={managedImport:true,editId:id};
  await createPurchase(db,{...body,taobaoBps:250,feeConfirmed:true},actor,now,options);
  expect(await expenses()).toMatchObject([{amountOriginalMinor:423,certainty:"definitivo"}]);
  await expect(createPurchase(db,{...body,paidUsdMinor:2500},actor,now,options)).rejects.toMatchObject({code:"invalid_input"});
  await createPurchase(db,{...body,taobaoBps:null,paidUsdMinor:2500},actor,now,options);
  expect(await expenses()).toMatchObject([{kind:"comisiones_compra",currency:"ARS",amountMinor:120400}]);
});
