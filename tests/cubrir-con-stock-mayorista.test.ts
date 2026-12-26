import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { appliedCosts, costPurchaseItems, importParcels, inquiryLines, orderTracks, productOverrides, stockMovements } from "@/db/schema";
import { saveProductCost } from "@/features/costos/product-costs";
import { createPurchase } from "@/features/costos/service";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { shoppingListOrders } from "@/features/importaciones/shopping-list";
import { recordWholesalePartialDelivery } from "@/features/pedidos/entrega-mayorista";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { senaFor } from "@/features/pedidos/etapas";
import { confirmPayment } from "@/features/pedidos/pagos";
import { cancelOrder, lineProgress } from "@/features/pedidos/service";
import { coverLineFromStock, orderCoverage, releaseStockCover } from "@/features/pedidos/stock-cover";
import { listWholesaleAdditions } from "@/features/pedidos/wholesale-additions";
import { moveStock } from "@/features/sales/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Cubrir con stock propio lo que el pedido mayorista todavía no compró (25/12/2026). Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 20 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `cubre-may-${String(++n).padStart(10, "0")}`;
beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });
async function code(p: Promise<unknown>) { try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); } }
const lines = (id: string) => db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id)).orderBy(inquiryLines.id);
const track = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0];
const stock = async () => (await db.select().from(productOverrides).where(eq(productOverrides.productId, CAJA)))[0]?.stockQuantity ?? null;
const setStock = (q: number) => moveStock(db, { kind: "ajuste", productId: CAJA, newQuantity: q, reason: "Conteo de prueba", idempotencyKey: key() }, actor, T);
const order = async () => (await createManualWholesaleOrder(db, { contactName: "Cliente prueba", amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines: [{ productId: CAJA, quantity: 5 }], idempotencyKey: key() }, actor, T)).reference;
const purchase = async (quantity: number) => {
  const { id } = await createPurchase(db, { supplier: "Agente (prueba)", reference: "CN-1", purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: 10_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
  return (await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)))[0].id;
};

describe("cubrir con stock propio lo que falta comprar", () => {
  it("una parte: descuenta una vez, no cambia el total, queda para entregar y sale de la lista de compra", async () => {
    await setStock(10);
    const id = await order();
    const [line] = await lines(id);
    const before = await track(id);
    const body = { lineId: line.id, quantity: 2, idempotencyKey: key() };
    expect(await coverLineFromStock(db, id, body, actor, T)).toMatchObject({ replayed: false });
    expect(await coverLineFromStock(db, id, body, actor, T)).toEqual({ replayed: true });
    expect(await stock()).toBe(8);
    const after = await lines(id);
    expect(after.map((l) => [l.fulfillment, l.quantity])).toEqual([["mayorista", 3], ["stock", 2]]);
    expect(after.reduce((s, l) => s + l.lineSubtotalMinor, 0)).toBe(line.lineSubtotalMinor);
    expect(after[1]).toMatchObject({ unitPriceMinor: line.unitPriceMinor, unitPriceUsdMinor: line.unitPriceUsdMinor });
    expect(await track(id)).toMatchObject({ agreedMinor: before.agreedMinor, agreedUsdMinor: before.agreedUsdMinor });
    expect((await shoppingListOrders(db, [id]))[0].lines.map((l) => l.quantity)).toEqual([3]);
    expect((await lineProgress(db, id)).map((l) => l.deliverable)).toEqual([0, 2]);
    expect(await listWholesaleAdditions(db, id)).toEqual([]);
    const [move] = await db.select().from(stockMovements).where(and(eq(stockMovements.productId, CAJA), eq(stockMovements.delta, -2)));
    expect(move.reason).toContain(id);
  });

  it("deshacer devuelve el stock una vez y vuelve a quedar por comprar, entero o en parte", async () => {
    await setStock(10);
    await saveProductCost(db, { productId: CAJA, currency: "USD", amountMinor: 200, version: 0 }, actor.email).catch(() => undefined);
    const id = await order();
    const [line] = await lines(id);
    for (const quantity of [2, 5]) {
      await coverLineFromStock(db, id, { lineId: line.id, quantity, idempotencyKey: key() }, actor, T);
      expect(await stock()).toBe(10 - quantity);
      const own = (await lines(id)).find((l) => l.fulfillment === "stock")!;
      const body = { lineId: own.id, idempotencyKey: key() };
      await releaseStockCover(db, id, body, actor, T);
      expect(await releaseStockCover(db, id, body, actor, T)).toEqual({ replayed: true });
      expect(await stock()).toBe(10);
      expect(await lines(id)).toEqual([line]);
      expect(await db.select().from(appliedCosts).where(eq(appliedCosts.refId, own.id))).toHaveLength(0);
    }
  });

  it("no cubre más que lo que falta comprar ni más que el stock, y no se cruza con una asignación simultánea", async () => {
    await setStock(4);
    const id = await order();
    const [line] = await lines(id);
    expect(await code(coverLineFromStock(db, id, { lineId: line.id, quantity: 5, idempotencyKey: key() }, actor, T))).toBe("insufficient_stock");
    expect(await lines(id)).toEqual([line]);
    const itemId = await purchase(6);
    await assignPurchaseUnits(db, { inquiryId: id, orderLineId: line.id, itemId, quantity: 3, idempotencyKey: key() }, actor, T);
    expect((await orderCoverage(db, id)).get(line.id)).toBe(2);
    expect(await code(coverLineFromStock(db, id, { lineId: line.id, quantity: 3, idempotencyKey: key() }, actor, T))).toBe("order_rule");
    const results = await Promise.all([
      code(coverLineFromStock(db, id, { lineId: line.id, quantity: 2, idempotencyKey: key() }, actor, T)),
      code(assignPurchaseUnits(db, { inquiryId: id, orderLineId: line.id, itemId, quantity: 2, idempotencyKey: key() }, actor, T)),
    ]);
    expect(results.sort()).toEqual(["ok", "order_rule"]);
  });

  it("lo que llegó de menos se puede cubrir con stock", async () => {
    await setStock(4);
    const id = await order();
    const [line] = await lines(id);
    const itemId = await purchase(5);
    await assignPurchaseUnits(db, { inquiryId: id, orderLineId: line.id, itemId, quantity: 5, idempotencyKey: key() }, actor, T);
    const t = await track(id);
    await confirmPayment(db, id, { kind: "sena", method: "transferencia", amountMinor: senaFor(t.agreedMinor, "mayorista", t.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T);
    const sh = await createDispatchFromLines(db, { label: "China → Argentina (prueba)", idempotencyKey: key(), lines: [{ itemId, quantity: 5, expectedPending: 5 }], leg: "argentina" }, actor, T);
    expect((await orderCoverage(db, id)).get(line.id)).toBe(0);
    await db.update(importParcels).set({ accepted: 4, missing: 1 }).where(eq(importParcels.shipmentId, sh.id));
    expect((await orderCoverage(db, id)).get(line.id)).toBe(1);
    await coverLineFromStock(db, id, { lineId: line.id, quantity: 1, idempotencyKey: key() }, actor, T);
    expect(await stock()).toBe(3);
    expect((await orderCoverage(db, id)).get(line.id)).toBe(0);
  });

  it("con una entrega hecha no se deshace; cancelar devuelve lo no entregado", async () => {
    await setStock(10);
    const id = await order();
    const [line] = await lines(id);
    await coverLineFromStock(db, id, { lineId: line.id, quantity: 5, idempotencyKey: key() }, actor, T);
    await recordWholesalePartialDelivery(db, id, { lines: [{ lineId: line.id, quantity: 1 }], deliveredAt: T, idempotencyKey: key() }, actor, T);
    expect(await code(releaseStockCover(db, id, { lineId: line.id, idempotencyKey: key() }, actor, T))).toBe("order_rule");
    await cancelOrder(db, id, { reason: "Se arrepintió", idempotencyKey: key() }, actor, T);
    expect(await stock()).toBe(9);
    expect(await code(coverLineFromStock(db, id, { lineId: line.id, quantity: 1, idempotencyKey: key() }, actor, T))).toBe("order_rule");
  });
});
