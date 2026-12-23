import { beforeEach, describe, expect, it } from "vitest";
import { demoCatalog } from "@/content/catalog";
import { cardCharges } from "@/db/schema";
import { cashSpending } from "@/features/contabilidad/ganancia";
import { registerExpense } from "@/features/contabilidad/service";
import { createCard, createCycle, importCharges, registerExpenseFromCharge, setChargeFlags } from "@/features/contabilidad/tarjetas";
import { profitReport } from "@/features/costos/service";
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

describe("gastos de tarjeta para la ganancia", () => {
  it("cuenta cada consumo del negocio una sola vez, sin los personales ni los descartados", async () => {
    await setManualRate(db, 1000, actor, null);
    const { cardId } = await createCard(db, { alias: "Visa", last4: "4242" });
    const { cycleId } = await createCycle(db, { idempotencyKey: key(), cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, actor.email);
    const row = (occurredOn: string, description: string, amountMinor: number, currency = "ARS") => ({ occurredOn, description, amountMinor, currency, kind: "consumo" });
    await importCharges(db, { cycleId, idempotencyKey: key(), rows: [row("2026-12-01", "PROVEEDOR", 10_000, "USD"), row("2026-12-02", "CAJAS", 500_000), row("2026-12-03", "SUPER", 90_000), row("2026-12-04", "REPETIDO", 70_000), row("2026-11-30", "OTRO MES", 30_000)] }, actor.email);
    const charges = await db.select().from(cardCharges);
    const id = (d: string) => charges.find((c) => c.description === d)!.id;
    await setChargeFlags(db, { cycleId, chargeId: id("SUPER"), personal: true });
    await setChargeFlags(db, { cycleId, chargeId: id("REPETIDO"), discard: true });
    const expected = { cardMinor: 10_000_000 + 500_000, unconverted: 0 };
    expect(await cashSpending(db, december)).toMatchObject(expected);
    await registerExpenseFromCharge(db, { cycleId, chargeId: id("CAJAS"), description: "Cajas", category: "general", spentAt: at("2026-12-02") }, actor.email);
    expect(await cashSpending(db, december)).toMatchObject(expected);
    await registerExpense(db, { idempotencyKey: key(), spentAt: at("2026-12-05"), amountMinor: 200_000, description: "Bolsas", paymentMethod: "efectivo" }, actor.email);
    expect(await cashSpending(db, december)).toEqual(expected); // un gasto en efectivo no se resta de la ganancia
    await registerExpense(db, { idempotencyKey: key(), spentAt: at("2026-12-06"), amountMinor: 50_000, description: "Cinta", paymentMethod: "tarjeta" }, actor.email);
    expect(await cashSpending(db, december)).toMatchObject({ cardMinor: 10_550_000 });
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
