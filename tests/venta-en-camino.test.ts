import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { costPurchaseItems, importAllocations, productOverrides, singleUnits, stockMovements } from "@/db/schema";
import { saveProductChange } from "@/features/catalog/overrides";
import { createPurchase } from "@/features/costos/service";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { incomingUnits, sellIncoming } from "@/features/importaciones/incoming-sale";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { currentRate } from "@/features/fx/service";
import { saleProducts } from "@/features/sales/products";
import { receivePurchase } from "@/features/importaciones/service";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { completeScheduledSale, loadSale, voidSale } from "@/features/sales/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Pedido del dueño (26/12/2026): anotar la venta de un sellado que viene en camino. PostgreSQL descartable y datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 10 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `venta-en-camino-${String(++n).padStart(8, "0")}`;
const stock = async () => (await db.select().from(productOverrides).where(eq(productOverrides.productId, CAJA)))[0]?.stockQuantity ?? catalog.products.find((p) => p.id === CAJA)!.stockQuantity!;
beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });

/** Compra con `own` unidades de stock propio y el resto sin destino. */
async function purchase(quantity: number, own: number) {
  const { id } = await createPurchase(db, { supplier: "Agente (prueba)", reference: `JP-${n}`, purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  if (own) await assignStockSource(db, { itemId: item.id, shipmentId: null, productId: CAJA, expected: 0, free: quantity, target: own });
  return { id, itemId: item.id };
}
const sale = (quantity: number, extra = {}) => ({ customerContact: "Cliente de prueba", items: [{ productId: CAJA, quantity, unitPriceMinor: 10_000_000 }], idempotencyKey: key(), ...extra });

describe("venta de mercadería en camino", () => {
  it("reparte entre compras, no toca el stock ni usa unidades sin destino y no se duplica", async () => {
    await purchase(3, 2);
    await purchase(2, 2);
    expect((await incomingUnits(db)).get(CAJA)).toBe(4);
    const before = await stock();
    await expect(sellIncoming(db, sale(5), actor)).rejects.toMatchObject({ code: "insufficient_stock" });
    const body = sale(3);
    const first = await sellIncoming(db, body, actor);
    expect(await sellIncoming(db, body, actor)).toEqual({ id: first.id, replayed: true });
    await expect(sellIncoming(db, { ...body, customerContact: "Otra persona" }, actor)).rejects.toMatchObject({ status: 409 });
    expect((await incomingUnits(db)).get(CAJA)).toBe(1);
    expect(await stock()).toBe(before);
    expect(await loadSale(db, first.id)).toMatchObject({ status: "agendada", stockFromImport: true, totalMinor: 30_000_000 });
    await voidSale(db, first.id, "Prueba de anulación", actor);
    expect((await incomingUnits(db)).get(CAJA)).toBe(4);
    expect(await stock()).toBe(before);
  });

  it("lo despachado sin destino y los artículos internos se pueden vender; una carta publicada no se ofrece dos veces", async () => {
    const p = await purchase(2, 0);
    expect((await incomingUnits(db)).has(CAJA)).toBe(false);
    await createDispatchFromLines(db, { label: "Prueba", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 2, expectedPending: 2 }] }, actor, T);
    expect((await incomingUnits(db)).get(CAJA)).toBe(2);
    await sellIncoming(db, sale(1), actor);
    expect((await incomingUnits(db)).get(CAJA)).toBe(1);

    const { article } = await createInternalArticle(db, { title: "Carta de prueba", category: "carta" }, actor);
    const { id } = await createPurchase(db, { supplier: "Agente (prueba)", reference: "INT", purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
      items: [{ productId: article.id, quantity: 1, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
    const sh = await createDispatchFromLines(db, { label: "Cartas", idempotencyKey: key(), lines: [{ itemId: item.id, quantity: 1, expectedPending: 1 }] }, actor, T);
    const offered = async () => (await saleProducts(db, await currentRate(db))).find((x) => x.id === article.id)?.incomingUnits;
    expect(await offered()).toBe(1);
    const cards = () => db.select().from(singleUnits).where(eq(singleUnits.itemId, item.id));
    await db.insert(singleUnits).values({ id: "prueba1", productId: "single-prueba1", source: "compra", sku: "PRUEBA1", slug: "prueba-1", purchaseId: id, itemId: item.id, unitIndex: 1, status: "publicado", createdAt: T, updatedAt: T, createdByEmail: actor.email, updatedByEmail: actor.email } as typeof singleUnits.$inferInsert);
    expect(await cards()).toHaveLength(1);
    expect(await offered()).toBeUndefined();
    const body = { ...sale(1), items: [{ productId: article.id, quantity: 1, unitPriceMinor: 5_000_000 }] };
    await expect(sellIncoming(db, body, actor)).rejects.toMatchObject({ code: "insufficient_stock" });
    await db.update(singleUnits).set({ status: "borrador" }).where(eq(singleUnits.itemId, item.id));
    const sold = await sellIncoming(db, body, actor);
    expect(await offered()).toBeUndefined();
    expect((await loadSale(db, sold.id))?.lines).toMatchObject([{ title: "Carta de prueba", quantity: 1 }]);
    await receivePurchase(db, { purchaseId: id, shipmentId: sh.id, idempotencyKey: key() }, actor);
    await completeScheduledSale(db, sold.id, { paymentMethod: "efectivo", soldAt: Date.now() });
    expect(await loadSale(db, sold.id)).toMatchObject({ status: "registrada" });
  });

  it("dos ventas a la vez no toman la misma unidad", async () => {
    await purchase(1, 1);
    const results = await Promise.allSettled([sellIncoming(db, sale(1), actor), sellIncoming(db, sale(1), actor)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.select().from(importAllocations)).filter((a) => a.destination === "vendido").reduce((s, a) => s + a.quantity, 0)).toBe(1);
  });

  it("al llegar, lo vendido no entra al stock y recién ahí se puede cobrar", async () => {
    const p = await purchase(2, 2);
    const sh = await createDispatchFromLines(db, { label: "Prueba", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 2, expectedPending: 2 }] }, actor, T);
    const before = await stock();
    const { id } = await sellIncoming(db, sale(1), actor);
    await expect(completeScheduledSale(db, id, { paymentMethod: "efectivo", soldAt: Date.now() })).rejects.toThrow();
    await receivePurchase(db, { purchaseId: p.id, shipmentId: sh.id, idempotencyKey: key() }, actor);
    expect(await stock()).toBe(before + 1);
    await completeScheduledSale(db, id, { paymentMethod: "efectivo", soldAt: Date.now() });
    expect(await loadSale(db, id)).toMatchObject({ status: "registrada" });
    expect(await stock()).toBe(before + 1);
  });

  describe("junto con productos que ya están en stock (31/12/2026)", () => {
    const SOBRE = "storm-sobre";
    const setStock = async (id: string, quantity: number) => { await saveProductChange(db, catalog.products, id, { expectedVersion: 0, stock: quantity }, actor); };
    const stockOf = async (id: string) => (await db.select().from(productOverrides).where(eq(productOverrides.productId, id)))[0].stockQuantity;
    const mixed = (extra = {}) => ({ customerContact: "Cliente de prueba", idempotencyKey: key(), items: [
      { productId: CAJA, quantity: 1, unitPriceMinor: 10_000 }, { productId: SOBRE, quantity: 1, fromStock: 1, unitPriceMinor: 4_800 }], usdRate10k: 15_000_000, ...extra });

    it("descuenta solo lo que sale del stock, suma un solo total y no se duplica", async () => {
      const p = await purchase(2, 2); await setStock(CAJA, 5); await setStock(SOBRE, 1);
      const sh = await createDispatchFromLines(db, { label: "Prueba", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 2, expectedPending: 2 }] }, actor, T);
      const body = mixed(), { id } = await sellIncoming(db, body, actor);
      expect(await sellIncoming(db, body, actor)).toEqual({ id, replayed: true });
      expect([await stockOf(CAJA), await stockOf(SOBRE), (await incomingUnits(db)).get(CAJA)]).toEqual([5, 0, 1]);
      expect(await loadSale(db, id)).toMatchObject({ status: "agendada", totalUsdMinor: 14_800, totalMinor: 22_200_000 });
      expect((await db.select().from(stockMovements).where(eq(stockMovements.saleId, id))).map((m) => [m.productId, m.delta])).toEqual([[SOBRE, -1]]);
      // Se cobra cuando llega lo que falta; la unidad de stock no pide recepción.
      await expect(completeScheduledSale(db, id, { paymentMethod: "efectivo", soldAt: Date.now() })).rejects.toMatchObject({ code: "order_rule" });
      await receivePurchase(db, { purchaseId: p.id, shipmentId: sh.id, idempotencyKey: key() }, actor);
      await completeScheduledSale(db, id, { paymentMethod: "efectivo", soldAt: Date.now() });
      expect(await loadSale(db, id)).toMatchObject({ status: "registrada" });
      expect([await stockOf(CAJA), await stockOf(SOBRE)]).toEqual([6, 0]);
    });

    it("al anular, lo del stock vuelve al stock y lo que viene en camino a la compra", async () => {
      await purchase(2, 2); await setStock(CAJA, 5); await setStock(SOBRE, 1);
      const { id } = await sellIncoming(db, mixed(), actor);
      await voidSale(db, id, "Prueba de anulación", actor);
      expect([await stockOf(CAJA), await stockOf(SOBRE), (await incomingUnits(db)).get(CAJA)]).toEqual([5, 1, 2]);
      await expect(voidSale(db, id, "Otra vez", actor)).rejects.toMatchObject({ code: "already_voided" });
      expect(await stockOf(SOBRE)).toBe(1);
    });

    it("un mismo producto puede salir de los dos lados y anular devuelve cada parte a su lugar", async () => {
      await purchase(2, 2); await setStock(CAJA, 1);
      const { id } = await sellIncoming(db, { ...mixed(), items: [{ productId: CAJA, quantity: 3, fromStock: 1, unitPriceMinor: 10_000 }] }, actor);
      expect([await stockOf(CAJA), (await incomingUnits(db)).get(CAJA) ?? 0]).toEqual([0, 0]);
      await voidSale(db, id, "Prueba de anulación", actor);
      expect([await stockOf(CAJA), (await incomingUnits(db)).get(CAJA)]).toEqual([1, 2]);
    });

    it("si falta stock no se guarda nada, y una venta que es toda de stock va por el otro lado", async () => {
      await purchase(2, 2); await setStock(SOBRE, 0);
      await expect(sellIncoming(db, mixed(), actor)).rejects.toMatchObject({ code: "insufficient_stock" });
      expect((await incomingUnits(db)).get(CAJA)).toBe(2);
      expect((await db.select().from(importAllocations)).some((a) => a.destination === "vendido")).toBe(false);
      await expect(sellIncoming(db, { ...mixed(), items: [{ productId: SOBRE, quantity: 1, fromStock: 1, unitPriceMinor: 4_800 }] }, actor)).rejects.toMatchObject({ code: "invalid_input" });
      await expect(sellIncoming(db, { ...mixed(), items: [{ productId: CAJA, quantity: 1, fromStock: 2, unitPriceMinor: 4_800 }] }, actor)).rejects.toMatchObject({ code: "invalid_input" });
    });
  });
});
