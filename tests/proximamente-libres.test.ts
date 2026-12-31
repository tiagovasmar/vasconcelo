import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, inquiryLines } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { assignStockSource, stockSources } from "@/features/importaciones/stock-sources";
import { assignOwnStock, createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { deletePurchase } from "@/features/importaciones/purchase-delete";
import { createImportCustomerSale, incomingProducts, saveDestination, setPublication } from "@/features/importaciones/service";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Corrección del dueño (09/12/2026): «Próximamente» solo muestra unidades que no son de nadie. PostgreSQL descartable y datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 10 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `proximamente-libres-${String(++n).padStart(8, "0")}`;

beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });

async function order(name: string, quantity: number) {
  const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines: [{ productId: CAJA, quantity }], idempotencyKey: key() }, actor, T);
  const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  return { id: reference, lineId: line.id };
}
async function purchase(quantity: number) {
  const { id } = await createPurchase(db, { supplier: "Agente China (prueba)", reference: `CN-${n}`, purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { id, itemId: item.id };
}

describe("«Próximamente» de la tienda: solo lo que no es de nadie", () => {
  it("prevende el despacho completo sin tocar lo que todavía no salió", async () => {
    const p = await purchase(5);
    await assignStockSource(db,{itemId:p.itemId,shipmentId:null,productId:CAJA,expected:0,free:5,target:5});
    const sh = await createDispatchFromLines(db,{label:"Stock en viaje",idempotencyKey:key(),lines:[{itemId:p.itemId,quantity:2,expectedPending:5}]},actor,T);
    const sell = (quantity:number, shipmentId:string|null, idempotencyKey=key()) => createImportCustomerSale(db,{
      purchaseId:p.id, customerContact:"Prueba tienda",kind:shipmentId?"sale":"reservation",stockSource:{productId:CAJA,shipmentId},
      items:[{itemId:p.itemId,quantity,unitPriceMinor:100000}],idempotencyKey},actor,T);
    await expect(sell(3,sh.id)).rejects.toThrow();
    const k=key();
    await sell(2,sh.id,k);
    await sell(2,sh.id,k);
    expect((await freeIncomingProducts(db)).get(CAJA)?.quantity).toBe(3);
    const row=(await stockSources(db)).find(r=>r.shipmentId===sh.id);
    expect(row?.presales).toMatchObject([{units:2}]);
    expect(row?.tracking).toMatchObject([{label:"Stock en viaje",units:2}]);
    await sell(3,null);
    expect((await freeIncomingProducts(db)).has(CAJA)).toBe(false);
    expect((await stockSources(db)).find(r=>r.shipmentId===null)?.presales).toMatchObject([{units:3,reservation:true}]);
  });

  it("selecciona por producto entre compras existentes y mantiene el despacho parcial", async () => {
    const a = await purchase(6);
    const b = await purchase(4);
    const sh = await createDispatchFromLines(db, { label: "Despacho mixto", idempotencyKey: key(), lines: [
      { itemId: b.itemId, quantity: 4, expectedPending: 4 },
    ] }, actor, T);
    const view = async () => (await stockSources(db)).filter(r => r.productId === CAJA);
    const set = (itemId: number, shipmentId: string | null, free: number, expected: number, target: number) =>
      assignStockSource(db, { itemId, shipmentId, productId: CAJA, expected, free, target });
    expect(await view()).toHaveLength(2);
    await set(a.itemId, null, 6, 0, 3);
    await expect(set(a.itemId, null, 6, 0, 3)).rejects.toMatchObject({ status: 409 });
    await expect(set(b.itemId, sh.id, 4, 0, 5)).rejects.toMatchObject({ status: 409 });
    await set(b.itemId, sh.id, 4, 0, 2);
    expect((await freeIncomingProducts(db)).get(CAJA)?.quantity).toBe(5);
    await set(b.itemId, sh.id, 2, 2, 0);
    expect((await view()).find(r => r.itemId === b.itemId)).toMatchObject({ shipmentId: sh.id, stock: 0, free: 4 });
    expect((await freeIncomingProducts(db)).get(CAJA)?.quantity).toBe(3);
    await set(a.itemId, null, 3, 3, 0);
    expect((await freeIncomingProducts(db)).has(CAJA)).toBe(false);
  });
  it("solo anuncia lo asignado a stock propio aunque todas las cajas se despachen juntas", async () => {
    const p = await purchase(6);
    const free = async () => (await freeIncomingProducts(db)).get(CAJA)?.quantity ?? 0;
    const set = (stock: number, expected: number) => assignOwnStock(db, { purchaseId: p.id, lines: [
      { itemId: p.itemId, productId: CAJA, stock, expected, expectedMax: 6 },
    ] });
    expect(await free()).toBe(0);
    await set(4, 0);
    expect(await free()).toBe(4);
    await set(0, 4);
    expect(await free()).toBe(0);
    await set(3, 0);
    await createDispatchFromLines(db, { label: "Compra mixta", idempotencyKey: key(), lines: [
      { itemId: p.itemId, quantity: 6, expectedPending: 6 },
    ] }, actor, T);
    expect(await free()).toBe(3);
  });

  it("las unidades sin asignar no se publican solas (11/12/2026): solo stock propio, aunque otro pedido pida el mismo producto", async () => {
    const free = async () => (await freeIncomingProducts(db as never)).get(CAJA)?.quantity ?? 0;
    // Compra de 18 cajas sin destino (pueden ser para mayoristas): no aparecen en la tienda, el panel sí las ve.
    const p = await purchase(18);
    expect(await free()).toBe(0);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(18);
    // El dueño destina 14 a stock propio (reventa): esas sí.
    const reventa = await saveDestination(db as never, { itemId: p.itemId, quantity: 14, destination: "reventa" });
    expect(await free()).toBe(14); // destinar a reventa las publica como «Próximamente» (como siempre)
    await setPublication(db as never, { allocationId: reventa.id, visibility: "privado" });
    expect(await free()).toBe(0); // si las pasa a privado, desaparecen
    await setPublication(db as never, { allocationId: reventa.id, visibility: "proximamente" });
    expect(await free()).toBe(14);
    // Pedidos que piden 15 con 3 vinculadas (de las 4 sin destino): las 12 que faltan no se descuentan de otro lote.
    const a = await order("Pide diez (prueba)", 10);
    await order("Pide cinco (prueba)", 5);
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.lineId, itemId: p.itemId, quantity: 3, idempotencyKey: key() }, actor, T);
    expect(await free()).toBe(14);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(15); // 14 marcadas + 1 sin destino
    // Otra compra destinada a reventa suma; eliminada, deja de contar.
    const extra = await purchase(4);
    await saveDestination(db as never, { itemId: extra.itemId, quantity: 4, destination: "reventa" });
    expect(await free()).toBe(18);
    await deletePurchase(db, { purchaseId: extra.id, mode: "eliminar" }, actor, T);
    expect(await free()).toBe(14);
  });
});

it("la llegada estimada no libera stock y se retira al vencer", async()=>{
  const {saveEta,dispatchDates}=await import("@/features/importaciones/dispatch-eta");
  const p=await purchase(2);
  await assignStockSource(db,{itemId:p.itemId,shipmentId:null,productId:CAJA,expected:0,free:2,target:2});
  const sh=await createDispatchFromLines(db,{label:"Llegada",idempotencyKey:key(),lines:[{itemId:p.itemId,quantity:2,expectedPending:2}]},actor,T);
  const input={id:sh.id,date:"2031-04-09",version:null};
  await saveEta(db,input,actor.email,T);
  await expect(saveEta(db,input,actor.email,T)).rejects.toThrow();
  expect((await dispatchDates(db)).find(r=>r.id===sh.id)?.date).toBe(input.date);
  const end=Date.parse("2031-04-09T23:59:59.999-03:00");
  expect((await freeIncomingProducts(db,CAJA,T)).get(CAJA)).toMatchObject({quantity:2,availableAt:end});
  expect((await freeIncomingProducts(db,CAJA,end+1)).get(CAJA)).toMatchObject({quantity:2,availableAt:null});
});
