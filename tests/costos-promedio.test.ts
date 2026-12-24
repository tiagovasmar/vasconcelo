import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { adminRecordArchives, costExpenses, costPurchaseItems, costPurchases, productOverrides, shipments, singleUnits } from "@/db/schema";
import { saveProductChange } from "@/features/catalog/overrides";
import { averageCostSheet } from "@/features/costos/average-sheet";
import { saveProductCost } from "@/features/costos/product-costs";
import { profitProducts } from "@/features/costos/profit";
import { confirmPurchase, createPurchase } from "@/features/costos/service";
import { setManualRate } from "@/features/fx/service";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { incomingProfit } from "@/features/importaciones/incoming-profit";
import { setIncomingSince } from "@/features/importaciones/incoming-since";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 10 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `costo-promedio-${String(++n).padStart(8, "0")}`;
beforeEach(async () => {
  db = await openTestDb({ max: 5 }); n = 0;
  await setManualRate(db, 1_500, actor, null); // el dólar de hoy
  await saveProductChange(db, catalog.products, CAJA, { expectedVersion: 0, priceUsdMinor: 20_000 }, actor);
  await setIncomingSince(db, { since: "2020-01-01" }, actor.email);
});

/** Compra en dólares pagada a $1.000: el costo en USD no debe cambiar con el dólar de hoy. */
async function purchase(quantity: number, usdMinor: number, expenses: unknown[] = []) {
  const { id } = await createPurchase(db, { supplier: "Agente (prueba)", purchasedAt: T, currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: usdMinor }], expenses, idempotencyKey: key() }, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { id, itemId: item.id };
}
const cost = (kind: string, amountMinor: number) => ({ kind, amountMinor, currency: "ARS", certainty: "definitivo", allocation: "unidades" });
const row = async () => (await averageCostSheet(db)).rows.find((r) => r.productId === CAJA)!;
const round = (p: { ars: number; usd: number | null } | null) => p && { ars: Math.round(p.ars), usd: p.usd === null ? null : Math.round(p.usd) };

describe("Costos: promedio por producto", () => {
  it("desglosa cada concepto en dólares pagados y pondera por unidades", async () => {
    // A: 1 u. a USD 100 + envío 10 + impuestos 5 = 115. B: 3 u. a USD 80 + comisión 3 + otros 2 + envío 10 + impuestos 5 = 100.
    await purchase(1, 10_000, [cost("envio", 1_000_000), cost("impuestos", 500_000)]);
    const b = await purchase(3, 8_000, [cost("envio", 3_000_000), cost("impuestos", 1_500_000), cost("otros", 600_000)]);
    await db.insert(costExpenses).values({ purchaseId: b.id, kind: "comisiones_compra", amountMinor: 900_000, allocation: "valor" }); // la calcula el sistema: no se carga a mano
    const r = await row();
    expect(r).toMatchObject({ units: 4, completeUnits: 4, complete: true, missing: [], group: "sellados" });
    expect(round(r.total)).toEqual({ usd: 10_375, ars: 10_375_000 }); // (115 + 3×100) / 4
    expect(round(r.lines.goods.value)).toEqual({ usd: 8_500, ars: 8_500_000 });
    expect(round(r.lines.commission.value)?.usd).toBe(225);
    expect(round(r.lines.other.value)?.usd).toBe(150);
    expect(round(r.lines.freight.value)?.usd).toBe(1_000);
    expect(round(r.lines.customs.value)?.usd).toBe(500);
    // Venta USD 200 a $1.500 = $300.000.
    expect(round(r.profit)).toEqual({ usd: 9_625, ars: 19_625_000 });
    expect(r.purchases.map((p) => Math.round(p.total.usd!)).sort()).toEqual([10_000, 11_500]);
  });

  it("no mezcla compras incompletas en el promedio y, si ninguna está completa, avisa qué falta", async () => {
    await purchase(5, 5_000);
    let r = await row();
    expect(r).toMatchObject({ complete: false, completeUnits: 0, missing: ["envío", "impuestos"], profit: null, margin: null });
    expect(round(r.total)?.usd).toBe(5_000);
    await purchase(1, 10_000, [cost("envio", 1_000_000), cost("impuestos", 0)]);
    r = await row();
    expect(r).toMatchObject({ units: 6, completeUnits: 1, complete: true });
    expect(round(r.total)?.usd).toBe(11_000);
  });

  it("toma envío e impuestos del despacho, coincide con Stock en camino y no cambia al cerrar la compra", async () => {
    const p = await purchase(4, 10_000);
    await assignStockSource(db, { itemId: p.itemId, shipmentId: null, productId: CAJA, expected: 0, free: 4, target: 4 });
    const sh = await createDispatchFromLines(db, { label: "Despacho", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 4, expectedPending: 4 }] }, actor, T);
    // Envío USD 40 a $1.200 e impuestos $24.000 (sin dólar propio: usan el del envío).
    await db.update(shipments).set({ freightMinor: 4_800_000, freightUsdMinor: 4_000, freightRate10k: 12_000_000, customsMinor: 2_400_000, status: "en_transito", transitAt: T }).where(eq(shipments.id, sh.id));
    const open = await row();
    expect(open.complete).toBe(true);
    expect(round(open.lines.freight.value)).toEqual({ usd: 1_000, ars: 1_200_000 });
    expect(round(open.lines.customs.value)).toEqual({ usd: 500, ars: 600_000 });
    expect(round(open.total)).toEqual({ usd: 11_500, ars: 11_800_000 });
    const [way] = (await incomingProfit(db)).rows;
    expect(round(way.cost)).toEqual(round(open.total));
    expect(way).toMatchObject({ complete: true, estimatedMinor: 11_800_000, profitUsdMinor: 8_500, profitMinor: 18_200_000, margin: 42.5 });
    await confirmPurchase(db, p.id, actor);
    const [saved] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, p.itemId));
    const closed = await row();
    expect(Math.round(closed.total.ars)).toBe(saved.finalUnitCostMinor);
    expect(round(closed.total)).toEqual(round(open.total));
    expect(round(closed.lines.customs.value)).toEqual(round(open.lines.customs.value));
  });

  it("ignora compras archivadas, y el costo a mano se muestra sin entrar en el promedio", async () => {
    const p = await purchase(2, 5_000);
    await saveProductCost(db, { productId: CAJA, currency: "USD", amountMinor: 7_000, expectedVersion: 0 }, actor.email);
    expect(round((await row()).total)?.usd).toBe(5_000);
    expect((await row()).manual).toEqual({ usd: 7_000, ars: 10_500_000 });
    await db.insert(adminRecordArchives).values({ kind: "purchase", recordId: p.id, archivedAt: T, updatedAt: T, updatedByEmail: actor.email });
    expect(await row()).toMatchObject({ units: 0, complete: false, profit: null, purchases: [], manual: { usd: 7_000 } });
    expect(await db.select().from(costPurchases)).toHaveLength(1);
  });

  it("Precios y rentabilidad usa el mismo promedio si está completo y, si no, el costo a mano", async () => {
    const profit = async (id = CAJA) => (await profitProducts(db)).rows.find((r) => r.id === id)!;
    expect(await profit()).toMatchObject({ cost: null, basis: null, missing: [], price: { usd: 20_000, ars: 30_000_000 } });
    await purchase(2, 5_000);
    expect(await profit()).toMatchObject({ cost: null, basis: null, missing: ["envío", "impuestos"] }); // incompleto: no inventa margen
    await saveProductCost(db, { productId: CAJA, currency: "USD", amountMinor: 7_000, expectedVersion: 0 }, actor.email);
    expect(await profit()).toMatchObject({ cost: { usd: 7_000, ars: 10_500_000 }, basis: "manual" });
    await purchase(1, 10_000, [cost("envio", 1_000_000), cost("impuestos", 500_000)]);
    const done = await profit();
    expect(done.basis).toBe("promedio");
    expect(round(done.cost)).toEqual(round((await row()).total));
    expect(round(done.cost)?.usd).toBe(11_500);
  });

  it("cada carta usa el costo de su renglón, rotulado parcial mientras falte un importe", async () => {
    const { article } = await createInternalArticle(db, { title: "Gengar de prueba", category: "carta" }, actor, T);
    for (const [i, usd] of [3_000, 5_000].entries()) {
      const { id } = await createPurchase(db, { supplier: "Agente (prueba)", purchasedAt: T, currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000,
        items: [{ productId: article.id, quantity: 1, unitPriceOriginalMinor: usd }], expenses: i ? [cost("envio", 100_000), cost("impuestos", 100_000)] as never : [], idempotencyKey: key() }, actor, T, { managedImport: true });
      const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
      await db.insert(singleUnits).values({ id: `r${i}`, productId: `single-r${i}`, source: "compra", purchaseId: id, itemId: item.id, unitIndex: 1, slug: `r${i}`, sku: `R${i}`, cardName: "Gengar", priceUsdMinor: 8_000, status: "publicado", createdAt: T, createdByEmail: actor.email, updatedAt: T });
      await db.insert(productOverrides).values({ productId: `single-r${i}`, priceUsdMinor: 8_000, stockQuantity: 1, maxPerOrder: 1, visible: true, updatedAt: T, updatedByEmail: actor.email });
    }
    const rows = new Map((await profitProducts(db)).rows.map((r) => [r.id, r]));
    expect(rows.get("single-r0")).toMatchObject({ basis: "parcial", missing: ["envío", "impuestos"], incoming: true, cost: { usd: 3_000 } });
    expect(rows.get("single-r1")).toMatchObject({ basis: "promedio", missing: [], cost: { usd: 5_200 } });
  });
});
