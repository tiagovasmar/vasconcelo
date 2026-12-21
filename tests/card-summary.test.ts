import { it, expect } from "vitest";
import { cycleSpend } from "../src/features/contabilidad/card-summary";

const c={currency:"ARS" as const,amountMinor:12000,kind:"consumo",state:"solo_tarjeta",personal:false,expenseId:null};
it("cuenta cada cargo una vez y excluye personales, descartados, pagos y saldo anterior",()=>{
  expect(cycleSpend([c,{...c,expenseId:"x"},{...c,kind:"devolucion",amountMinor:-500},{...c,personal:true},{...c,state:"descartada"},{...c,kind:"pago"},{...c,kind:"saldo_anterior"}],[{id:"x",amountMinor:12000,amountUsdMinor:null}],null)).toMatchObject({ars:23500,linked:12000,unlinked:11500});
});
it("prorratea cuotas en USD con su costo histórico y convierte solo las pendientes al cambio actual",()=>{
  const usd={...c,currency:"USD" as const,amountMinor:100};
  expect(cycleSpend([{...usd,expenseId:"x"},{...usd,expenseId:"x"},usd],[{id:"x",amountMinor:300000,amountUsdMinor:300}],15000000)).toMatchObject({usd:300,linked:200000,unlinked:150000,estimated:true});
});
it("mantiene ambas monedas si falta cambio",()=>{
  expect(cycleSpend([c,{...c,currency:"USD"}],[],null)).toMatchObject({ars:12000,usd:12000,missingRate:true});
});