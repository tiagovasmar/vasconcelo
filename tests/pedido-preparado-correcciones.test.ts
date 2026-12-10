import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, importParcels, inquiryLines, orderEvents, orderTracks } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { createDispatchFromLines, receiveDispatchLines } from "@/features/importaciones/dispatch-lines";
import { assignPurchaseUnits, unassignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { fixOrderLines, orderFixBlock, orderLineLimits } from "@/features/pedidos/correcciones";
import { updateShipmentStatus } from "@/features/pedidos/envios";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment } from "@/features/pedidos/pagos";
import { setOrderPrepared } from "@/features/pedidos/preparado";
import { cancelOrder, listOrders } from "@/features/pedidos/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** «Pedido preparado» en la lista y corrección de productos dentro del pedido (10/12/2026). PostgreSQL descartable y datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
const T = Date.now() - 20 * DAY;
let db: TestDb;
let n = 0;
const key = () => `prep-fix-${String(++n).padStart(10, "0")}`;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function code(p: Promise<unknown>) {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}
const track = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0];
const lines = async (id: string) => db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id)).orderBy(inquiryLines.id);

/** Pedido mayorista manual de USD 200 a $1.500 con precios unitarios en USD: 5 cajas a USD 30 y 10 sobres a USD 5 (= USD 200). */
async function order(deposit = false) {
  const { reference: id } = await createManualWholesaleOrder(db, { contactName: "Cliente prueba", amountUsdMinor: 20_000, rateMinor: 150_000, note: null,
    lines: [{ productId: CAJA, quantity: 5 }, { productId: SOBRE, quantity: 10 }], idempotencyKey: key() }, actor, T);
  const ls = await lines(id);
  await fixOrderLines(db, id, { version: (await track(id)).updatedAt, reason: "Precios cargados", total: { mode: "mantener" }, idempotencyKey: key(),
    lines: [{ lineId: ls[0].id, quantity: 5, unitPrice: 3_000 }, { lineId: ls[1].id, quantity: 10, unitPrice: 500 }] }, actor, T + 1);
  if (deposit) {
    const t = await track(id);
    await confirmPayment(db, id, { kind: "sena", method: "transferencia", amountMinor: senaFor(t.agreedMinor, "mayorista", t.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T + 2);
  }
  const fresh = await lines(id);
  return { id, caja: fresh.find((l) => l.productId === CAJA)!, sobre: fresh.find((l) => l.productId === SOBRE)! };
}
const fix = async (id: string, body: Record<string, unknown>, now = T + DAY) =>
  fixOrderLines(db, id, { version: (await track(id)).updatedAt, reason: "No llegaron algunas cosas", total: { mode: "calcular" }, idempotencyKey: key(), ...body }, actor, now);

describe("Pedido preparado", () => {
  it("se marca y desmarca desde la lista sin depender del pago, sin cambiar la etapa ni el total; queda en el historial", async () => {
    const o = await order();
    const before = await track(o.id);
    expect(await setOrderPrepared(db, o.id, { prepared: true }, actor, T + DAY)).toMatchObject({ prepared: true, changed: true });
    const row = (await listOrders(db, { kind: "mayorista" })).find((r) => r.reference === o.id)!;
    expect(row.preparedAt).toBe(T + DAY);
    expect(row.confirmedMinor).toBe(0); // preparado y sin pagar
    const after = await track(o.id);
    expect([after.stage, after.agreedMinor, after.agreedUsdMinor, after.customerDeliveredAt]).toEqual([before.stage, before.agreedMinor, before.agreedUsdMinor, before.customerDeliveredAt]);
    expect(after.preparedByEmail).toBe(actor.email);
    // Repetir la misma marca (doble clic, otra pestaña) no duplica nada.
    expect(await setOrderPrepared(db, o.id, { prepared: true }, actor, T + 2 * DAY)).toMatchObject({ changed: false, preparedAt: T + DAY });
    expect(await setOrderPrepared(db, o.id, { prepared: false }, actor, T + 3 * DAY)).toMatchObject({ prepared: false, changed: true });
    expect((await track(o.id)).preparedAt).toBeNull();
    const events = await db.select().from(orderEvents).where(eq(orderEvents.inquiryId, o.id));
    const prepared = events.filter((e) => e.kind === "prepared");
    expect(prepared).toHaveLength(2);
    expect(prepared.every((e) => e.publicText === null)).toBe(true); // solo interno: el cliente no lo ve
  });

  it("un pedido cancelado no se marca como preparado", async () => {
    const o = await order();
    await cancelOrder(db, o.id, { reason: "El cliente desistió", idempotencyKey: key() }, actor, T + DAY);
    expect(await code(setOrderPrepared(db, o.id, { prepared: true }, actor, T + 2 * DAY))).toBe("order_rule");
    expect(await code(setOrderPrepared(db, o.id, { nope: 1 }, actor))).toBe("invalid_input");
  });
});

describe("Corregir productos del pedido", () => {
  it("baja una cantidad, quita un producto y agrega otro; recalcula el total en USD y en pesos y conserva los pagos", async () => {
    const o = await order(true);
    const paid = (await listOrders(db, { kind: "mayorista" })).find((r) => r.reference === o.id)!.confirmedMinor;
    const out = await fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }, { lineId: o.sobre.id, quantity: 0 }], add: [{ productId: "storm-pack5", quantity: 2, unitPrice: 1_000 }] });
    expect(out).toMatchObject({ removed: 1, added: 1, changed: 1 });
    const t = await track(o.id);
    // 200 − 2×30 − 10×5 + 2×10 = USD 110, y en pesos con la misma relación del pedido (1.500 por USD).
    expect(t.agreedUsdMinor).toBe(11_000);
    expect(t.agreedMinor).toBe(11_000 * 1_500);
    const ls = await lines(o.id);
    expect(ls.map((l) => [l.productId, l.quantity, l.unitPriceUsdMinor])).toEqual([[CAJA, 3, 3_000], ["storm-pack5", 2, 1_000]]);
    expect(ls[0].lineSubtotalMinor).toBe(3 * 3_000 * 1_500);
    expect((await listOrders(db, { kind: "mayorista" })).find((r) => r.reference === o.id)!.confirmedMinor).toBe(paid);
    const [event] = (await db.select().from(orderEvents).where(eq(orderEvents.inquiryId, o.id))).filter((e) => e.kind === "products_fixed").slice(-1);
    expect(event.publicText).toBeNull();
    expect(event.internalText).toMatch(/No llegaron algunas cosas\. .*Caja: 5 → 3 unidades\. Quitado: 10 ×.*Agregado: 2 ×.*USD 200,00 → USD 110,00/s);
  });

  it("«Dejar el total como está» y «Fijar el total» no recalculan; sin precio no se puede recalcular", async () => {
    const o = await order();
    await fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 4 }], total: { mode: "mantener" } });
    expect((await track(o.id)).agreedUsdMinor).toBe(20_000);
    await fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }], total: { mode: "fijar", amount: 15_000 } });
    expect((await track(o.id)).agreedUsdMinor).toBe(15_000);
    expect((await track(o.id)).agreedMinor).toBe(15_000 * 1_500);
    expect(await code(fix(o.id, { add: [{ productId: "storm-pack5", quantity: 1, unitPrice: null }] }))).toBe("invalid_input");
    expect(await code(fix(o.id, { add: [{ productId: "storm-pack5", quantity: 1, unitPrice: null }], total: { mode: "mantener" } }))).toBe("ok");
  });

  it("no baja por debajo de lo asignado desde compras; las unidades faltantes al recibir sí se pueden quitar", async () => {
    const o = await order(true);
    const { id: purchaseId } = await createPurchase(db, { supplier: "Agente (prueba)", reference: "CN-1", purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
      items: [{ productId: CAJA, quantity: 5, unitPriceOriginalMinor: 10_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId));
    await assignPurchaseUnits(db, { inquiryId: o.id, orderLineId: o.caja.id, itemId: item.id, quantity: 5, idempotencyKey: key() }, actor, T);
    expect((await orderLineLimits(db, [o.caja.id, o.sobre.id])).get(o.caja.id)).toMatchObject({ min: 5, removable: false });
    expect((await orderLineLimits(db, [o.sobre.id])).get(o.sobre.id)).toMatchObject({ min: 0, removable: true });
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }] }))).toBe("order_rule");
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 0 }] }))).toBe("order_rule");

    // Viajan y llegan 3 de 5: las 2 faltantes ya no frenan la corrección.
    const sh = await createDispatchFromLines(db, { label: "China → Argentina (prueba)", idempotencyKey: key(), lines: [{ itemId: item.id, quantity: 5, expectedPending: 5 }], leg: "argentina" }, actor, T + DAY);
    await updateShipmentStatus(db, sh.id, { status: "enviado_proveedor", occurredAt: T + DAY, idempotencyKey: key() }, actor, T + DAY);
    const parcels = await db.select().from(importParcels).where(eq(importParcels.shipmentId, sh.id));
    await receiveDispatchLines(db, { shipmentId: sh.id, operationKey: key(), occurredAt: T + 2 * DAY,
      lines: parcels.map((x) => ({ parcelId: x.id, expectedRevision: x.revision, good: 3, damaged: 0, missing: 2 })) }, actor, T + 2 * DAY);
    expect((await orderLineLimits(db, [o.caja.id])).get(o.caja.id)).toMatchObject({ min: 3 });
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 2 }] }, T + 3 * DAY))).toBe("order_rule");
    await fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }] }, T + 3 * DAY); // corrección después de la llegada
    expect((await track(o.id)).agreedUsdMinor).toBe(14_000);
  });

  it("al quitar la asignación de unidades sin enviar, la cantidad se puede bajar", async () => {
    const o = await order();
    const { id: purchaseId } = await createPurchase(db, { supplier: "Agente (prueba)", reference: "CN-2", purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
      items: [{ productId: CAJA, quantity: 5, unitPriceOriginalMinor: 10_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId));
    const { allocationId } = await assignPurchaseUnits(db, { inquiryId: o.id, orderLineId: o.caja.id, itemId: item.id, quantity: 5, idempotencyKey: key() }, actor, T) as { allocationId: number };
    await unassignPurchaseUnits(db, { allocationId, quantity: 2, idempotencyKey: key() }, actor, T);
    await fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }] });
    expect((await lines(o.id)).find((l) => l.id === o.caja.id)!.quantity).toBe(3);
  });

  it("protege versión, idempotencia, pedido vacío, cancelado y datos inválidos", async () => {
    const o = await order();
    const v = (await track(o.id)).updatedAt;
    const body = { version: v, reason: "Me equivoqué de cantidad", total: { mode: "calcular" }, idempotencyKey: key(), lines: [{ lineId: o.sobre.id, quantity: 8 }] };
    await fixOrderLines(db, o.id, body, actor, T + DAY);
    expect(await fixOrderLines(db, o.id, body, actor, T + DAY)).toMatchObject({ replayed: true }); // reintento: no descuenta dos veces
    expect((await track(o.id)).agreedUsdMinor).toBe(19_000);
    expect(await code(fixOrderLines(db, o.id, { ...body, idempotencyKey: key() }, actor, T + DAY))).toBe("stale"); // versión vieja
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 0 }, { lineId: o.sobre.id, quantity: 0 }] }))).toBe("invalid_input");
    expect(await code(fix(o.id, { lines: [] }))).toBe("invalid_input");
    expect(await code(fix(o.id, { reason: "x", lines: [{ lineId: o.caja.id, quantity: 1 }] }))).toBe("invalid_input");
    expect(await code(fix(o.id, { add: [{ productId: "no-existe", quantity: 1, unitPrice: 100 }] }))).toBe("invalid_input");
    expect(await code(fix(o.id, { add: [{ productId: CAJA, quantity: 1, unitPrice: 100 }] }))).toBe("invalid_input"); // ya está: se cambia su cantidad
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 1 }], total: { mode: "fijar", amount: -1 } }))).toBe("invalid_input");
    await cancelOrder(db, o.id, { reason: "El cliente desistió", idempotencyKey: key() }, actor, T + 2 * DAY);
    expect(await orderFixBlock(db, o.id)).toMatch(/cancelado/);
    expect(await code(fix(o.id, { lines: [{ lineId: o.caja.id, quantity: 1 }] }))).toBe("order_rule");
  });
});
