import {describe,it,expect} from "vitest";
import { limits, inventory, daysIdle, groupInventory, realized } from "@/features/costos/insights";
import type {ProfitRow} from "@/features/costos/profit";
import type {ProfitRow as Sale} from "@/features/costos/service";

const row = (changes:Partial<ProfitRow>={})=>({stock:2,price:{usd:10000,ars:10000000},cost:{usd:6000,ars:6000000},group:"Pokémon",collection:"SV",basis:"manual",missing:[],...changes} as ProfitRow);
describe("Herramientas de rentabilidad",()=>{
  it("redondea el piso hacia arriba y el descuento hacia abajo",()=>{
    expect(limits(21150.62,21000,20)).toEqual({floor:21151,target:26439,discount:null});
    expect(limits(6000,10000,20)?.discount).toBe(25);
    expect(limits(6001,10000,20)?.discount).toBe(24.98);
    expect(limits(null,10000,20)).toBeNull();
  });
  it("liquida stock disponible sin sumar lo que está en camino",()=>{
    const rows=[row(),row({incoming:true}),row({stock:0})];
    expect(inventory(rows,50)).toMatchObject({units:2,partial:2,sales:10000,cost:12000,losses:2,profit:-2000,margin:-20});
    expect(inventory([row({cost:null})])).toMatchObject({profit:null,uncosted:2,sales:20000,knownMargin:null});
    expect(inventory(rows,100).margin).toBeNull();
  });
  it("pondera por facturación y no promedia porcentajes",()=>{
    const rows=[row(),row({stock:1,price:{usd:40000,ars:40000000},collection:"Otra"})];
    expect(groupInventory(rows,"group")[0]).toMatchObject({units:3,sales:60000,profit:42000,margin:70});
    expect(groupInventory(rows,"collection")).toHaveLength(2);
  });
  it("reinicia los días desde la reposición o venta más reciente",()=>{
    expect(daysIdle("2026-12-31","2026-12-01","2026-10-01")).toBe(30);
    expect(daysIdle("2026-12-31","2026-10-01","2026-12-21")).toBe(10);
    expect(daysIdle("2026-12-31")).toBeNull();
  });
  it("no vuelve a restar comisiones o descuentos y separa pendientes",()=>{
    const sale={day:"2026-12-31",kind:"venta",channel:"minorista",profitMinor:3000,costMinor:5000,commissionMinor:1000,discountMinor:1000,outstandingMinor:0,collectedMinor:9000} as Sale;
    expect(realized([sale,{...sale,costPending:true},{...sale,outstandingMinor:500},{...sale,kind:"perdida"}])).toEqual([{month:"2026-12",channel:"minorista",count:1,pending:2,sales:9000,discounts:1000,profit:3000}]);
  });
});