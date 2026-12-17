import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import { type Db } from "@/db/client";
import { openTestDb } from "./helpers/pg";
import { adminSettings, inquiries, orderTracks } from "@/db/schema";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { customerOrderView, lineProgress, listOrders, openTracking, setAgreedAmount, setStage } from "@/features/pedidos/service";
import { addWholesaleCost, voidWholesaleCost, listWholesaleOrderCosts } from "@/features/pedidos/mayorista-admin";
import { confirmPayment, uploadReceipt } from "@/features/pedidos/pagos";
import { createShipment, createWholesaleDispatch, listShipments, setShipmentItem, shippableLines, updateShipmentCosts, updateShipmentCustomsPayment } from "@/features/pedidos/envios";
import { spendingReport } from "@/features/contabilidad/spending";
import { listWholesaleLineChecks, saveWholesaleLineCheck } from "@/features/pedidos/wholesale-line-checks";
import { balanceTab, logisticsLabel, travelingToArgentina, wholesaleOrderTotal } from "@/features/pedidos/estado-mayorista";
import type { ReceiptStore } from "@/server/receipt-store";

/** Pestañas por saldo del cliente y etiqueta de logística de los pedidos mayoristas, sobre PostgreSQL real. */
let db: Db;
const actor = { id: "admin-1", email: "dueno@example.com" };
let n = 0;
const key = () => `clave-estado-${String(++n).padStart(10, "0")}`;
const products = catalog.products.map((p) => (p.id === "storm-sobre" ? { ...p, priceMinor: null, stockQuantity: null } : p));
const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
const day = (d: number) => T0 + d * 86_400_000;
const store: ReceiptStore = { driver: "local", put: async () => {}, get: async () => null, remove: async () => {} };

beforeEach(async () => {
  db = await openTestDb({ max: 4 });
  n = 0;
});

async function wholesaleOrder(agreedMinor: number | null = 10_000_000) {
  const { inquiry } = await createInquiry(db, { items: [{ productId: "storm-sobre", quantity: 4, mode: "encargo" }], delivery: { method: "retiro" }, payment: "efectivo", contactName: "Comercio Prueba", idempotencyKey: key() }, { sessionTokenHash: hashToken(`s-${key()}`), userId: null, products });
  const ref = inquiry.reference;
  await db.update(inquiries).set({ orderKind: "mayorista" }).where(eq(inquiries.id, ref));
  await openTracking(db, ref, day(0));
  if (agreedMinor !== null) await setAgreedAmount(db, ref, { agreedMinor }, actor, day(0));
  return ref;
}
const pay = (ref: string, amountMinor: number, kind = "sena") => confirmPayment(db, ref, { kind, amountMinor, method: "transferencia", paidAt: day(1), idempotencyKey: key() }, actor, day(1));
const row = async (ref: string) => (await listOrders(db, { kind: "mayorista", search: ref }))[0];
const state = async (ref: string) => { const r = await row(ref); return { saldo: balanceTab(r), logistica: logisticsLabel(r.logistics) }; };
const cost = (ref: string, category: string, amountMinor = 100_000) => addWholesaleCost(db, ref, { category, currency: "ARS", amountMinor, paidAt: day(2), idempotencyKey: key() }, actor, day(2));

/** Marca manual anterior (de cuando existía la casilla), que se sigue respetando. */
const legacyMark = (lineId: number) => db.insert(adminSettings).values({ key: `wholesale_line_check:${lineId}`, value: JSON.stringify({ ordered: true, note: "" }), updatedAt: day(1), updatedByEmail: actor.email });

it("guarda el checklist y la nota interna por línea sin exponerlos al cliente", async () => {
  const ref = await wholesaleOrder();
  const other = await wholesaleOrder();
  const [item] = await lineProgress(db, ref);
  const lineId = item.lineId;
  expect((await listWholesaleLineChecks(db, [lineId])).size).toBe(0);
  await expect(saveWholesaleLineCheck(db, other, { lineId, version: 0, note: "x" }, actor.email)).rejects.toMatchObject({ code: "not_found" });
  // La marca «Pedido al proveedor» ya no se pone a mano (sale de las unidades asignadas): se respeta la marca anterior.
  await expect(saveWholesaleLineCheck(db, ref, { lineId, version: 0, ordered: true }, actor.email)).rejects.toMatchObject({ code: "order_rule" });
  await legacyMark(lineId);
  const marked = (await listWholesaleLineChecks(db, [lineId])).get(lineId)!;
  const note = "Comprar a proveedor local — referencia privada";
  const saved = await saveWholesaleLineCheck(db, ref, { lineId, version: marked.version, note }, actor.email, day(1));
  expect(saved).toEqual({ ordered: true, note, version: marked.version + 1 });
  await expect(saveWholesaleLineCheck(db, ref, { lineId, version: marked.version, ordered: false }, actor.email)).rejects.toMatchObject({ code: "stale" });
  const cleared = await saveWholesaleLineCheck(db, ref, { lineId, version: saved.version, ordered: false }, actor.email, day(1));
  expect(cleared).toMatchObject({ ordered: false, note });
  expect((await listWholesaleLineChecks(db, [lineId])).get(lineId)).toEqual(cleared);
  expect(JSON.stringify(await customerOrderView(db, ref))).not.toContain(note);
});

describe("pestañas por saldo del cliente", () => {
  it("sin importe definido, sin pago, con comprobante en revisión o con seña queda en Pendientes", async () => {
    expect(await state(await wholesaleOrder(null))).toEqual({ saldo: "pendientes", logistica: "sin_pedir" });
    const sinPago = await wholesaleOrder();
    expect(await state(sinPago)).toEqual({ saldo: "pendientes", logistica: "sin_pedir" });
    const enRevision = await wholesaleOrder();
    await uploadReceipt(db, store, { inquiryId: enRevision, viewer: { kind: "invitado" }, file: Buffer.from("%PDF-1.4\nx\n%%EOF"), declaredAmountMinor: 10_000_000 }, day(1));
    expect((await state(enRevision)).saldo).toBe("pendientes");
    const conSena = await wholesaleOrder();
    await pay(conSena, 1_000_000);
    expect(await state(conSena)).toEqual({ saldo: "pendientes", logistica: "sin_pedir" });
    await pay(conSena, 5_000_000, "saldo");
    expect((await state(conSena)).saldo).toBe("pendientes");
  });

  it("pasa a Finalizados cuando los pagos confirmados cubren el total, aunque siga Sin despachar", async () => {
    const ref = await wholesaleOrder();
    await cost(ref, "mercaderia");
    await pay(ref, 1_000_000);
    await pay(ref, 9_000_000, "saldo");
    expect(await state(ref)).toEqual({ saldo: "finalizados", logistica: "sin_despachar" });
  });

  it("si lleva envío a domicilio, falta definir el total hasta cotizarlo y después lo suma", () => {
    const base = { agreedMinor: 10_000_000, shippingRequired: true, confirmedMinor: 10_000_000 };
    expect(wholesaleOrderTotal({ ...base, shippingCostMinor: null })).toBeNull();
    expect(balanceTab({ ...base, shippingCostMinor: null })).toBe("pendientes");
    expect(balanceTab({ ...base, shippingCostMinor: 500_000 })).toBe("pendientes");
    expect(balanceTab({ ...base, shippingCostMinor: 500_000, confirmedMinor: 10_500_000 })).toBe("finalizados");
    expect(balanceTab({ ...base, shippingRequired: false, shippingCostMinor: null })).toBe("finalizados");
  });
});

describe("etiqueta de logística", () => {
  it("habilita el producto marcado para un despacho con seña confirmada, sin cambiar manualmente la etapa", async () => {
    const ref = await wholesaleOrder();
    const [item] = await lineProgress(db, ref);
    const sh = await createShipment(db, { label: "Despacho del checklist", idempotencyKey: key() }, actor, day(1));
    await legacyMark(item.lineId);
    expect(await shippableLines(db, [ref])).toEqual([]);
    await expect(setShipmentItem(db, sh.id, { lineId: item.lineId, quantity: 4 })).rejects.toMatchObject({ code: "order_rule" });
    await pay(ref, 1_000_000);
    expect((await shippableLines(db, [ref]))[0]).toMatchObject({ lineId: item.lineId, notShipped: 4 });
    expect(await setShipmentItem(db, sh.id, { lineId: item.lineId, quantity: 4 })).toEqual({ changed: true });
  });

  it("agrupa pedidos de forma atómica y suma el costo del despacho una sola vez", async () => {
    const orderIds = [await wholesaleOrder(), await wholesaleOrder(), await wholesaleOrder()];
    for (const id of orderIds) {
      await setStage(db, id, { stage: "confirmado_tienda", occurredAt: day(1), idempotencyKey: key() }, actor, day(1));
      await pay(id, 1_000_000);
      await setStage(db, id, { stage: "comprado_proveedor", occurredAt: day(1), idempotencyKey: key() }, actor, day(1));
    }
    const draft = { label: "Tres pedidos juntos", orderIds, idempotencyKey: key() };
    const dispatch = await createWholesaleDispatch(db, draft, actor, day(1));
    expect(await createWholesaleDispatch(db, draft, actor, day(1))).toEqual({ ...dispatch, replayed: true });
    await expect(createWholesaleDispatch(db, { ...draft, idempotencyKey: key() }, actor, day(1))).rejects.toMatchObject({ code: "order_rule" });
    const rows = await listShipments(db);
    expect(rows).toHaveLength(1);
    expect(rows[0].items.map(item => [item.inquiryId, item.quantity]).sort()).toEqual(orderIds.map(id => [id, 4]).sort());
    await updateShipmentCosts(db, dispatch.id, { freightMinor: 600_000, customsMinor: 300_000 }, day(2));
    await updateShipmentCustomsPayment(db, dispatch.id, { customsPaidAt: Date.UTC(2027, 0, 2, 15) });
    expect((await spendingReport(db, { from: "2026-12-01", to: "2026-12-31" })).recordedCosts).toMatchObject([{ key: "shipping", total: 600_000 }]);
    expect((await spendingReport(db, { from: "2027-01-01", to: "2027-01-31" })).recordedCosts).toMatchObject([{ key: "customs", total: 300_000 }]);
    expect((await state(orderIds[0])).logistica).toBe("proxima_entrega");
  });

  it("con los costos del pedido: Sin pedir → Sin despachar → En camino → Próxima entrega, y anular el pago la revierte", async () => {
    const ref = await wholesaleOrder();
    expect((await state(ref)).logistica).toBe("sin_pedir");
    await cost(ref, "mercaderia");
    expect((await state(ref)).logistica).toBe("sin_despachar");
    await cost(ref, "envio");
    expect((await state(ref)).logistica).toBe("en_camino");
    await cost(ref, "aduana", 0);
    expect((await state(ref)).logistica).toBe("proxima_entrega");
    const aduana = (await listWholesaleOrderCosts(db, ref)).find((c) => c.category === "aduana")!;
    await voidWholesaleCost(db, ref, { costId: aduana.id, reason: "Cargado por error" }, actor, day(3));
    expect((await state(ref)).logistica).toBe("en_camino");
  });

  it("con un despacho: el importe estimado de aduana no alcanza; la fecha de pago sí", async () => {
    const ref = await wholesaleOrder();
    const st = (stage: string, d: number) => setStage(db, ref, { stage, occurredAt: day(d), idempotencyKey: key() }, actor, day(d));
    await st("confirmado_tienda", 1);
    await pay(ref, 1_000_000);
    expect((await state(ref)).logistica).toBe("sin_pedir");
    await st("comprado_proveedor", 1);
    expect((await state(ref)).logistica).toBe("sin_despachar");
    const [line] = await lineProgress(db, ref);
    const sh = await createShipment(db, { label: "Lote prueba", idempotencyKey: key() }, actor, day(1));
    await setShipmentItem(db, sh.id, { lineId: line.lineId, quantity: 4 });
    await updateShipmentCosts(db, sh.id, { freightMinor: null, customsMinor: 2_000_000 }, day(2));
    expect((await state(ref)).logistica).toBe("sin_despachar");
    await updateShipmentCosts(db, sh.id, { freightMinor: 3_000_000, customsMinor: 2_000_000 }, day(2));
    expect((await state(ref)).logistica).toBe("en_camino");
    await updateShipmentCustomsPayment(db, sh.id, { customsPaidAt: day(5) }, day(5));
    expect((await state(ref)).logistica).toBe("proxima_entrega");
  });

  it("no toca la etapa ni el saldo, y los pedidos no mayoristas no llevan hechos logísticos", async () => {
    const ref = await wholesaleOrder();
    const before = (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, ref)))[0];
    await cost(ref, "mercaderia");
    const after = (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, ref)))[0];
    expect(after.stage).toBe(before.stage);
    expect((await state(ref)).saldo).toBe("pendientes");
  });
});

describe("travelingToArgentina (grupo «En camino» de la lista, 17/12/2026)", () => {
  const trip = (o: Partial<{ leg: string; status: string; transitAt: number | null }>) => ({ leg: "argentina", status: "preparando", transitAt: null, ...o });
  it("entra el pedido cuyo despacho a Argentina ya salió y no llegó", () => {
    expect(travelingToArgentina([trip({ transitAt: 1 })])).toBe(true);
    expect(travelingToArgentina([trip({ status: "en_transito" })])).toBe(true);
    expect(travelingToArgentina([trip({}), trip({ status: "enviado_proveedor", transitAt: 5 })])).toBe(true);
  });
  it("no entran los que no salieron, los que llegaron ni el tramo a Miami", () => {
    expect(travelingToArgentina([])).toBe(false);
    expect(travelingToArgentina([trip({})])).toBe(false);
    expect(travelingToArgentina([trip({ status: "recibido_argentina", transitAt: 1 })])).toBe(false);
    expect(travelingToArgentina([trip({ status: "pendiente_revision", transitAt: 1 })])).toBe(false);
    expect(travelingToArgentina([trip({ leg: "miami", status: "enviado_proveedor", transitAt: 1 })])).toBe(false);
  });
});
