import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { costPurchaseItems, shipments } from "@/db/schema";
import { saveProductChange } from "@/features/catalog/overrides";
import { profitProducts } from "@/features/costos/profit";
import { isSamurai } from "@/features/costos/samurai";
import { saveKiloRate } from "@/features/costos/samurai-rate";
import { createPurchase } from "@/features/costos/service";
import { profitWorkbook } from "@/features/costos/sheet-excel";
import { profitGoal, profitView } from "@/features/costos/sheet-views";
import { setManualRate } from "@/features/fx/service";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja", T = Date.now() - 10 * 86_400_000;
let db: TestDb, n = 0;
const key = () => `costo-samurai-${String(++n).padStart(8, "0")}`;
const cost = (kind: string, amountMinor: number) => ({ kind, amountMinor, currency: "ARS", certainty: "definitivo", allocation: "unidades" });
/** Dólar a $1.000 en todas las compras: US$ 1 = 100.000 centavos de peso. */
async function buy(supplier: string, quantity: number, usdMinor: number, expenses: unknown[] = []) {
  const { id } = await createPurchase(db, { supplier, purchasedAt: T, currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: usdMinor }], expenses, idempotencyKey: key() } as never, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { id, itemId: item.id };
}
/** Despacho de todas las unidades con el envío cargado. */
async function ship(p: { itemId: number }, quantity: number, leg: "miami" | "argentina", freightUsd: number) {
  if (leg === "argentina") await assignStockSource(db, { itemId: p.itemId, shipmentId: null, productId: CAJA, expected: 0, free: quantity, target: quantity });
  const sh = await createDispatchFromLines(db, { label: `Despacho ${leg}`, idempotencyKey: key(), leg, lines: [{ itemId: p.itemId, quantity, expectedPending: quantity }] }, actor, T);
  await db.update(shipments).set({ freightMinor: freightUsd * 1_000, freightUsdMinor: freightUsd, freightRate10k: 10_000_000 }).where(eq(shipments.id, sh.id));
}
const invoice = [cost("envio", 2_000_000), cost("impuestos", 1_000_000), cost("otros", 400_000)]; // por 2 u.: 10 + 5 + 2 c/u
const usd = (v: { usd: number | null } | null | undefined) => v?.usd == null ? null : Math.round(v.usd);
const load = async () => { const s = await profitProducts(db), of = (rows: typeof s.rows) => rows.find((r) => r.id === CAJA); return { all: of(s.rows)!, samurai: of(s.samurai), resto: of(s.resto), sheet: s }; };

beforeEach(async () => {
  db = await openTestDb({ max: 5 }); n = 0;
  await setManualRate(db, 1_000, actor, null);
  await saveProductChange(db, catalog.products, CAJA, { expectedVersion: 0, priceUsdMinor: 20_000 }, actor);
});

describe("Costos: Samurai aparte del resto", () => {
  it("reconoce los dos nombres con los que se cargó el proveedor", () => {
    expect(["Samurai Sword Tokyo", "SAMURASWORDSHOP", "samurai (prueba)", "Taobao", "RESEALED"].map(isSamurai)).toEqual([true, true, true, false, false]);
  });

  it("junta lo pagado hasta EE. UU. y solo pide el envío a Argentina, nunca impuestos", async () => {
    const p = await buy("Samurai Sword Tokyo", 2, 5_000, invoice);
    let r = await load();
    expect(r.resto).toBeUndefined();
    expect(usd(r.samurai!.bought!.samurai!.landed)).toBe(6_700); // 50 + 10 + 5 + 2
    expect(r.samurai).toMatchObject({ basis: "estimado", missing: ["envío a Argentina"] });
    await ship(p, 2, "argentina", 2_000);
    r = await load(); // el envío del despacho se suma: no reemplaza al de la factura
    expect(r.samurai).toMatchObject({ basis: "promedio", missing: [] });
    expect(usd(r.samurai!.bought!.samurai!.usFreight)).toBe(1_000);
    expect(usd(r.samurai!.bought!.samurai!.argentina.value)).toBe(1_000);
    expect(usd(r.samurai!.cost)).toBe(7_700);
    expect(usd(r.all.cost)).toBe(7_700);
  });

  it("el tramo a Miami que repite el envío de la factura no se suma dos veces; el que no, es el envío por kilo", async () => {
    const same = await buy("Samurai Sword Tokyo", 2, 5_000, invoice);
    await ship(same, 2, "miami", 2_000);
    let r = await load();
    expect(usd(r.samurai!.bought!.samurai!.landed)).toBe(6_700);
    expect(r.samurai!.bought!.samurai!.argentina).toMatchObject({ missing: false, estimated: true });
    const kilo = await buy("SAMURASWORDSHOP", 1, 6_000);
    await ship(kilo, 1, "miami", 1_400);
    r = await load();
    expect(r.samurai!.basis).toBe("promedio");
    expect(usd(r.samurai!.cost)).toBe(7_400);
    // El historial compara lo pagado con todo incluido (67 y 60), no el precio suelto de la factura (50).
    expect(r.samurai!.average!.history.entries.map((e) => usd(e.goods)).sort()).toEqual([6_000, 6_700]);
  });

  it("estima el envío a USD 38 el kilo, deja cambiar la tarifa y usa el exacto al cargar el despacho", async () => {
    const p = await buy("SAMURASWORDSHOP", 2, 6_000);
    const one = async () => (await load()).samurai!;
    let r = await one();
    const grams = r.bought!.samurai!.grams;
    expect(grams).toBeGreaterThan(0);
    expect(r).toMatchObject({ basis: "estimado", missing: ["envío a Argentina"], average: { complete: false, estimated: true, completeUnits: 0 } });
    expect(r.bought!.samurai!.argentina.value!.usd).toBeCloseTo(grams * 3.8, 6); // centavos: kg × 3.800
    expect(r.cost!.usd).toBeCloseTo(6_000 + grams * 3.8, 6);
    await saveKiloRate(db, { price: "40,5" }, actor.email);
    expect((await one()).bought!.samurai!.argentina.value!.usd).toBeCloseTo(grams * 4.05, 6);
    for (const price of ["", "0", "-3", "abc", "5000"]) await expect(saveKiloRate(db, { price }, actor.email)).rejects.toMatchObject({ status: 400 });
    await ship(p, 2, "argentina", 3_000);
    r = await one();
    expect(r).toMatchObject({ basis: "promedio", missing: [] });
    expect(r.bought!.samurai!.argentina.estimated).toBe(false);
    expect(usd(r.cost)).toBe(7_500);
  });

  it("un producto comprado en los dos lados figura en ambas planillas, cada una con su costo, y una sola vez en el total", async () => {
    await ship(await buy("SAMURASWORDSHOP", 1, 6_000), 1, "argentina", 1_000);
    await buy("Taobao", 3, 4_000, [cost("envio", 1_500_000), cost("impuestos", 1_500_000)]);
    const r = await load();
    expect([usd(r.samurai!.cost), usd(r.resto!.cost), usd(r.all.cost)]).toEqual([7_000, 5_000, 5_500]);
    expect([r.samurai!.average!.elsewhere, r.resto!.average!.elsewhere]).toEqual([true, true]);
    expect(r.resto!.bought!.samurai).toBeNull();
    expect(r.sheet.rows.filter((x) => x.id === CAJA)).toHaveLength(1);
    const goals = profitGoal("57", "0"), view = (rows: typeof r.sheet.rows) => profitView(rows, { q: "", mode: "mios", ...goals });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await profitWorkbook(view(r.sheet.rows), 10_000_000, goals, T, view(r.sheet.samurai)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Samurai")!, head = ws.getRow(1).values as string[], cell = (h: string) => ws.getRow(2).getCell(head.indexOf(h)).value;
    expect([cell("Pagado a Samurai (USD)"), cell("Envío a Argentina por kilo (USD)"), cell("Costo c/u (USD)")]).toEqual([60, 10, 70]);
  });
});
