import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, inquiryLines, shipments } from "@/db/schema";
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
