import { beforeEach, describe, expect, it } from "vitest";
import { demoCatalog } from "@/content/catalog";
import { generalProfit, otherCardExpenses, productUnitCosts } from "@/features/contabilidad/ganancia";
import { registerExpense } from "@/features/contabilidad/service";
import { saveProductCost } from "@/features/costos/product-costs";
import { createPurchase, profitReport, type ProfitRow } from "@/features/costos/service";
import { setManualRate } from "@/features/fx/service";
import { registerSale, voidSale } from "@/features/sales/service";
import { suggestedBuy, topProducts } from "@/features/ventas/mas-vendidos";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
let db: TestDb;
let n = 0;
const key = () => `prueba-gan-${String(++n).padStart(10, "0")}`;
const at = (d: string) => Date.parse(`${d}T12:00:00-03:00`);
const december = { from: "2026-12-01", to: "2026-12-31" };
beforeEach(async () => { db = await openTestDb({ max: 5 }); });

describe("ganancia = vendido − costo de lo vendido", () => {
  const [a, b] = demoCatalog.products.filter((p) => (p.stockQuantity ?? 0) >= 5 && p.active);
  const sell = (items: { productId: string; quantity: number; unitPriceMinor: number }[], soldOn = "2026-12-10") =>
    registerSale(db, { items, idempotencyKey: key(), paymentMethod: "efectivo", soldOn }, actor, { products: demoCatalog.products, now: at("2026-12-20") });
  const gain = async () => generalProfit((await profitReport(db, december)).rows, await productUnitCosts(db), await otherCardExpenses(db, december));

  it("resta el costo de lo vendido, no la mercadería pagada con la tarjeta; la publicidad sí se resta", async () => {
    await setManualRate(db, 1000, actor, null);
    await saveProductCost(db, { productId: a.id, currency: "ARS", amountMinor: 40_000, expectedVersion: 0 }, actor.email);
    await sell([{ productId: a.id, quantity: 2, unitPriceMinor: 100_000 }]);
    expect(await gain()).toEqual({ soldMinor: 200_000, costMinor: 80_000, estimatedMinor: 0, otherMinor: 0, pendingMinor: 0, pendingProducts: [], profitMinor: 120_000 });
    const spend = (category: string, amountMinor: number, paymentMethod = "tarjeta") => registerExpense(db, { idempotencyKey: key(), spentAt: at("2026-12-05"), amountMinor, description: category, category, paymentMethod }, actor.email);
    await spend("mercaderia", 5_000_000); await spend("envio", 900_000); await spend("impuestos", 700_000); await spend("general", 3_000, "efectivo");
    expect(await gain()).toMatchObject({ profitMinor: 120_000 });
    await spend("publicidad", 20_000);
    expect(await gain()).toMatchObject({ otherMinor: 20_000, profitMinor: 100_000 });
  });

  it("lo vendido sin costo queda afuera, nunca con costo cero", async () => {
    await setManualRate(db, 1000, actor, null);
    await sell([{ productId: b.id, quantity: 1, unitPriceMinor: 50_000 }]);
    expect(await gain()).toMatchObject({ soldMinor: 50_000, pendingMinor: 50_000, profitMinor: null });
    await saveProductCost(db, { productId: a.id, currency: "ARS", amountMinor: 40_000, expectedVersion: 0 }, actor.email);
    await sell([{ productId: a.id, quantity: 1, unitPriceMinor: 100_000 }, { productId: b.id, quantity: 2, unitPriceMinor: 50_000 }]);
    const r = await gain();
    expect(r).toMatchObject({ soldMinor: 250_000, costMinor: 40_000, pendingMinor: 150_000, profitMinor: 60_000 });
    expect(r.pendingProducts).toHaveLength(1);
  });

  it("una compra sin envío o impuestos cuesta más que su precio de compra y se marca como aproximada", async () => {
    await setManualRate(db, 1000, actor, null);
    const buy = async (productId: string, expenses: unknown[]) => createPurchase(db, { supplier: "Proveedor", reference: key(), purchasedAt: at("2026-12-01"), currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000, idempotencyKey: key(),
      items: [{ productId, quantity: 1, unitPriceOriginalMinor: 1_000 }], expenses }, actor, at("2026-12-01"), { managedImport: true });
    await buy(a.id, [{ kind: "envio", description: "Envío", amountMinor: 200_000, allocation: "unidades", certainty: "definitivo" }, { kind: "impuestos", description: "Impuestos", amountMinor: 300_000, allocation: "valor", certainty: "definitivo" }]);
    await buy(b.id, []);
    await saveProductCost(db, { productId: b.id, currency: "USD", amountMinor: 9_000, expectedVersion: 0 }, actor.email); // referencia vieja: manda la compra
    const costs = await productUnitCosts(db);
    expect(costs.get(a.id)).toEqual({ ars: 1_500_000, estimated: false });
    expect(costs.get(b.id)!.estimated).toBe(true);
    expect(costs.get(b.id)!.ars).toBeGreaterThan(1_300_000);
    expect(costs.get(b.id)!.ars).toBeLessThan(5_000_000);
  });

  it("pedidos: usa el costo real completo, separa por renglón lo que falta y no cuenta dos veces lo perdido", () => {
    const row = (x: object) => ({ kind: "pedido", revenueMinor: 1_000, commissionMinor: 0, costMinor: null, costPending: true, lostMinor: 0, parts: [], ...x }) as unknown as ProfitRow;
    const part = (productId: string, priceMinor: number, unitCostMinor: number | null = null) => ({ productId, title: productId, quantity: 1, priceMinor, unitCostMinor });
    const costs = new Map([["x", { ars: 300, estimated: true }]]);
    expect(generalProfit([row({ costMinor: 700, costPending: false, parts: [part("x", 1_000)] })], costs)).toMatchObject({ costMinor: 700, estimatedMinor: 0, profitMinor: 300 });
    expect(generalProfit([row({ costMinor: 5, parts: [part("x", 600), part("z", 400)] })], costs)).toMatchObject({ costMinor: 300, estimatedMinor: 300, pendingMinor: 400, pendingProducts: ["z"], profitMinor: 300 });
    expect(generalProfit([row({ parts: [part("x", 0), part("z", 0)] })], costs)).toMatchObject({ costMinor: 300, pendingMinor: 500, profitMinor: 200 });
    expect(generalProfit([row({ parts: [] })], costs)).toMatchObject({ pendingMinor: 1_000, profitMinor: null });
    expect(generalProfit([row({ parts: [part("x", 1_000)], lostMinor: 100 }), row({ kind: "perdida", revenueMinor: 0, costMinor: 100, costPending: false })], costs)).toMatchObject({ costMinor: 300, profitMinor: 700 });
    expect(generalProfit([], costs)).toMatchObject({ profitMinor: 0 });
  });
});

describe("más vendidos", () => {
  it("suma el historial, separa los últimos 30 días y no cuenta anuladas", async () => {
    const id = demoCatalog.products.find((p) => (p.stockQuantity ?? 0) >= 5 && p.active)!.id;
    const sell = (soldAt: string, quantity: number) => registerSale(db, { items: [{ productId: id, quantity, unitPriceMinor: 100_000 }], idempotencyKey: key(), paymentMethod: "efectivo", soldOn: soldAt }, actor, { products: demoCatalog.products, now: at("2026-12-20") });
    await sell("2026-10-20", 1);
    await sell("2026-12-10", 2);
    const { sale } = await sell("2026-12-11", 1);
    await voidSale(db, sale.id, "Prueba", actor);
    const [top] = await topProducts(db, await profitReport(db), "2026-12-20", december);
    expect(top).toMatchObject({ productId: id, units: 3, retail: 3, wholesale: 0, recent: 2, selected: 2 });
  });
  it("sugiere pedidos + 30 días − stock − en camino, sin negativos", () => {
    expect(suggestedBuy({ recent: 10, stock: 3, incoming: 2, owed: 4 })).toBe(9);
    expect(suggestedBuy({ recent: 1, stock: 8, incoming: 0, owed: 0 })).toBe(0);
    expect(suggestedBuy({ recent: 5, stock: null, incoming: 0, owed: 0 })).toBe(5);
  });
});
