import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { costPurchaseItems, costPurchases, inquiryLines, orderTracks, shipments } from "@/db/schema";
import { saveProductChange } from "@/features/catalog/overrides";
import { profitProducts } from "@/features/costos/profit";
import { isSamurai } from "@/features/costos/samurai";
import { saveKiloRate } from "@/features/costos/samurai-rate";
import { confirmPurchase, createPurchase } from "@/features/costos/service";
import { profitWorkbook } from "@/features/costos/sheet-excel";
import { profitGoal, profitView } from "@/features/costos/sheet-views";
import { setManualRate } from "@/features/fx/service";
import { spendingReport } from "@/features/contabilidad/spending";
import { createDispatchFromLines } from "@/features/importaciones/dispatch-lines";
import { assignPurchaseUnits, effectiveWholesaleCosts, orderLinkedCosts } from "@/features/importaciones/order-assignments";
import { assignStockSource } from "@/features/importaciones/stock-sources";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment } from "@/features/pedidos/pagos";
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

describe("Samurai: ganancia del pedido mayorista y cierre de la compra", () => {
  /** Pedido mayorista de `quantity` cajas con la seña paga y las unidades de la compra asignadas. */
  async function order(p: { itemId: number }, quantity: number) {
    const { reference } = await createManualWholesaleOrder(db, { contactName: "Cliente ficticio", amountUsdMinor: 20_000, rateMinor: 100_000, note: null, lines: [{ productId: CAJA, quantity }], idempotencyKey: key() }, actor, T);
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, reference));
    await confirmPayment(db, reference, { kind: "sena", method: "transferencia", amountMinor: senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T);
    const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
    await assignPurchaseUnits(db, { inquiryId: reference, orderLineId: line.id, itemId: p.itemId, quantity, idempotencyKey: key() }, actor, T);
    return reference;
  }
  /** Despacho a Argentina (o a Miami) de unidades ya asignadas; importes en centavos de dólar a $1.000. */
  async function send(p: { itemId: number }, quantity: number, leg: "miami" | "argentina", freightUsd: number | null, customsUsd: number | null = null) {
    const sh = await createDispatchFromLines(db, { label: `Tramo ${leg}`, idempotencyKey: key(), leg, lines: [{ itemId: p.itemId, quantity, expectedPending: quantity }] }, actor, T);
    await db.update(shipments).set({ status: leg === "miami" ? "recibido_origen" : "en_transito", freightMinor: freightUsd === null ? null : freightUsd * 1_000, customsMinor: customsUsd === null ? null : customsUsd * 1_000 }).where(eq(shipments.id, sh.id));
    return sh.id;
  }
  const linked = async (id: string) => { const c = (await orderLinkedCosts(db, [id])).get(id)!, u = (v: number | null) => v === null ? null : v / 1_000; return [u(c.merchMinor), u(c.freightMinor), u(c.customsMinor)]; };
  const closed = async (p: { id: string; itemId: number }) => { await confirmPurchase(db, p.id, actor, T); return (await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, p.itemId)))[0].finalUnitCostMinor! / 1_000; };

  it("suma la factura y el envío a Argentina; el pedido y el cierre dan lo mismo que la pantalla de Costos", async () => {
    const p = await buy("Samurai Sword Tokyo", 2, 5_000, invoice), id = await order(p, 2);
    expect(await linked(id)).toEqual([10_400, null, 1_000]); // sin el envío por kilo no se da por completo
    await expect(confirmPurchase(db, p.id, actor, T)).rejects.toMatchObject({ code: "order_rule", message: expect.stringContaining("envío a Argentina") });
    const sh = await send(p, 2, "argentina", null);
    expect(await linked(id)).toEqual([10_400, null, 1_000]);
    await expect(confirmPurchase(db, p.id, actor, T)).rejects.toMatchObject({ code: "order_rule" });
    await db.update(shipments).set({ freightMinor: 2_800_000 }).where(eq(shipments.id, sh));
    expect(await linked(id)).toEqual([10_400, 4_800, 1_000]); // 20 de la factura + 28 por kilo
    expect(usd((await load()).samurai!.cost)).toBe(8_100);
    expect(await closed(p)).toBe(8_100);
    expect(await linked(id)).toEqual([10_400, 4_800, 1_000]); // cerrar no cambia el pedido
  });

  it("no suma dos veces el tramo a Miami que repite la factura", async () => {
    const p = await buy("Samurai Sword Tokyo", 2, 5_000, invoice), id = await order(p, 2);
    await send(p, 2, "miami", 2_000, 1_000);
    expect(await linked(id)).toEqual([10_400, null, 1_000]);
    await send(p, 2, "argentina", 2_800);
    expect(await linked(id)).toEqual([10_400, 4_800, 1_000]);
    expect(await closed(p)).toBe(8_100);
  });

  it("toma como envío por kilo el importe distinto cargado en el tramo a Miami de una compra con todo incluido", async () => {
    const p = await buy("SAMURASWORDSHOP", 2, 6_000), id = await order(p, 2);
    await send(p, 2, "miami", 2_800);
    await send(p, 2, "argentina", null);
    expect(await linked(id)).toEqual([12_000, 2_800, 0]);
    expect(await closed(p)).toBe(7_400);
  });

  it("si la factura en yenes no trae envío, exige el tramo hasta EE. UU.", async () => {
    const p = await buy("Samurai Sword Tokyo", 2, 5_000);
    await db.update(costPurchases).set({ currency: "JPY" }).where(eq(costPurchases.id, p.id));
    const id = await order(p, 2);
    await send(p, 2, "argentina", 2_800);
    expect((await linked(id))[1]).toBeNull();
    await expect(confirmPurchase(db, p.id, actor, T)).rejects.toMatchObject({ message: expect.stringContaining("Estados Unidos") });
  });

  it("los demás proveedores siguen igual: el despacho reemplaza al envío y los impuestos de la compra", async () => {
    const p = await buy("Taobao", 2, 5_000, invoice), id = await order(p, 2);
    await send(p, 2, "argentina", 2_800, 600);
    expect(await linked(id)).toEqual([10_400, 2_800, 600]);
    expect(await closed(p)).toBe(6_900);
  });

  /** Un solo tramo con varias compras adentro. */
  async function together(list: Array<{ p: { itemId: number }; quantity: number }>, freightUsd: number) {
    const sh = await createDispatchFromLines(db, { label: "Tramo compartido", idempotencyKey: key(), leg: "miami", lines: list.map(({ p, quantity }) => ({ itemId: p.itemId, quantity, expectedPending: quantity })) }, actor, T);
    await db.update(shipments).set({ status: "recibido_origen", freightMinor: freightUsd * 1_000 }).where(eq(shipments.id, sh.id));
  }
  const freightOf = async (id: string) => (await linked(id))[1];

  it("dos compras en el mismo tramo a Miami que repite sus facturas: se compara el total, no cada renglón", async () => {
    const a = await buy("Samurai Sword Tokyo", 2, 5_000, [cost("envio", 2_000_000), cost("impuestos", 0)]), b = await buy("Samurai Sword Tokyo", 2, 5_000, [cost("envio", 3_200_000), cost("impuestos", 0)]);
    const [oa, ob] = [await order(a, 2), await order(b, 2)];
    await together([{ p: a, quantity: 2 }, { p: b, quantity: 2 }], 5_200); // 20 + 32, repartido 13 por caja
    expect([await freightOf(oa), await freightOf(ob)]).toEqual([null, null]); // no da por pagado el envío a Argentina
    await send(a, 2, "argentina", 2_800); await send(b, 2, "argentina", 2_800);
    expect([await freightOf(oa), await freightOf(ob)]).toEqual([4_800, 6_000]);
    expect([await closed(a), await closed(b)]).toEqual([7_400, 8_000]);
    expect(usd((await load()).samurai!.cost)).toBe(7_700);
  });

  it("un tramo a Miami en 0 no da por pagado el envío a Argentina", async () => {
    const p = await buy("SAMURASWORDSHOP", 2, 6_000), id = await order(p, 2);
    await send(p, 2, "miami", 0); const sh = await send(p, 2, "argentina", null);
    expect(await freightOf(id)).toBeNull();
    expect((await load()).samurai).toMatchObject({ basis: "estimado", missing: ["envío a Argentina"] });
    await expect(confirmPurchase(db, p.id, actor, T)).rejects.toMatchObject({ code: "order_rule" });
    await db.update(shipments).set({ freightMinor: 0 }).where(eq(shipments.id, sh)); // un 0 en el despacho a Argentina sí es definitivo
    expect(await closed(p)).toBe(6_000);
  });

  it("varios tramos parciales pesan por sus unidades, igual en Costos y en el cierre", async () => {
    const p = await buy("SAMURASWORDSHOP", 4, 6_000), id = await order(p, 4);
    for (let i = 0; i < 2; i++) {
      const sh = await createDispatchFromLines(db, { label: `Parcial ${i}`, idempotencyKey: key(), leg: "miami", lines: [{ itemId: p.itemId, quantity: 2, expectedPending: 4 - i * 2 }] }, actor, T);
      await db.update(shipments).set({ status: "recibido_origen", freightMinor: 2_800_000 }).where(eq(shipments.id, sh.id)); // 14 por caja
      if (!i) expect((await load()).samurai!.basis).toBe("estimado"); // la mitad todavía no tiene su envío
    }
    await send(p, 4, "argentina", null);
    expect(await freightOf(id)).toBe(5_600);
    expect(usd((await load()).samurai!.cost)).toBe(7_400);
    expect(await closed(p)).toBe(7_400);
  });

  it("en yenes sin envío facturado, el tramo a EE. UU. tiene que cubrir todas las unidades", async () => {
    const p = await buy("Samurai Sword Tokyo", 4, 5_000);
    await db.update(costPurchases).set({ currency: "JPY" }).where(eq(costPurchases.id, p.id));
    const id = await order(p, 4), legs: string[] = [];
    for (let i = 0; i < 2; i++) {
      const sh = await createDispatchFromLines(db, { label: `A Miami ${i}`, idempotencyKey: key(), leg: "miami", lines: [{ itemId: p.itemId, quantity: 2, expectedPending: 4 - i * 2 }] }, actor, T);
      await db.update(shipments).set({ status: "recibido_origen", freightMinor: i ? null : 2_000_000 }).where(eq(shipments.id, sh.id)); legs.push(sh.id);
    }
    await send(p, 4, "argentina", 5_600);
    expect(await freightOf(id)).toBeNull();
    expect((await load()).samurai!.basis).not.toBe("promedio");
    await expect(confirmPurchase(db, p.id, actor, T)).rejects.toMatchObject({ message: expect.stringContaining("Estados Unidos") });
    await db.update(shipments).set({ freightMinor: 2_000_000 }).where(eq(shipments.id, legs[1]));
    expect(await freightOf(id)).toBe(9_600); // 4 × (10 + 14)
    expect(usd((await load()).samurai!.cost)).toBe(7_400);
    expect(await closed(p)).toBe(7_400);
  });

  it("Contabilidad cuenta la factura y el envío a Argentina, y una sola vez el tramo a Miami que la repite", async () => {
    const p = await buy("Samurai Sword Tokyo", 2, 5_000, invoice);
    await order(p, 2);
    await send(p, 2, "miami", 2_000, 1_000); await send(p, 2, "argentina", 2_800, 0);
    const row = (await spendingReport(db, {})).purchaseDetails.find((r) => r.id === p.id)!;
    expect([row.products, row.shipping, row.customs, row.other, row.total].map((v) => v / 1_000)).toEqual([10_000, 4_800, 1_000, 400, 16_200]);
    const taobao = await buy("Taobao", 2, 5_000, invoice);
    await order(taobao, 2); await send(taobao, 2, "argentina", 2_800, 600);
    const other = (await spendingReport(db, {})).purchaseDetails.find((r) => r.id === taobao.id)!;
    expect([other.shipping, other.customs].map((v) => v / 1_000)).toEqual([2_800, 600]);
  });

  it("los impuestos en $0 de Samurai no reemplazan una aduana cargada a mano", async () => {
    const p = await buy("SAMURASWORDSHOP", 1, 6_000), id = await order(p, 1);
    const own = (await orderLinkedCosts(db, [id])).get(id), manual = [{ category: "aduana", amountMinor: 500, voidedAt: null }] as never;
    for (const reconciled of [[], ["aduana"]]) expect(effectiveWholesaleCosts(manual, own, reconciled, id)).toMatchObject({ conflicts: [], replaced: [] });
  });
});
