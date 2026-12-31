import {expect,it} from "vitest";
import {realCatalog} from "@/content/catalog";
import {boxes,boxForId,suggestedBasis} from "@/features/costos/box-library";
import {dispatchWeights} from "@/features/costos/dispatch-basis";

it("cada producto del catálogo comercial tiene medidas positivas y una fuente",()=>{
  for(const p of realCatalog.products){
    const box=boxes[p.id];
    expect(box,p.id).toBeDefined();
    expect(box.dims.every(n=>Number.isSafeInteger(n)&&n>0&&n<=5000),p.id).toBe(true);
    expect(box.url,p.id).toMatch(/^https:\/\//);
  }
});
it("las cartas internas no se confunden con otros artículos y las estimaciones son visibles",()=>{
  expect(boxForId("interno-pikachu-rpa-9-5-test")?.via).toBeTruthy();
  expect(boxForId("interno-dado")).toBeUndefined();
  expect(boxForId("interno-brightness-of-hope-japanese-dragon-ball-test")?.dims).toEqual([143,74,71]);
});
it("un despacho mixto puede repartir por volumen sin inventar el valor de aduana",()=>{
  const rows=[{productId:"dragon-ball-fb01-ja",quantity:1},{productId:"one-piece-op-01-ja",quantity:2},{productId:"mega-dream-ex-caja",quantity:3}];
  const basis=suggestedBasis(rows,new Map(Object.entries(boxes)),true);
  expect(dispatchWeights(rows,{total:null,items:basis.items.map(i=>({...i,declared:null}))})).toEqual({volume:[140*70*70,2*142*85*72,3*139*74*43],taxes:null});
  expect(basis.total).toBeNull();
});