import { and, eq, like } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costExpenses, costPurchaseItems, importTransitParcels, inquiryLines, orderEvents, orderTracks, shipments } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { createDispatchFromLines, dispatchablePurchases, setTransitParcel } from "@/features/importaciones/dispatch-lines";
import { assignPurchaseUnits, orderLinkedCosts, shipmentSplits } from "@/features/importaciones/order-assignments";
import { purchaseDependencies } from "@/features/importaciones/purchase-delete";
import { updateShipmentCosts, updateShipmentStatus } from "@/features/pedidos/envios";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment } from "@/features/pedidos/pagos";
import { lineProgress } from "@/features/pedidos/service";
import { saveNextLeg, nextLegs } from "@/features/importaciones/miami-next";
import { trackedCosts } from "@/features/costos/tracked";
import { investRanking } from "@/features/ventas/inversion";
import { saveProductSize, loadSizes, defaultSize } from "@/features/costos/product-size";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Tanda del 06/12/2026 (2): compras en yenes y ruta Japón → Miami → Argentina con costos por tramo. Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
const T = Date.now() - 10 * DAY;
let db: TestDb;
let n = 0;
const key = () => `compras-miami-${String(++n).padStart(8, "0")}`;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function code(p: Promise<unknown>) {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}

async function order(name: string, lines: Array<{ productId: string; quantity: number }>) {
  const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines, idempotencyKey: key() }, actor, T);
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, reference));
  await confirmPayment(db, reference, { kind: "sena", method: "transferencia", amountMinor: senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T);
  const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  return { id: reference, line: (productId: string) => ls.find((l) => l.productId === productId)!.id };
}

/** Compra en yenes: ¥ por unidad, 150 ¥ por USD, $1.372,50 por USD → $9,15 por yen. */
const yen = (items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>, extra: Record<string, unknown> = {}) => ({
  supplier: "Proveedor Japón (prueba)", reference: `JP-${n}`, purchasedAt: T, currency: "JPY", rateToArs10k: 91_500, rmbPerUsd10k: 1_500_000, usdToArs10k: 13_725_000,
  items, expenses: [], idempotencyKey: key(), ...extra,
});
async function purchase(body: Record<string, unknown>) {
  const { id } = await createPurchase(db, body, actor, T, { managedImport: true });
  const rows = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
  return { id, item: (i = 0) => rows[i].id };
}
const leg = (label: string, lines: Array<{ itemId: number; quantity: number; expectedPending: number }>, kind: "miami" | "argentina", k = key()) =>
  createDispatchFromLines(db, { label, idempotencyKey: k, lines, leg: kind }, actor, T + DAY);
const status = (shipmentId: string, s: string, at: number, idempotencyKey = key()) => updateShipmentStatus(db, shipmentId, { status: s, occurredAt: at, idempotencyKey }, actor, at);
const pendingOf = async (purchaseId: string, kind: "miami" | "argentina" = "argentina") => (await dispatchablePurchases(db, kind)).find((p) => p.id === purchaseId)?.items[0];

describe("Compras en yenes", () => {
  it("convierte a pesos con la cotización por yen y calcula la comisión pagada en USD", async () => {
    // 2 cajas a ¥15.000 = ¥30.000 = USD 200; se pagaron USD 210 → USD 10 de comisión a $1.372,50.
    const p = await purchase(yen([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 1_500_000 }], { paidUsdMinor: 21_000 }));
    const [row] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, p.id));
    expect(row.unitPriceOriginalMinor).toBe(1_500_000);
    const expenses = await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, p.id));
    expect(expenses.map((e) => [e.kind, e.amountMinor])).toEqual([["comisiones_compra", 1_372_500]]);
    // Una cotización en yenes por dólar fuera de rango (por ejemplo, la de yuanes) se rechaza.
    expect(await code(createPurchase(db, yen([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 1_500_000 }], { rmbPerUsd10k: 71_000 }), actor, T, { managedImport: true }))).toBe("invalid_input");
  });
});

describe("Japón → Miami → Argentina", () => {
  it("dos envíos a Miami y una compra hecha en Miami viajan juntos a Argentina; cada tramo reparte el envío por tamaño y los impuestos por valor", async () => {
    const a = await order("Mayorista Miami (prueba)", [{ productId: CAJA, quantity: 3 }]);
    const p1 = await purchase(yen([{ productId: CAJA, quantity: 5, unitPriceOriginalMinor: 1_500_000 }]));
    const p2 = await purchase(yen([{ productId: SOBRE, quantity: 4, unitPriceOriginalMinor: 60_000 }]));
    const p3 = await purchase({ supplier: "Tienda en Miami (prueba)", reference: "MIA-1", purchasedAt: T, currency: "USD", rateToArs10k: 13_725_000, items: [{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 9_000 }], expenses: [], idempotencyKey: key() });
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.line(CAJA), itemId: p1.item(), quantity: 3, idempotencyKey: key() }, actor, T);

    // Envíos a Miami: lo que viaja a Miami no se puede despachar a Argentina hasta que llegue.
    const legKey = key();
    const l1 = await leg("Japón → Miami 1 (prueba)", [{ itemId: p1.item(), quantity: 5, expectedPending: 5 }], "miami", legKey);
    const again = await leg("Japón → Miami 1 (prueba)", [{ itemId: p1.item(), quantity: 5, expectedPending: 5 }], "miami", legKey);
    expect(again.replayed).toBe(true);
    expect((await db.select().from(importTransitParcels).where(eq(importTransitParcels.shipmentId, l1.id))).map((r) => r.quantity)).toEqual([5]);
    const l2 = await leg("Japón → Miami 2 (prueba)", [{ itemId: p2.item(), quantity: 4, expectedPending: 4 }], "miami");
    expect(await pendingOf(p1.id)).toMatchObject({ pending: 0, inTransitMiami: 5, inMiami: 0 });
    expect(await pendingOf(p1.id, "miami")).toBeUndefined();
    expect(await code(leg("Directo (prueba)", [{ itemId: p1.item(), quantity: 1, expectedPending: 0 }], "argentina"))).toBe("order_rule");

    // Corregir mientras se arma: se puede bajar y volver a subir.
    await setTransitParcel(db, { shipmentId: l1.id, itemId: p1.item(), quantity: 4 });
    expect(await pendingOf(p1.id, "miami")).toMatchObject({ pending: 1 });
    await setTransitParcel(db, { shipmentId: l1.id, itemId: p1.item(), quantity: 5 });

    // Salida de Japón: el pedido ve sus 3 cajas «En camino» con el hecho en la línea de tiempo.
    await status(l1.id, "enviado_proveedor", T + 2 * DAY);
    const events = await db.select().from(orderEvents).where(and(eq(orderEvents.inquiryId, a.id), like(orderEvents.publicText, "Salió hacia Miami%")));
    expect(events.map((e) => e.publicText)).toEqual([expect.stringContaining("3 × ")]);
    const progress = await lineProgress(db, a.id);
    expect(JSON.stringify(progress)).toContain("Salió hacia Miami");
    expect(await code(status(l1.id, "en_transito", T + 3 * DAY))).toBe("order_rule");

    // Costos del tramo: envío en yenes y impuestos en dólares, con su cotización.
    await updateShipmentCosts(db, l1.id, { freightCurrency: "JPY", freightAmountMinor: 600_000, freightRateText: "9,15", customsCurrency: "USD", customsAmountMinor: 2_000, customsRateText: "1.372,5" }, T + 2 * DAY);
    const [saved] = await db.select().from(shipments).where(eq(shipments.id, l1.id));
    expect([saved.freightCurrency, saved.freightOriginalMinor, saved.freightMinor, saved.customsCurrency, saved.customsMinor]).toEqual(["JPY", 600_000, 5_490_000, "USD", 2_745_000]);
    const split1 = (await shipmentSplits(db, [l1.id])).get(l1.id)!;
    expect([split1.units, split1.freightCheck, split1.customsCheck]).toEqual([5, 5_490_000, 2_745_000]);
    expect(split1.rows.find((r) => r.owner === "pedido")).toMatchObject({ quantity: 3, freightMinor: 3_294_000, customsMinor: 1_647_000 });

    await status(l1.id, "recibido_origen", T + 4 * DAY);
    await status(l2.id, "enviado_proveedor", T + 2 * DAY);
    await status(l2.id, "recibido_origen", T + 4 * DAY);
    expect(await pendingOf(p1.id)).toMatchObject({ pending: 5, inMiami: 5, inTransitMiami: 0 });
    // Las unidades que ya salieron no se pueden quitar de la compra.
    expect(await code(createPurchase(db, yen([{ productId: CAJA, quantity: 4, unitPriceOriginalMinor: 1_500_000 }]), actor, T, { managedImport: true, editId: p1.id }))).toBe("order_rule");
    expect((await purchaseDependencies(db, [p2.id])).get(p2.id)!.map((d) => d.text)).toContain("En el envío a Miami «Japón → Miami 2 (prueba)»");

    // Despacho a Argentina que junta los dos envíos a Miami y la compra hecha en Miami.
    const dKey = key();
    const d = await leg("Miami → Argentina (prueba)", [
      { itemId: p1.item(), quantity: 5, expectedPending: 5 }, { itemId: p2.item(), quantity: 4, expectedPending: 4 }, { itemId: p3.item(), quantity: 2, expectedPending: 2 },
    ], "argentina", dKey);
    await leg("Miami → Argentina (prueba)", [
      { itemId: p1.item(), quantity: 5, expectedPending: 5 }, { itemId: p2.item(), quantity: 4, expectedPending: 4 }, { itemId: p3.item(), quantity: 2, expectedPending: 2 },
    ], "argentina", dKey);
    expect((await db.select().from(importTransitParcels).orderBy(importTransitParcels.id)).map((r) => [r.quantity, r.forwarded])).toEqual([[5, 5], [4, 4]]);
    expect(await pendingOf(p1.id)).toBeUndefined();

    // Miami → Argentina: envío en dólares y sin impuestos (0).
    await updateShipmentCosts(db, d.id, { freightCurrency: "USD", freightAmountMinor: 11_000, freightRateText: "1.000", customsCurrency: "ARS", customsAmountMinor: 0 }, T + 5 * DAY);
    const split2 = (await shipmentSplits(db, [d.id])).get(d.id)!;
    expect([split2.units, split2.freightCheck, split2.freightMinor, split2.customsCheck]).toEqual([11, 11_000_000, 11_000_000, 0]);

    // El costo del pedido suma su parte de los dos tramos. El segundo tramo reparte por volumen de 7 cajas y 4 sobres.
    const costs = (await orderLinkedCosts(db, [a.id])).get(a.id)!;
    expect(costs.rows[0]).toMatchObject({ quantity: 3, unshipped: 0, freightMinor: 3_294_000 + 4_544_208, customsMinor: 1_647_000 });
    expect(costs.rows[0].travel.map((t) => t.label)).toEqual(["Japón → Miami 1 (prueba) (a Miami)", "Miami → Argentina (prueba)"]);

    // Un envío a Miami nunca registra la llegada a Argentina.
    expect(await code(status(l2.id, "recibido_argentina", T + 6 * DAY))).toBe("order_rule");
  });

  it("los costos del tramo quedan pendientes hasta cargarlos y el envío vacío no se puede marcar", async () => {
    const p = await purchase(yen([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 1_500_000 }]));
    const l = await leg("Japón → Miami vacío (prueba)", [{ itemId: p.item(), quantity: 2, expectedPending: 2 }], "miami");
    await setTransitParcel(db, { shipmentId: l.id, itemId: p.item(), quantity: 0 });
    expect(await code(status(l.id, "enviado_proveedor", T + DAY))).toBe("order_rule");
    await setTransitParcel(db, { shipmentId: l.id, itemId: p.item(), quantity: 2 });
    const split = (await shipmentSplits(db, [l.id])).get(l.id)!;
    expect([split.freightMinor, split.freightCheck, split.rows[0].freightMinor]).toEqual([null, null, null]);
    // En yenes la cotización es obligatoria.
    expect(await code(updateShipmentCosts(db, l.id, { freightCurrency: "JPY", freightAmountMinor: 100_000, customsCurrency: "ARS", customsAmountMinor: null }))).toBe("invalid_input");
  });
});

describe("Miami → Argentina por kilo desde el envío a Miami, tamaños y ranking", () => {
  it("anota la tarifa, despacha solo las unidades de ese envío y el costo real llega al ranking", async () => {
    const a = await order("Mayorista kilo (prueba)", [{ productId: CAJA, quantity: 2 }]);
    const p = await purchase(yen([{ productId: CAJA, quantity: 4, unitPriceOriginalMinor: 1_000_000 }]));
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.line(CAJA), itemId: p.item(), quantity: 2, idempotencyKey: key() }, actor, T);
    const l1 = await leg("Miami A (prueba)", [{ itemId: p.item(), quantity: 1, expectedPending: 4 }], "miami");
    const l2 = await leg("Miami B (prueba)", [{ itemId: p.item(), quantity: 3, expectedPending: 3 }], "miami");
    const body = { shipmentId: l2.id, kg: "2,5", price: "40", freightRateText: "1.000" };
    // Antes de llegar: queda anotado, no se puede despachar y no suma costos.
    await saveNextLeg(db, { ...body, idempotencyKey: key() }, actor, T);
    expect((await nextLegs(db, [l2.id])).get(l2.id)).toMatchObject({ grams: 2500, cents: 4000, dispatchIds: [] });
    expect(await code(saveNextLeg(db, { ...body, dispatch: true, idempotencyKey: key() }, actor, T))).toBe("order_rule");
    for (const l of [l1, l2]) {
      await updateShipmentCosts(db, l.id, { freightCurrency: "ARS", freightAmountMinor: 300_000, customsCurrency: "ARS", customsAmountMinor: 0 }, T);
      await status(l.id, "enviado_proveedor", T + 2 * DAY);
      await status(l.id, "recibido_origen", T + 3 * DAY);
    }
    expect((await trackedCosts(db)).products.get(CAJA)).toMatchObject({ units: 2, complete: 0, unitCostMinor: null, missing: [{ what: "despacho" }] });
    expect((await investRanking(db)).pending.map((r) => r.productId)).toEqual([CAJA]);

    const k = key();
    const sent = await saveNextLeg(db, { ...body, dispatch: true, idempotencyKey: k }, actor, T + 4 * DAY);
    expect(await saveNextLeg(db, { ...body, dispatch: true, idempotencyKey: k }, actor, T + 4 * DAY)).toEqual({ id: sent.id, replayed: true });
    const legs = await db.select().from(importTransitParcels).orderBy(importTransitParcels.id);
    expect(legs.map((t) => [t.shipmentId, t.quantity, t.forwarded])).toEqual([[l1.id, 1, 0], [l2.id, 3, 3]]); // no toca las unidades del otro envío
    const [s] = await db.select().from(shipments).where(eq(shipments.id, sent.id!));
    expect([s.leg, s.freightUsdMinor, s.freightMinor, s.customsMinor]).toEqual(["argentina", 10_000, 10_000_000, 0]);
    expect(await code(saveNextLeg(db, { ...body, dispatch: true, idempotencyKey: key() }, actor, T))).toBe("order_rule");

    const linked = (await orderLinkedCosts(db, [a.id])).get(a.id)!;
    const tracked = (await trackedCosts(db)).products.get(CAJA)!;
    expect(tracked).toMatchObject({ units: 2, complete: 2, missing: [], beforeTaxMinor: null });
    expect(tracked.unitPriceMinor).toBeGreaterThan(0);
    expect(tracked.unitCostMinor).toBe(Math.round((linked.merchMinor! + linked.freightMinor! + linked.customsMinor!) / 2));
    // Sin impuestos cargados sale del ranking y solo muestra la ganancia antes de impuestos.
    await updateShipmentCosts(db, sent.id!, { freightMinor: 10_000_000, customsMinor: null }, T);
    expect((await trackedCosts(db)).products.get(CAJA)).toMatchObject({ complete: 0, unitCostMinor: null, missing: [{ what: "impuestos" }] });
    const beforeTax = (await trackedCosts(db)).products.get(CAJA)!.beforeTaxMinor!;
    expect(Math.abs(beforeTax - (tracked.unitPriceMinor! - tracked.unitCostMinor!))).toBeLessThanOrEqual(1); // redondeo de un centavo
    await updateShipmentCosts(db, sent.id!, { freightMinor: 10_000_000, customsMinor: 0 }, T);
    const { rows, pending } = await investRanking(db);
    expect(pending).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ productId: CAJA, sold: 2, profitMinor: tracked.unitPriceMinor! - tracked.unitCostMinor! });
  });

  it("un envío a Miami se reparte en varios despachos a Argentina y sus impuestos vacíos cuentan como incluidos", async () => {
    const a = await order("Mayorista subdespacho (prueba)", [{ productId: CAJA, quantity: 3 }]);
    const p = await purchase(yen([{ productId: CAJA, quantity: 3, unitPriceOriginalMinor: 1_000_000 }]));
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.line(CAJA), itemId: p.item(), quantity: 3, idempotencyKey: key() }, actor, T);
    const l = await leg("Miami C (prueba)", [{ itemId: p.item(), quantity: 3, expectedPending: 3 }], "miami");
    await updateShipmentCosts(db, l.id, { freightCurrency: "ARS", freightAmountMinor: 300_000, customsCurrency: "ARS", customsAmountMinor: null }, T);
    await status(l.id, "enviado_proveedor", T + 2 * DAY);
    await status(l.id, "recibido_origen", T + 3 * DAY);
    expect((await shipmentSplits(db, [l.id])).get(l.id)).toMatchObject({ customsMinor: 0, customsCheck: 0, freightCheck: 300_000 });

    const send = (quantity: number, k = key()) => saveNextLeg(db, { shipmentId: l.id, kg: "1", price: "40", freightRateText: "1.000", dispatch: true, lines: [{ itemId: p.item(), quantity }], idempotencyKey: k }, actor, T + 4 * DAY);
    expect(await code(send(4))).toBe("order_rule");
    expect(await code(send(0))).toBe("invalid_input");
    const first = await send(1);
    expect((await db.select().from(importTransitParcels))[0]).toMatchObject({ quantity: 3, forwarded: 1 });
    expect((await orderLinkedCosts(db, [a.id])).get(a.id)!.complete.customs).toBe(false); // faltan 2 cajas por despachar
    expect(await code(send(3))).toBe("order_rule");
    const second = await send(2);
    expect((await nextLegs(db, [l.id])).get(l.id)!.dispatchIds).toEqual([first.id, second.id]);
    // Tramo a Miami ($3.000) + dos despachos por kilo ($40.000 cada uno); sin impuestos y sin nada pendiente.
    expect((await orderLinkedCosts(db, [a.id])).get(a.id)).toMatchObject({ freightMinor: 300_000 + 8_000_000, customsMinor: 0, complete: { freight: true, customs: true } });
    expect((await trackedCosts(db)).products.get(CAJA)).toMatchObject({ units: 3, complete: 3, missing: [] });
  });

  it("si la factura de la compra trae impuestos, el tramo a Miami los pide; con 0 quedan resueltos", async () => {
    const p = await purchase(yen([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 1_000_000 }], { expenses: [{ kind: "impuestos", amountMinor: 50_000, currency: "ARS", certainty: "definitivo", allocation: "valor" }] }));
    const l = await leg("Miami D (prueba)", [{ itemId: p.item(), quantity: 1, expectedPending: 1 }], "miami");
    const customs = async () => (await shipmentSplits(db, [l.id])).get(l.id)!.customsMinor;
    expect(await customs()).toBeNull();
    await updateShipmentCosts(db, l.id, { freightCurrency: "ARS", freightAmountMinor: 0, customsCurrency: "ARS", customsAmountMinor: 0 }, T);
    expect(await customs()).toBe(0);
  });

  it("sin medidas de biblioteca, el tamaño corregido cambia el reparto abierto y queda fijo al cerrar", async ({onTestFinished}) => {
    const {boxes}=await import("@/features/costos/box-library");
    const saved=boxes[SOBRE];
    delete boxes[SOBRE];
    onTestFinished(()=>{boxes[SOBRE]=saved;});
    expect([defaultSize(CAJA).cards, defaultSize(SOBRE).cards, defaultSize("interno-gengar-pcg-10-s12a").cards]).toEqual([150, 5, 20]);
    const { confirmPurchase } = await import("@/features/costos/service");
    const p = await purchase(yen([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 1_000_000 }, { productId: SOBRE, quantity: 2, unitPriceOriginalMinor: 60_000 }]));
    const d = await leg("Directo (prueba)", [{ itemId: p.item(0), quantity: 1, expectedPending: 1 }, { itemId: p.item(1), quantity: 2, expectedPending: 2 }], "argentina");
    await updateShipmentCosts(db, d.id, { freightMinor: 160_000, customsMinor: 0 }, T);
    const box = async () => (await shipmentSplits(db, [d.id])).get(d.id)!.rows.find((r) => r.productId === CAJA)!.freightMinor;
    expect(await box()).toBe(150_000);
    await saveProductSize(db, { productId: SOBRE, cards: 75 }, actor.email);
    expect(await box()).toBe(80_000);
    await status(d.id, "enviado_proveedor", T + DAY);
    await confirmPurchase(db, p.id, actor, T);
    await saveProductSize(db, { productId: SOBRE, cards: null }, actor.email);
    expect((await loadSizes(db)).size).toBe(0);
    expect(await box()).toBe(80_000);
    expect(await code(saveProductSize(db, { productId: SOBRE, cards: 0 }, actor.email))).toBe("invalid_input");
  });
});
