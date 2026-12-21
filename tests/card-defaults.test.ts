import { parseStatementText } from "../src/features/contabilidad/card-parse";
import { it, expect } from "vitest";
import { cardDefaults } from "../src/features/contabilidad/card-defaults";

const purchase = { description: "", merchant: null, kind:"consumo" as const, suggestedCategory:null, amountMinor:7600, similarExpense:null };
it.each([["PAYPAL *TAO BAO","mercaderia"],["Ali Baba","envio"],["FedEx","impuestos"],["PAYPAL","general"],["Otro comercio","general"]])("clasifica %s", (merchant,category)=>{
  expect(cardDefaults({...purchase,merchant})).toEqual({business:"si",inCosts:true,category});
});
it("evita cargar un gasto que ya existe",()=>{
  expect(cardDefaults({...purchase,similarExpense:"Compra"}).inCosts).toBe(false);
});
it.each(["saldo_anterior","pago","devolucion"] as const)("excluye %s",kind=>{
  expect(cardDefaults({...purchase,kind})).toMatchObject({business:"no",inCosts:false});
});

it("conserva fecha, concepto literal e importe al pegar una fila corta",()=>{
  expect(parseStatementText("05/12/2026;PAYPAL*LOCAL;12.450,50")).toMatchObject([{occurredOn:"2026-12-05",description:"PAYPAL*LOCAL",amountMinor:1245050,currency:"ARS",doubts:[]}]);
  expect(parseStatementText("05/12/2026;TAOBAO;25,20;USD")[0]).toMatchObject({description:"TAOBAO",currency:"USD",amountMinor:2520});
});
