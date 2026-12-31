import { expect, it } from "vitest";
import {activeGroup,groupActiveOrders} from "@/features/pedidos/grupos-activos";
import {NO_LOGISTICS} from "@/features/pedidos/estado-mayorista";

const order={deliveredAt:null,preparedAt:null,logistics:NO_LOGISTICS};
const line={id:1,quantity:5,bought:5,fromStock:false};
const shipment={leg:"argentina" as const,status:"en_transito",transitAt:1,lines:[{lineId:1,title:"Caja",quantity:5}]};
it("prioriza faltantes aunque el resto ya esté en tránsito",()=>{
  const partial={...shipment,lines:[{lineId:1,title:"Caja",quantity:4}]};
  expect(activeGroup(order,[{...line,bought:4}],[partial],0)).toBe("sin_pedir");
  expect(activeGroup(order,[line],[partial],0)).toBe("sin_despachar");
  expect(activeGroup(order,[line],[shipment],0)).toBe("en_camino");
  expect(activeGroup(order,[line],[{...shipment,status:"recibido_argentina"}],0)).toBe("preparar");
});
it("separa entregas y cobros aunque haya una guía vieja",()=>{
  expect(activeGroup({...order,deliveredAt:1},[line],[shipment],5)).toBe("cobrar");
  expect(activeGroup({...order,preparedAt:1},[line],[shipment],0)).toBe("entregar");
  expect(activeGroup(order,[{...line,fromStock:true}],[],0)).toBe("preparar");
});
it("separa el paso por Miami y la revisión en Argentina",()=>{
  const miami={...shipment,leg:"miami" as const,status:"enviado_proveedor"};
  expect(activeGroup(order,[line],[miami],0)).toBe("a_miami");
  expect(activeGroup(order,[line],[{...miami,status:"recibido_origen"}],0)).toBe("sin_despachar");
  expect(activeGroup(order,[line],[miami,{...shipment,status:"pendiente_revision"}],0)).toBe("revision");
});
it("agrupa una sola vez, primero pendientes de compra y despacho, luego por antigüedad",()=>{
  const rows=["en_camino","sin_despachar","sin_pedir","sin_pedir"] as const;
  const groups=groupActiveOrders(rows.map((key,i)=>({key,reference:String(i),createdAt:4-i})),r=>r.key);
  expect(groups.flatMap(g=>g.rows.map(r=>r.reference))).toEqual(["3","2","1","0"]);
});