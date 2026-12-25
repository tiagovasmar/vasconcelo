import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { appliedCosts, costPurchaseItems, importParcels, inquiryLines, orderEvents, orderTracks, productOverrides, shipments, stockMovements } from "@/db/schema";
import { setRecordArchived } from "@/features/admin/record-archives";
import { createPurchase, profitReport } from "@/features/costos/service";
import { saveProductCost } from "@/features/costos/product-costs";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { closeCountIfReviewed, confirmArrival, correctDispatch, dispatchExtras, pendingCounts, receiveAfterTaxes } from "@/features/importaciones/ingreso-stock";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { shoppingListOrders } from "@/features/importaciones/shopping-list";
import { fixOrderLines, orderLineLimits } from "@/features/pedidos/correcciones";
import { recordWholesalePartialDelivery } from "@/features/pedidos/entrega-mayorista";
import { updateShipmentCosts, updateShipmentStatus } from "@/features/pedidos/envios";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { senaFor } from "@/features/pedidos/etapas";
import { confirmPayment } from "@/features/pedidos/pagos";
import { cancelOrder, lineProgress } from "@/features/pedidos/service";
import { addWholesaleProducts, stockAdditionBlock } from "@/features/pedidos/wholesale-additions";
import { wholesaleLineOrderStatus } from "@/features/pedidos/wholesale-line-checks";
import { moveStock, registerSale } from "@/features/sales/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Stock propio dentro de un pedido mayorista e ingreso al stock al pagar los impuestos (25/12/2026). Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
const T = Date.now() - 20 * DAY;
let db: TestDb;
let n = 0;
const key = () => `stock-may-${String(++n).padStart(10, "0")}`;
beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });
async function code(p: Promise<unknown>) { try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); } }
const track = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0];
const lines = (id: string) => db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id)).orderBy(inquiryLines.id);
const stock = async (id: string) => (await db.select().from(productOverrides).where(eq(productOverrides.productId, id)))[0]?.stockQuantity ?? null;
const setStock = (id: string, quantity: number) => moveStock(db, { kind: "ajuste", productId: id, newQuantity: quantity, reason: "Conteo de prueba", idempotencyKey: key() }, actor, T);
const order = async () => (await createManualWholesaleOrder(db, { contactName: "Cliente prueba", amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines: [{ productId: CAJA, quantity: 5 }], idempotencyKey: key() }, actor, T)).reference;
const add = async (id: string, quantity: number, productId = SOBRE) => ({ source: "stock", lines: [{ productId, quantity, unitUsdMinor: 500 }], reason: "Sumó de stock", occurredAt: T, expectedVersion: (await track(id)).updatedAt, idempotencyKey: key() });

describe("productos del stock propio en un pedido mayorista", () => {
  it("descuenta el stock una sola vez, suma al total y queda listo para entregar, sin entrar en la lista de compra", async () => {
    await setStock(SOBRE, 10);
    const id = await order();
    const body = await add(id, 4);
    expect(await addWholesaleProducts(db, id, body, actor, T)).toMatchObject({ replayed: false, addedUsdMinor: 2_000 });
    expect(await addWholesaleProducts(db, id, body, actor, T)).toMatchObject({ replayed: true });
    expect(await stock(SOBRE)).toBe(6);
    expect((await track(id)).agreedUsdMinor).toBe(22_000);
    const line = (await lines(id)).find((l) => l.productId === SOBRE)!;
    expect((await lineProgress(db, id)).find((l) => l.lineId === line.id)).toMatchObject({ arrived: 4, deliverable: 4, notShipped: 0 });
    expect((await wholesaleLineOrderStatus(db, [{ id: line.id, quantity: 4 }])).get(line.id)).toMatchObject({ state: "comprado", fromStock: true });
    expect((await shoppingListOrders(db, [id]))[0].lines.map((l) => l.productId)).toEqual([CAJA]);
    const [move] = await db.select().from(stockMovements).where(and(eq(stockMovements.productId, SOBRE), eq(stockMovements.delta, -4)));
    expect(move.reason).toContain(id);
  });

  it("sin stock suficiente no guarda nada; dos pedidos a la vez no venden la misma unidad", async () => {
    await setStock(SOBRE, 3);
    const [a, b] = [await order(), await order()];
    expect(await code(addWholesaleProducts(db, a, await add(a, 4), actor, T))).toBe("insufficient_stock");
    expect(await lines(a)).toHaveLength(1);
    expect((await track(a)).agreedUsdMinor).toBe(20_000);
    const bodies = [await add(a, 2), await add(b, 2)];
    const results = await Promise.all([code(addWholesaleProducts(db, a, bodies[0], actor, T)), code(addWholesaleProducts(db, b, bodies[1], actor, T))]);
    expect(results.sort()).toEqual(["insufficient_stock", "ok"]);
    expect(await stock(SOBRE)).toBe(1);
  });

  it("corregir la cantidad o quitarlo mueve la diferencia; un encargo corregido no toca el stock", async () => {
    await setStock(SOBRE, 10); await setStock(CAJA, 7);
    await saveProductCost(db, { productId: SOBRE, currency: "USD", amountMinor: 200, version: 0 }, actor.email).catch(() => undefined);
    const id = await order();
    await addWholesaleProducts(db, id, await add(id, 4), actor, T);
    const line = (await lines(id)).find((l) => l.productId === SOBRE)!;
    const caja = (await lines(id)).find((l) => l.productId === CAJA)!;
    const fix = async (lineId: number, quantity: number) => fixOrderLines(db, id, { version: (await track(id)).updatedAt, reason: "Corrección", total: { mode: "mantener" }, idempotencyKey: key(), lines: [{ lineId, quantity }] }, actor, T + DAY);
    await fix(line.id, 6); expect(await stock(SOBRE)).toBe(4);
    expect(await code(fix(line.id, 11))).toBe("insufficient_stock");
    await fix(caja.id, 3); expect(await stock(CAJA)).toBe(7);
    expect((await orderLineLimits(db, [line.id])).get(line.id)).toMatchObject({ min: 0, removable: true });
    await fix(line.id, 0); expect(await stock(SOBRE)).toBe(10);
    expect(await db.select().from(appliedCosts).where(eq(appliedCosts.refId, line.id))).toHaveLength(0);
  });

  it("cancelar devuelve una vez lo no entregado; no se elimina ni se registra otra venta mientras el stock esté descontado", async () => {
    await setStock(SOBRE, 10);
    const id = await order();
    await addWholesaleProducts(db, id, await add(id, 4), actor, T);
    const line = (await lines(id)).find((l) => l.productId === SOBRE)!;
    await recordWholesalePartialDelivery(db, id, { lines: [{ lineId: line.id, quantity: 1 }], deliveredAt: T + DAY, idempotencyKey: key() }, actor, T + DAY);
    expect(await code(setRecordArchived(db, { kind: "wholesale", recordId: id, archived: true }, actor))).toBe("order_rule");
    expect(await code(registerSale(db, { items: [{ productId: SOBRE, quantity: 1, unitPriceMinor: 100_000, discountMinor: 0 }], paymentMethod: "efectivo", inquiryId: id, idempotencyKey: key() }, actor))).toBe("order_rule");
    const body = { reason: "Se arrepintió", idempotencyKey: key() };
    await cancelOrder(db, id, body, actor, T + 2 * DAY);
    await cancelOrder(db, id, body, actor, T + 2 * DAY);
    expect(await stock(SOBRE)).toBe(9);
    expect(await stockAdditionBlock(db, id)).toContain("cancelado");
    expect(await code(setRecordArchived(db, { kind: "wholesale", recordId: id, archived: true }, actor))).toBe("ok");
  });

  it("el costo del stock entra en el resultado del pedido; si falta, queda pendiente y no en cero", async () => {
    await setStock(SOBRE, 10);
    const id = await order();
    await addWholesaleProducts(db, id, await add(id, 4), actor, T);
    const row = async () => (await profitReport(db, {}, "mayorista")).rows.find((r) => r.ref === id)!;
    expect(await row()).toMatchObject({ costMinor: null, costPending: true });
    const line = (await lines(id)).find((l) => l.productId === SOBRE)!;
    await db.insert(appliedCosts).values({ refKind: "order_line", refId: line.id, unitCostMinor: 300_000, basis: "manual", createdAt: T });
    // USD 200 × 1.500 por lo encargado sigue sin costo: el resultado es preliminar.
    expect(await row()).toMatchObject({ costMinor: 1_200_000, costPending: true });
  });
});

describe("impuestos pagados → stock disponible, y corrección al llegar", () => {
  async function dispatch(assign = 2) {
    const id = await order();
    await setStock(CAJA, 0);
    const t = await track(id);
    await confirmPayment(db, id, { kind: "sena", method: "transferencia", amountMinor: senaFor(t.agreedMinor, "mayorista", t.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T + 2);
    const { id: purchaseId } = await createPurchase(db, { supplier: "Agente (prueba)", reference: "CN-1", purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
      items: [{ productId: CAJA, quantity: 6, unitPriceOriginalMinor: 10_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId));
    if (assign) await assignPurchaseUnits(db, { inquiryId: id, orderLineId: (await lines(id))[0].id, itemId: item.id, quantity: assign, idempotencyKey: key() }, actor, T);
    const sh = await createDispatchFromLines(db, { label: "China → Argentina (prueba)", idempotencyKey: key(), lines: [{ itemId: item.id, quantity: 6, expectedPending: 6 }], leg: "argentina" }, actor, T + DAY);
    await updateShipmentStatus(db, sh.id, { status: "en_transito", occurredAt: T + DAY, idempotencyKey: key() }, actor, T + DAY);
    return { order: id, id: sh.id };
  }
  const parcels = (id: string) => db.select().from(importParcels).where(eq(importParcels.shipmentId, id)).orderBy(importParcels.id);
  const pay = async (id: string, customsMinor: number | null, toStock = true) => {
    await updateShipmentCosts(db, id, { freightMinor: 100_000, customsMinor });
    return receiveAfterTaxes(db, id, { toStock, idempotencyKey: key() }, actor);
  };

  it("solo pasa al stock con impuestos cargados y la casilla marcada; lo del cliente queda para su pedido y no se repite", async () => {
    const d = await dispatch();
    expect(await pay(d.id, null)).toEqual({ received: 0 });
    expect(await pay(d.id, 0)).toEqual({ received: 0 });
    expect(await pay(d.id, 50_000, false)).toEqual({ received: 0 });
    expect(await stock(CAJA)).toBe(0);
    expect(await pay(d.id, 50_000)).toEqual({ received: 6 });
    expect(await stock(CAJA)).toBe(4);
    expect((await db.select().from(shipments).where(eq(shipments.id, d.id)))[0].status).toBe("recibido_argentina");
    expect((await lineProgress(db, d.order))[0]).toMatchObject({ arrived: 2 });
    expect(await pay(d.id, 60_000)).toEqual({ received: 0 });
    expect(await stock(CAJA)).toBe(4);
  });

  it("corrige faltantes, dañadas y sobrantes con el total final, sin repetir y sin stock negativo", async () => {
    const d = await dispatch(0);
    await setStock(SOBRE, 0);
    await pay(d.id, 50_000);
    expect(await stock(CAJA)).toBe(6);
    const [p] = await parcels(d.id);
    const body = { shipmentId: d.id, operationKey: key(), reason: "faltó una y vino una rota", lines: [{ parcelId: p.id, expectedRevision: p.revision, missing: 1, damaged: 1 }], extras: [{ productId: SOBRE, quantity: 3, expected: 0 }] };
    expect(await correctDispatch(db, body, actor)).toEqual({ changed: 2, replayed: false });
    expect(await correctDispatch(db, body, actor)).toEqual({ changed: 0, replayed: true });
    expect([await stock(CAJA), await stock(SOBRE)]).toEqual([4, 3]);
    expect((await dispatchExtras(db, [d.id])).get(d.id)!.get(SOBRE)).toBe(3);
    // Apareció la que faltaba y el sobrante era uno solo.
    const [q] = await parcels(d.id);
    await correctDispatch(db, { shipmentId: d.id, operationKey: key(), reason: "apareció", lines: [{ parcelId: q.id, expectedRevision: q.revision, missing: 0, damaged: 1 }], extras: [{ productId: SOBRE, quantity: 1, expected: 3 }] }, actor);
    expect([await stock(CAJA), await stock(SOBRE)]).toEqual([5, 1]);
    // Ya se vendió casi todo: una corrección que dejaría el stock en negativo se rechaza entera.
    await setStock(CAJA, 0);
    const [r] = await parcels(d.id);
    expect(await code(correctDispatch(db, { shipmentId: d.id, operationKey: key(), reason: "faltaron", lines: [{ parcelId: r.id, expectedRevision: r.revision, missing: 2, damaged: 1 }], extras: [{ productId: SOBRE, quantity: 9, expected: 1 }] }, actor))).toBe("stock_pending");
    expect(await stock(SOBRE)).toBe(1);
    expect(await code(correctDispatch(db, { shipmentId: d.id, operationKey: key(), reason: "de más", lines: [{ parcelId: r.id, expectedRevision: r.revision, missing: 6, damaged: 1 }] }, actor))).toBe("order_rule");
  });

  it("no corrige por debajo de lo ya confirmado al cliente ni antes de la llegada", async () => {
    const d = await dispatch(5);
    const [first] = await parcels(d.id);
    const base = { shipmentId: d.id, reason: "faltó", extras: [] };
    expect(await code(correctDispatch(db, { ...base, operationKey: key(), lines: [{ parcelId: first.id, expectedRevision: 0, missing: 1, damaged: 0 }] }, actor))).toBe("order_rule");
    await pay(d.id, 50_000);
    const line = (await lines(d.order))[0];
    await recordWholesalePartialDelivery(db, d.order, { lines: [{ lineId: line.id, quantity: 5 }], deliveredAt: Date.now(), idempotencyKey: key() }, actor);
    const mine = (await parcels(d.id)).find((p) => p.quantity === 5)!;
    expect(await code(correctDispatch(db, { ...base, operationKey: key(), lines: [{ parcelId: mine.id, expectedRevision: mine.revision, missing: 1, damaged: 0 }] }, actor))).toBe("order_rule");
    expect((await db.select().from(orderEvents).where(eq(orderEvents.inquiryId, d.order))).length).toBeGreaterThan(0);
  });

  const count = (id: string, received: number, ordered = 6, operationKey = key()) => ({ shipmentId: id, operationKey, lines: [{ productId: CAJA, ordered, received }] });

  it("al pagar los impuestos el Inicio pide contar; confirmar que llegó todo cierra el aviso sin mover stock", async () => {
    const d = await dispatch();
    expect(await pendingCounts(db)).toEqual([]);
    await pay(d.id, 0); expect(await pendingCounts(db)).toEqual([]);
    await pay(d.id, 50_000);
    expect(await pendingCounts(db)).toMatchObject([{ shipmentId: d.id, inStock: true, lines: [{ productId: CAJA, ordered: 6, counted: 6, canExceed: true }] }]);
    expect(await confirmArrival(db, count(d.id, 6), actor)).toMatchObject({ missing: 0, extra: 0 });
    expect(await stock(CAJA)).toBe(4);
    expect(await pendingCounts(db)).toEqual([]);
    // Corregir después los impuestos no vuelve a pedir el conteo.
    await pay(d.id, 60_000); expect(await pendingCounts(db)).toEqual([]);
  });

  it("lo que falta sale primero del stock propio, lo que sobra se suma y reintentar no duplica", async () => {
    const d = await dispatch(2);
    await pay(d.id, 50_000);
    const body = count(d.id, 3);
    expect(await confirmArrival(db, body, actor)).toMatchObject({ missing: 3, extra: 0 });
    expect(await confirmArrival(db, body, actor)).toMatchObject({ missing: 3 });
    expect(await stock(CAJA)).toBe(1);
    expect((await lineProgress(db, d.order))[0]).toMatchObject({ arrived: 2 });
    expect(await confirmArrival(db, count(d.id, 8), actor)).toMatchObject({ missing: 0, extra: 2 });
    expect(await stock(CAJA)).toBe(6);
    expect(await code(confirmArrival(db, count(d.id, 8, 7), actor))).toBe("order_rule");
    expect(await stock(CAJA)).toBe(6);
  });

  it("si no pasó al stock al pagar, pasa al confirmar el conteo; revisarlo en Despachos también cierra el aviso", async () => {
    const d = await dispatch(0);
    await pay(d.id, 50_000, false);
    expect(await stock(CAJA)).toBe(0);
    expect(await pendingCounts(db)).toMatchObject([{ inStock: false }]);
    await closeCountIfReviewed(db, d.id); expect(await pendingCounts(db)).toHaveLength(1);
    await confirmArrival(db, count(d.id, 5), actor);
    expect(await stock(CAJA)).toBe(5);
    expect(await pendingCounts(db)).toEqual([]);
  });
});
