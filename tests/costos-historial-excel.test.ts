import { adminSettings } from "@/db/schema";
import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { saveProductChange } from "@/features/catalog/overrides";
import { averageCostSheet } from "@/features/costos/average-sheet";
import { costHistory, type HistoryPurchase } from "@/features/costos/cost-history";
import { profitProducts } from "@/features/costos/profit";
import { createPurchase } from "@/features/costos/service";
import { costsWorkbook, incomingWorkbook, profitWorkbook } from "@/features/costos/sheet-excel";
import { filterCosts, incomingGuesses, profitGoal, profitView } from "@/features/costos/sheet-views";
import { setManualRate } from "@/features/fx/service";
import { incomingProfit } from "@/features/importaciones/incoming-profit";
import { setIncomingSince } from "@/features/importaciones/incoming-since";
import { openTestDb, type TestDb } from "./helpers/pg";

const usd = (n: number) => ({ usd: n, ars: n * 1_000 });
const buy = (at: number, goods: number, total: number, complete = true): HistoryPurchase => ({ id: `c${at}`, title: `Compra ${at}`, at, units: 1, goods: usd(goods), total: usd(total), complete });

describe("Historial de costo", () => {
  it("compara el costo final solo entre compras completas; si no, el precio de compra", () => {
    const h = costHistory([buy(1, 5_000, 8_000), buy(3, 6_600, 6_600, false), buy(2, 6_000, 10_000)], usd(50_000));
    expect(h.entries.map((e) => e.id)).toEqual(["c3", "c2", "c1"]);
    expect(h.entries[0].change).toMatchObject({ basis: "goods", pct: 10 });
    expect(h.entries[1].change).toMatchObject({ basis: "total", pct: 25 });
    expect(h.entries[2].change).toBeNull();
    expect(h).toMatchObject({ trend: "up", review: null }); // el precio todavía alcanza
  });
  it("marca el precio para revisar solo si subió y no llega al 57 %", () => {
    expect(costHistory([buy(1, 4_000, 8_000), buy(2, 5_000, 10_000)], usd(20_000)).review).toEqual({ margin: 50, complete: true, suggestedUsdMinor: 23_300 });
    expect(costHistory([buy(1, 4_000, 8_000), buy(2, 5_000, 10_000, false)], usd(20_000)).review).toEqual({ margin: 50, complete: false, suggestedUsdMinor: null });
    expect(costHistory([buy(1, 5_000, 10_000), buy(2, 4_000, 9_000)], usd(20_000))).toMatchObject({ trend: "down", review: null });
    expect(costHistory([buy(2, 5_000, 10_000)], usd(12_000))).toMatchObject({ trend: null, review: null });
    expect(costHistory([buy(1, 4_000, 8_000), { ...buy(2, 0, 0, false), goods: null }], usd(12_000))).toMatchObject({ trend: null, review: null });
  });
});

describe("Descarga en Excel", () => {
  const actor = { id: "admin", email: "admin@example.test" }, CAJA = "storm-caja", DAY = 86_400_000, T = Date.UTC(2026, 11, 1, 15);
  let db: TestDb;
  const cost = (kind: string, amountMinor: number) => ({ kind, amountMinor, currency: "ARS", certainty: "definitivo", allocation: "unidades" });
  const purchase = (at: number, quantity: number, unit: number, expenses: unknown[]) => createPurchase(db, { supplier: "Agente (prueba)", purchasedAt: at, currency: "USD", rateToArs10k: 10_000_000, usdToArs10k: 10_000_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: unit }], expenses, idempotencyKey: `historial-excel-${at}` } as never, actor, at, { managedImport: true });
  const open = async (file: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(file as unknown as ArrayBuffer); return wb; };
  const cell = (ws: ExcelJS.Worksheet, header: string, row = 2) => ws.getRow(row).getCell((ws.getRow(1).values as string[]).indexOf(header)).value;
  beforeEach(async () => {
    db = await openTestDb({ max: 5 });
    await setManualRate(db, 1_500, actor, null);
    await saveProductChange(db, catalog.products, CAJA, { expectedVersion: 0, priceUsdMinor: 20_000 }, actor);
    await setIncomingSince(db, { since: "2020-01-01" }, actor.email);
    await purchase(T, 1, 7_000, [cost("envio", 1_000_000)]);
    await purchase(T + DAY, 2, 8_000, [cost("envio", 2_000_000), cost("impuestos", 1_000_000)]);
    await purchase(T + 2 * DAY, 1, 10_000, [cost("envio", 1_000_000), cost("impuestos", 500_000)]);
  });

  it("prioriza costos completos y aplica la oferta antes de simular descuentos", async () => {
    await db.insert(adminSettings).values({key: "store_offers", value: JSON.stringify({[CAJA]: {currency:"usd",priceMinor:10000,baseMinor:20000,until:"2099-12-31",pct:50,at:T}}),updatedAt:T,updatedByEmail:actor.email});
    const { rows } = await profitProducts(db);
    const storm = rows.find(r => r.id === CAJA)!;
    expect(storm.price?.usd).toBe(10000);
    expect(storm.offerUntil).toBe("2099-12-31");
    const complete = {...storm, average: {...storm.average!, completeUnits:4}, cost:usd(8100)};
    const sample = [storm,complete,{...complete,cost:usd(8000)},{...complete,cost:null},{...complete,basis:"manual" as const,cost:usd(12000)}];
    const options = {q:"storm",mode:"riesgo" as const,...profitGoal("57","0")};
    const view = profitView(sample,options);
    expect(view.map(r=>r.confirmed)).toEqual([true,false,false]);
    expect(view.map(r=>r.cost?.usd)).toEqual([8100,12000,storm.cost?.usd]);
    expect(profitView(sample,{...options,...profitGoal("57","0","15")})).toHaveLength(2);
    expect(profitView(sample,{...options,...profitGoal("57","10")})).toHaveLength(4);
  });

  it("Costos: importes numéricos, faltantes escritos y el historial en otra hoja", async () => {
    const { rows, rate10k } = await averageCostSheet(db);
    const wb = await open(await costsWorkbook(filterCosts(rows, { q: "", view: "revisar" }), rate10k));
    const ws = wb.getWorksheet("Costos")!, history = wb.getWorksheet("Historial de compras")!;
    expect(ws.rowCount).toBe(2);
    expect(cell(ws, "Costo promedio c/u (USD)")).toBe(101.67); // (2×95 + 115) / 3
    expect(cell(ws, "Estado del costo")).toBe("Completo en 3 de 4 unidades");
    expect(cell(ws, "Cambio de la última compra")).toBe(21); // 115 contra 95
    expect(cell(ws, "Precio para revisar")).toBe("Sí");
    expect(history.rowCount).toBe(4);
    expect([2, 3, 4].map((r) => cell(history, "Costo c/u (USD)", r))).toEqual([115, 95, 80]);
    expect([2, 3, 4].map((r) => cell(history, "Qué se compara", r))).toEqual(["Costo final", "Precio de compra", null]);
    expect((cell(history, "Fecha", 4) as Date).toISOString().slice(0, 10)).toBe("2026-12-01");
  });

  it("Stock en camino y Precios: mismos números que la pantalla y total que se recalcula", async () => {
    const incoming = await incomingProfit(db, ...incomingGuesses({ impuestos: "5" }));
    const row = incoming.rows.find((r) => r.productId === CAJA)!;
    const ws = (await open(await incomingWorkbook(incoming.rows, incoming.rate10k))).getWorksheet("Stock en camino")!;
    expect(cell(ws, "Unidades")).toBe(4);
    expect(cell(ws, "Costo c/u (USD)")).toBe(Math.round(row.cost.usd!) / 100);
    expect(cell(ws, "Estado del costo")).toBe("Estimado");
    expect(cell(ws, "Ganancia total ($)", 3)).toMatchObject({ formula: expect.stringMatching(/^SUBTOTAL\(109,/), result: row.profitMinor! * 4 / 100 });

    const { rows, rate } = await profitProducts(db), goals = profitGoal("57", "10");
    const seen = profitView(rows, { q: "storm", mode: "costo", ...goals });
    const prices = (await open(await profitWorkbook(seen, rate, goals))).getWorksheet("Precios y rentabilidad")!;
    expect(prices.rowCount).toBe(seen.length + 2);
    expect(cell(prices, "Venta con 10 % menos (USD)")).toBe(180);
    expect(cell(prices, "Ganancia c/u (USD)")).toBe(78.33);
  });
});
