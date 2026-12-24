import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, inquiryLines, productOverrides, shipments, singleUnits } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { banners } from "@/content/banners";
import { normalizeCarousel } from "@/features/admin/storefront";
import { saveProductChange } from "@/features/catalog/overrides";
import { saveProductLogistics } from "@/features/costos/product-logistics";
import { setManualRate } from "@/features/fx/service";
import { createPurchase } from "@/features/costos/service";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { incomingProfit } from "@/features/importaciones/incoming-profit";
import { INCOMING_SINCE_DEFAULT, getIncomingSince, setIncomingSince, setPurchaseCounted } from "@/features/importaciones/incoming-since";
import { localDay } from "@/features/metricas/model";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { registerSale } from "@/features/sales/service";
import { businessKpis } from "@/features/ventas/kpis";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 10 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `stock-en-camino-${String(++n).padStart(8, "0")}`;
beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; await setManualRate(db, 1_000, actor, null); await saveProductChange(db, catalog.products, CAJA, { expectedVersion: 0, priceUsdMinor: 20_000 }, actor); });

/** 500 yuanes a $200 = $100.000 por unidad. */
async function purchase(quantity: number) {
  const { id } = await createPurchase(db, { supplier: "Agente China (prueba)", reference: `CN-${n}`, purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { id, itemId: item.id };
}
/** Las pruebas de costos no dependen de la fecha de corte. */
beforeEach(async () => { await setIncomingSince(db, { since: "2020-01-01" }, actor.email); });
const row = async () => (await incomingProfit(db)).rows.find((r) => r.productId === CAJA)!;

describe("Stock propio en camino: costo y ganancia", () => {
  it("sin envío ni impuestos cargados avisa que faltan y no inventa el costo final", async () => {
    await purchase(4);
    expect(await row()).toMatchObject({ units: 4, soFarMinor: 10_000_000, estimatedMinor: null, profitMinor: null, missing: ["envío", "impuestos"], usesReference: false, sources: [{ trips: [{ state: "sin_despacho", units: 4, dispatch: null }] }] });
    expect((await incomingProfit(db)).totals).toMatchObject({ units: 4, investedMinor: 40_000_000, profitMinor: 0, withoutProfit: 1 });
  });

  it("completa lo que falta con la referencia por formato, rotulada como estimación", async () => {
    await purchase(4);
    await saveProductLogistics(db, { kind: "box", expectedVersion: 0, shippingMinor: 1_000, customsMinor: 500 }, actor.email);
    // USD 10 + USD 5 a $1.000 = $15.000 sobre $100.000; precio USD 200 = $200.000.
    expect(await row()).toMatchObject({ usesReference: true, estimatedMinor: 11_500_000, priceMinor: 20_000_000, profitMinor: 8_500_000, missing: ["envío", "impuestos"] });
    const tried = await incomingProfit(db, { shippingUsdMinor: 2_000 });
    expect(tried.rows[0].estimatedMinor).toBe(12_500_000);
    expect(tried.totals).toMatchObject({ revenueMinor: 80_000_000, costMinor: 50_000_000, profitMinor: 30_000_000, withoutProfit: 0 });
  });

  it("no cuenta lo asignado a un pedido y usa la parte exacta del despacho", async () => {
    const p = await purchase(5);
    const { reference } = await createManualWholesaleOrder(db, { contactName: "Cliente", amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines: [{ productId: CAJA, quantity: 2 }], idempotencyKey: key() }, actor, T);
    const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
    await assignPurchaseUnits(db, { inquiryId: reference, orderLineId: line.id, itemId: p.itemId, quantity: 2, idempotencyKey: key() }, actor, T);
    await assignStockSource(db, { itemId: p.itemId, shipmentId: null, productId: CAJA, expected: 0, free: 3, target: 3 });
    const sh = await createDispatchFromLines(db, { label: "Despacho de prueba", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 3, expectedPending: 5 }] }, actor, T);
    await db.update(shipments).set({ freightMinor: 3_000_000, customsMinor: 1_500_000 }).where(eq(shipments.id, sh.id));
    const r = await row();
    expect(r).toMatchObject({ units: 3, soFarMinor: 11_500_000, estimatedMinor: 11_500_000, missing: [], usesReference: false, profitMinor: 8_500_000 });
    expect(r.sources).toHaveLength(1);
    expect(r.sources[0]).toMatchObject({ purchaseId: p.id, units: 3, trips: [{ state: "preparando", units: 3, dispatch: { id: sh.id, label: "Despacho de prueba", leg: "argentina" } }] });
    await db.update(shipments).set({ status: "en_transito", transitAt: T }).where(eq(shipments.id, sh.id));
    expect((await row()).sources[0].trips[0].state).toBe("viaja");
  });
});

it("no cuenta las compras anteriores a la fecha elegida, avisa cuáles son y no las toca", async () => {
  const p = await purchase(4);
  const bought = localDay(T), after = localDay(T + 86_400_000);
  await setIncomingSince(db, { since: bought }, actor.email); // el mismo día sí cuenta
  expect(await incomingProfit(db)).toMatchObject({ since: bought, purchases: [{ id: p.id, status: "cuenta" }], totals: { units: 4 } });
  await setIncomingSince(db, { since: after }, actor.email);
  expect(await incomingProfit(db)).toMatchObject({ rows: [], purchases: [{ id: p.id, day: bought, units: 4, status: "anterior" }], totals: { units: 0, investedMinor: 0 } });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, p.itemId));
  expect(item.quantity).toBe(4);
  await expect(setIncomingSince(db, { since: "2026-02-31" }, actor.email)).rejects.toMatchObject({ status: 400 });
  expect(await getIncomingSince(db)).toBe(after);
  expect(INCOMING_SINCE_DEFAULT).toBe("2026-12-12");
});

it("quita una compra del stock en camino, conserva las demás y la vuelve a contar", async () => {
  const a = await purchase(4), b = await purchase(3);
  await setPurchaseCounted(db, { purchaseId: a.id, counted: false }, actor.email);
  await setPurchaseCounted(db, { purchaseId: a.id, counted: false }, actor.email); // repetir no rompe nada
  const r = await incomingProfit(db);
  expect(r.totals.units).toBe(3);
  expect(r.rows[0].sources.map((s) => s.purchaseId)).toEqual([b.id]);
  expect(r.purchases.find((p) => p.id === a.id)).toMatchObject({ units: 4, status: "quitada" });
  expect(await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, a.id))).toHaveLength(1);
  await setPurchaseCounted(db, { purchaseId: a.id, counted: true }, actor.email);
  expect((await incomingProfit(db)).totals.units).toBe(7);
  await expect(setPurchaseCounted(db, { purchaseId: "no-existe", counted: false }, actor.email)).rejects.toMatchObject({ status: 404 });
});

it("un banner nuevo entra en su lugar aunque el dueño ya haya guardado un orden", () => {
  const saved = banners.map((b) => b.expansionId).filter((id) => id !== "cm1c").reverse();
  const { order } = normalizeCarousel({ order: saved, hidden: [], autoplay: true, placement: "top" });
  expect(order).toEqual(["cm1c", ...saved]);
});

describe("singles en camino", () => {
  /** Dos cartas iguales en un renglón, a USD 30 cada una con el dólar a $1.000. */
  async function cards(quantity = 2) {
    const { article } = await createInternalArticle(db, { title: `Gengar de prueba ${n}`, category: "carta" }, actor, T);
    const { id } = await createPurchase(db, { supplier: "Agente (prueba)", purchasedAt: T, currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000,
      items: [{ productId: article.id, quantity, unitPriceOriginalMinor: 3_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
    return { id, itemId: item.id, articleId: article.id };
  }
  const single = (itemId: number, purchaseId: string, unit: number, patch: Partial<typeof singleUnits.$inferInsert> = {}) => {
    const id = `s${itemId}x${unit}`;
    return db.insert(singleUnits).values({ id, productId: `single-${id}`, source: "compra", purchaseId, itemId, unitIndex: unit, slug: id, sku: id, cardName: "Gengar", customTitle: `Gengar ${unit}`,
      priceUsdMinor: 8_000, status: "publicado", createdAt: T, createdByEmail: actor.email, updatedAt: T, ...patch }).then(() => `single-${id}`);
  };

  it("cada ejemplar es una fila con su precio; lo no publicado también se ve y otros artículos internos no", async () => {
    const p = await cards(3);
    const a = await single(p.itemId, p.id, 1), b = await single(p.itemId, p.id, 2, { priceUsdMinor: 9_000, status: "borrador" });
    const { article } = await createInternalArticle(db, { title: "Folios", category: "accesorio" }, actor, T);
    await createPurchase(db, { supplier: "Agente", purchasedAt: T, currency: "USD", rateToArs10k: 10_000_000, items: [{ productId: article.id, quantity: 5, unitPriceOriginalMinor: 100 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const r = await incomingProfit(db, { shippingUsdMinor: 9_900, customsUsdMinor: 9_900 }, { shippingUsdMinor: 200, customsUsdMinor: 100 });
    expect(r.totals.units).toBe(3);
    expect(r.purchases.find((x) => x.id === p.id)?.units).toBe(3);
    // El estimado de las cajas no se aplica a las cartas: USD 30 + 2 + 1.
    expect(r.rows.find((x) => x.productId === a)).toMatchObject({ title: "Gengar 1", units: 1, card: { singleId: a.slice(7) }, soFarMinor: 3_000_000, estimatedMinor: 3_300_000, priceMinor: 8_000_000, profitMinor: 4_700_000 });
    expect(r.rows.find((x) => x.productId === b)).toMatchObject({ units: 1, priceMinor: 9_000_000 });
    expect(r.rows.find((x) => x.productId === p.articleId)).toMatchObject({ units: 1, card: { singleId: null }, priceMinor: null });
  });

  it("no cuenta los recibidos, excluidos ni vendidos, y muestra el despacho", async () => {
    const p = await cards(4);
    const a = await single(p.itemId, p.id, 1);
    await single(p.itemId, p.id, 2, { receivedAt: T });
    await single(p.itemId, p.id, 3, { status: "excluido" });
    const sold = await single(p.itemId, p.id, 4);
    await db.insert(productOverrides).values({ productId: sold, priceUsdMinor: 8_000, stockQuantity: 1, maxPerOrder: 1, visible: true, updatedAt: T, updatedByEmail: actor.email });
    await registerSale(db, { items: [{ productId: sold, quantity: 1, unitPriceMinor: 8_000 }], paymentMethod: "transferencia", usdRate10k: 10_000_000, idempotencyKey: key() }, actor);
    const sh = await createDispatchFromLines(db, { label: "Cartas", idempotencyKey: key(), lines: [{ itemId: p.itemId, quantity: 4, expectedPending: 4 }] }, actor, T);
    await db.update(shipments).set({ status: "en_transito", transitAt: T }).where(eq(shipments.id, sh.id));
    const r = await incomingProfit(db);
    expect(r.rows.map((x) => x.productId)).toEqual([a]);
    expect(r.rows[0].sources).toMatchObject([{ units: 1, trips: [{ state: "viaja", units: 1, dispatch: { id: sh.id } }] }]);
  });

  it("el tablero no cuenta un single en camino como mercadería en la tienda", async () => {
    const goods = async () => (await businessKpis(db, localDay(Date.now()).slice(0, 7))).goods;
    const before = (await goods()).stockUnits; // el catálogo de prueba ya trae stock
    const p = await cards(1);
    const a = await single(p.itemId, p.id, 1);
    await db.insert(productOverrides).values({ productId: a, priceUsdMinor: 8_000, stockQuantity: 1, maxPerOrder: 1, visible: true, updatedAt: T, updatedByEmail: actor.email });
    expect(await goods()).toMatchObject({ incomingUnits: 1, stockUnits: before });
    await db.update(singleUnits).set({ receivedAt: T }).where(eq(singleUnits.productId, a));
    expect(await goods()).toMatchObject({ incomingUnits: 0, stockUnits: before + 1 });
  });
});
