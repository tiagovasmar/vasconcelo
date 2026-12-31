import {expect,it,onTestFinished} from "vitest";
import { catalog } from "@/content/catalog";
import { saveBuyLink } from "@/features/importaciones/buy-links";
import { createPurchase } from "@/features/costos/service";
import { languageGroup, orderAge, shoppingGuide, supplierHistory } from "@/features/importaciones/shopping-guide";
import { shoppingListOrders, type ShoppingOrder } from "@/features/importaciones/shopping-list";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { openTestDb } from "./helpers/pg";

it("separa los dos idiomas chinos después del japonés y conserva los demás",()=>{
  expect(["ja","zh","zh-TW","en","es",undefined].map(languageGroup)).toEqual([0,1,1,2,2,2]);
});
it("cuenta una vez por compra y desempata por fecha",()=>{
  const buy=(supplier:string,n:number)=>({productId:"fb11",purchaseId:String(n),number:n,at:n,supplier,lineId:n});
  const a=buy("Samurai",1), b=buy("Alterno",2);
  expect(supplierHistory([a,{...a,lineId:3},b]).get("fb11")).toBe("Alterno");
  expect(supplierHistory([a,b,buy(" SAMURAI ",3),buy("Alterno",4),buy("samurai",5)]).get("fb11")).toBe("samurai");
  expect(supplierHistory([]).get("otro")).toBeUndefined();
});
it("cuenta días de Argentina y reinicia el plazo con la última compra asignada o sugerida",()=>{
  const now=Date.UTC(2026,11,31,12), day=86400000;
  const order={createdAt:now-8*day,lines:[{lineId:1,inPurchaseRefs:[{purchaseId:"a",quantity:1}]}]} as ShoppingOrder;
  expect(orderAge(order,new Map(),new Map(),now)).toBe(8);
  expect(orderAge(order,new Map([[1,now-7*day]]),new Map(),now)).toBe(7);
  expect(orderAge(order,new Map(),new Map([["a",now-day]]),now)).toBe(1);
});
it("con la base: idioma, foto, proveedor habitual y antigüedad de cada pedido; comprar otra cosa no lo trae de vuelta",async()=>{
  const db=await openTestDb({max:5}), actor={id:"admin",email:"admin@example.test"}, day=86400000, now=Date.now();
  // El catálogo de prueba no tiene productos chinos: se cambia el idioma de uno solo durante esta prueba.
  const ja="storm-caja", zh="storm-sobre", chino=catalog.products.find(p=>p.id===zh)!, original=chino.language;
  chino.language="zh";
  onTestFinished(()=>{ chino.language=original; });
  let n=0;
  const key=()=>`lista-guia-${String(++n).padStart(8,"0")}`;
  const order=async(productId:string,daysAgo:number)=>(await createManualWholesaleOrder(db,{contactName:"Prueba",amountUsdMinor:20_000,rateMinor:150_000,note:null,
    lines:[{productId,quantity:2}],idempotencyKey:key()},actor,now-daysAgo*day)).reference;
  const buy=(supplier:string,productId:string,daysAgo:number,suggestions?:Array<{productId:string;orderLineId:number;quantity:number}>)=>createPurchase(db,{supplier,reference:key(),
    purchasedAt:now-daysAgo*day,currency:"ARS",idempotencyKey:key(),items:[{productId,quantity:2,unitPriceOriginalMinor:1_000_000}],expenses:[],suggestions},actor,now-daysAgo*day,{managedImport:true});
  const viejo=await order(ja,20), nuevo=await order(zh,2);
  await buy("Samurai",ja,40); await buy("Samurai",ja,30); await buy("Otro",ja,3);
  await saveBuyLink(db,{productId:ja,link:"https://item.taobao.com/item.htm?id=1"},actor.email);
  const orders=await shoppingListOrders(db);
  const {ages,details}=await shoppingGuide(db,orders,now);
  expect([ages.get(viejo),ages.get(nuevo)]).toEqual([20,2]);
  expect(details.get(ja)).toMatchObject({group:0,supplier:"Samurai",link:"https://item.taobao.com/item.htm?id=1",photo:expect.any(String)});
  expect(details.get(zh)).toMatchObject({group:1,supplier:undefined,link:undefined,photo:expect.any(String)});
  // Sin pedidos no falla.
  expect((await shoppingGuide(db,[],now)).details.size).toBe(0);
});
