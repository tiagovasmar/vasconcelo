import { beforeEach, describe, expect, it } from "vitest";
import { demoCatalog } from "@/content/catalog";
import { storeMetrics } from "@/db/schema";
import type { GeneralProfit } from "@/features/contabilidad/ganancia";
import { registerExpense } from "@/features/contabilidad/service";
import { saveProductCost } from "@/features/costos/product-costs";
import { setManualRate } from "@/features/fx/service";
import { registerSale, voidSale } from "@/features/sales/service";
import { businessKpis, kpiPeriods, salesKpis } from "@/features/ventas/kpis";
import type { SaleListRow } from "@/features/ventas/listado";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const at = (d: string) => Date.parse(`${d}T12:00:00-03:00`);
const december = { from: "2026-12-01", to: "2026-12-31" };
const none: GeneralProfit = { soldMinor: 0, costMinor: 0, estimatedMinor: 0, otherMinor: 0, pendingMinor: 0, pendingProducts: [], profitMinor: 0 };
const row = (day: string, customerId: string | null, subtotalArs: number, outstandingArs = 0) => ({ day, customerId, subtotalArs, outstandingArs, collectedArs: subtotalArs }) as SaleListRow;

describe("períodos", () => {
  it("compara el mes en curso con los mismos días y un mes cerrado con el anterior entero", () => {
    expect(kpiPeriods("2026-12", "2026-12-23")).toMatchObject({ current: true, period: december, previous: { from: "2026-11-01", to: "2026-11-23" } });
    expect(kpiPeriods("2027-03", "2027-03-30").previous).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(kpiPeriods("2026-11", "2026-12-23")).toMatchObject({ current: false, previous: { from: "2026-10-01", to: "2026-10-31" } });
    expect(kpiPeriods("2027-01", "2027-01-05").previous).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });
});

describe("ventas y clientes", () => {
  it("un cobro de más no tapa lo que falta en otra operación, y las ventas sin cliente no se atribuyen a nadie", () => {
    const k = salesKpis([row("2026-12-02", "a", 600, 0), row("2026-12-03", "b", 200, 200), row("2026-12-04", null, 200, 0), row("2026-11-04", "z", 9_000)], { ...none, costMinor: 400, profitMinor: 600 }, december);
    expect(k).toMatchObject({ operations: 3, billed: 1_000, profit: 600, collected: 800, collectedShare: 80, top: { id: "a", minor: 600, share: 60 }, customers: 2, withoutCustomer: 1 });
  });
  it("vuelve quien ya había comprado otro día, no quien hizo dos operaciones el mismo día", () => {
    const k = salesKpis([row("2026-11-04", "a", 1), row("2026-12-02", "a", 1), row("2026-12-05", "b", 1), row("2026-12-05", "b", 1), row("2026-12-06", "c", 1), row("2026-12-09", "c", 1), row("2027-01-02", "b", 1)], none, december);
    expect(k).toMatchObject({ customers: 3, returning: 2 });
  });
  it("sin ventas no inventa porcentajes", () => {
    expect(salesKpis([], none, december)).toMatchObject({ billed: 0, collectedShare: null, top: null, returningShare: null });
  });
});

describe("tablero completo", () => {
  let db: TestDb;
  beforeEach(async () => { db = await openTestDb({ max: 5 }); });
  it("suma ventas vigentes, gastos y visitas del período", async () => {
    await setManualRate(db, 1000, actor, null);
    const id = demoCatalog.products.find((p) => (p.stockQuantity ?? 0) >= 5 && p.active)!.id;
    await saveProductCost(db, { productId: id, currency: "ARS", amountMinor: 40_000, expectedVersion: 0 }, actor.email);
    const sell = (soldOn: string, n: number) => registerSale(db, { items: [{ productId: id, quantity: 1, unitPriceMinor: 100_000 }], idempotencyKey: `prueba-kpi-000000${n}`, paymentMethod: "efectivo", soldOn }, actor, { products: demoCatalog.products, now: at("2026-12-20") });
    await sell("2026-11-10", 1); await sell("2026-11-28", 2); await sell("2026-12-10", 3);
    await voidSale(db, (await sell("2026-12-11", 4)).sale.id, "Prueba", actor);
    await registerExpense(db, { idempotencyKey: "prueba-kpi-gasto-01", spentAt: at("2026-12-05"), amountMinor: 30_000, description: "Bolsas", paymentMethod: "tarjeta" }, actor.email);
    const seen = (n: number, visitor: string, kind: string, day: string) => ({ id: `m${n}`, visitor, kind, productId: "", source: "inicio", quantity: 1, createdAt: at(day) });
    await db.insert(storeMetrics).values([seen(1, "x", "page", "2026-12-18"), seen(2, "x", "page", "2026-12-18"), seen(3, "y", "page", "2026-12-18"), seen(4, "x", "add", "2026-12-18"), seen(5, "x", "submit", "2026-12-18")]);
    const k = await businessKpis(db, "2026-12", at("2026-12-20"));
    expect(k).toMatchObject({ firstMonth: "2026-11", hasPrevious: true, sales: { now: { billed: 100_000, profit: 30_000, withoutCustomer: 1 }, before: { billed: 100_000 } },
      delivery: { now: { count: 0, average: null }, open: 0, oldest: null }, visits: { now: { visits: 2, carts: 1, orders: 1, share: 50 }, before: { share: null }, since: "2026-12-18" }, goods: { incomingMinor: 0, days: null } });
  });
});
