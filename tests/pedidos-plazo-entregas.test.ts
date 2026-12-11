import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { inquiryLines, lineDeliveries, orderEvents, orderPayments, orderTracks } from "@/db/schema";
import { fixOrderLines } from "@/features/pedidos/correcciones";
import { recordWholesalePartialDelivery, setCustomerDelivery, wholesaleDeliveryHistory } from "@/features/pedidos/entrega-mayorista";
import { calendarDaysBetween, fullyPaidAt, isFullyPaid, preparedAndPaid, preparedAndPaidText, wholesaleOrderTotal } from "@/features/pedidos/estado-mayorista";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment, voidPayment } from "@/features/pedidos/pagos";
import { setOrderPrepared } from "@/features/pedidos/preparado";
import { lineProgress, listOrders } from "@/features/pedidos/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** «Preparado y pagado en N días» y entregas parciales por producto de pedidos mayoristas (11/12/2026). PostgreSQL descartable y datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const DAY = 86_400_000;
/** Mediodía de Buenos Aires, 20 días atrás: los «días corridos» no dependen de la hora del día. */
const T = Date.parse(new Date(Date.now() - 20 * DAY).toISOString().slice(0, 10) + "T12:00:00-03:00");
let db: TestDb;
let n = 0;
const key = () => `plazo-entr-${String(++n).padStart(10, "0")}`;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function code(p: Promise<unknown>) {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}
const track = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0];

/** Pedido mayorista manual de USD 200 a $1.500: 5 cajas (USD 30) y 10 sobres (USD 5). */
async function order() {
  const { reference: id } = await createManualWholesaleOrder(db, { contactName: "Cliente prueba", amountUsdMinor: 20_000, rateMinor: 150_000, note: null,
    lines: [{ productId: "storm-caja", quantity: 5 }, { productId: "storm-sobre", quantity: 10 }], idempotencyKey: key() }, actor, T);
  const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id)).orderBy(inquiryLines.id);
  await fixOrderLines(db, id, { version: (await track(id)).updatedAt, reason: "Precios", total: { mode: "mantener" }, idempotencyKey: key(),
    lines: [{ lineId: ls[0].id, quantity: 5, unitPrice: 3_000 }, { lineId: ls[1].id, quantity: 10, unitPrice: 500 }] }, actor, T + 1);
  const fresh = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id)).orderBy(inquiryLines.id);
  return { id, caja: fresh.find((l) => l.productId === "storm-caja")!, sobre: fresh.find((l) => l.productId === "storm-sobre")! };
}

/** Lo que muestra la lista: plazo calculado con los pagos confirmados que hay en la base. */
async function lapse(id: string) {
  const row = (await listOrders(db, { kind: "mayorista" })).find((r) => r.reference === id)!;
  const pays = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, id));
  const fullyPaid = isFullyPaid(row);
  return preparedAndPaid({ createdAt: row.createdAt, preparedAt: row.preparedAt, deliveredAt: row.deliveredAt, fullyPaid,
    paidAt: fullyPaid ? fullyPaidAt(pays.filter((p) => p.status === "confirmado"), wholesaleOrderTotal(row)) : null });
}

describe("Preparado y pagado en N días (reglas)", () => {
  it("cuenta días corridos de Buenos Aires y toma la fecha más tardía de las dos condiciones", () => {
    expect(calendarDaysBetween(T, T + 8 * DAY)).toBe(8);
    expect(calendarDaysBetween(T, T + 11 * 3_600_000)).toBe(0); // 12:00 → 23:00 del mismo día
    expect(calendarDaysBetween(T, T + 13 * 3_600_000)).toBe(1); // pasó la medianoche local
    expect(preparedAndPaid({ createdAt: T, preparedAt: T + 3 * DAY, paidAt: T + 8 * DAY, fullyPaid: true, deliveredAt: null })).toEqual({ kind: "dias", days: 8, completedAt: T + 8 * DAY });
    expect(preparedAndPaid({ createdAt: T, preparedAt: T + 9 * DAY, paidAt: T + 2 * DAY, fullyPaid: true, deliveredAt: null })).toMatchObject({ days: 9 });
    expect(preparedAndPaidText({ kind: "dias", days: 8, completedAt: 0 })).toBe("Preparado y pagado en 8 días");
    expect(preparedAndPaidText({ kind: "dias", days: 1, completedAt: 0 })).toBe("Preparado y pagado en 1 día");
  });

  it("la seña o un pago parcial no completan el plazo; un pedido viejo entregado sin marca de preparado dice «sin fecha registrada»", () => {
    expect(fullyPaidAt([{ amountMinor: 3_000, paidAt: T }], 30_000)).toBeNull();
    expect(fullyPaidAt([{ amountMinor: 27_000, paidAt: T + 5 * DAY }, { amountMinor: 3_000, paidAt: T }], 30_000)).toBe(T + 5 * DAY);
    expect(preparedAndPaid({ createdAt: T, preparedAt: T, paidAt: null, fullyPaid: false, deliveredAt: null })).toBeNull();
    expect(preparedAndPaid({ createdAt: T, preparedAt: null, paidAt: T, fullyPaid: true, deliveredAt: null })).toBeNull(); // pagado, todavía sin preparar
    expect(preparedAndPaid({ createdAt: T, preparedAt: null, paidAt: T, fullyPaid: true, deliveredAt: T + DAY })).toEqual({ kind: "sin_fecha" });
    expect(preparedAndPaidText({ kind: "sin_fecha" })).toBe("Preparado y pagado: sin fecha registrada");
  });
});

describe("Preparado y pagado en N días (con la base)", () => {
  it("preparado el día 3 y saldo pagado el día 8 → 8 días; si se anula el saldo, desaparece; con un nuevo saldo se recalcula", async () => {
    const o = await order();
    const t = await track(o.id);
    const sena = senaFor(t.agreedMinor, "mayorista", t.agreedUsdMinor)!;
    await confirmPayment(db, o.id, { kind: "sena", method: "transferencia", amountMinor: sena, paidAt: T, idempotencyKey: key() }, actor, T + 10);
    await setOrderPrepared(db, o.id, { prepared: true }, actor, T + 3 * DAY);
    expect(await lapse(o.id)).toBeNull(); // con la seña sola no se completa
    const saldo = await confirmPayment(db, o.id, { kind: "saldo", method: "transferencia", amountMinor: t.agreedMinor! - sena, paidAt: T + 8 * DAY, idempotencyKey: key() }, actor, T + 8 * DAY);
    expect(await lapse(o.id)).toEqual({ kind: "dias", days: 8, completedAt: T + 8 * DAY });
    await voidPayment(db, saldo.payment.id, { reason: "Transferencia rebotada" }, actor, T + 9 * DAY);
    expect(await lapse(o.id)).toBeNull(); // reapareció saldo pendiente
    await confirmPayment(db, o.id, { kind: "saldo", method: "efectivo", amountMinor: t.agreedMinor! - sena, paidAt: T + 12 * DAY, idempotencyKey: key() }, actor, T + 12 * DAY);
    expect(await lapse(o.id)).toMatchObject({ kind: "dias", days: 12 });
  });
});

describe("Entregas parciales por producto", () => {
  it("dos entregas completan el pedido; un reintento no duplica; no se puede superar lo pendiente; los pagos no cambian", async () => {
    const o = await order();
    const paysBefore = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, o.id));
    const first = { lines: [{ lineId: o.caja.id, quantity: 2 }], deliveredAt: T + 2 * DAY, note: "Retiró en el local", idempotencyKey: key() };
    expect(await recordWholesalePartialDelivery(db, o.id, first, actor, T + 2 * DAY)).toMatchObject({ replayed: false, complete: false });
    // Doble toque / reintento con la misma clave: no suma unidades.
    expect(await recordWholesalePartialDelivery(db, o.id, first, actor, T + 2 * DAY + 50)).toMatchObject({ replayed: true });
    let progress = await lineProgress(db, o.id);
    expect(progress.find((l) => l.lineId === o.caja.id)!.delivered).toBe(2);
    expect((await track(o.id)).customerDeliveredAt).toBeNull();
    // Más de lo pendiente (quedan 3 cajas), cero, decimales y productos repetidos: rechazado en el servidor.
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 4 }], deliveredAt: T + 3 * DAY, idempotencyKey: key() }, actor, T + 3 * DAY))).toBe("order_rule");
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 0 }], deliveredAt: T + 3 * DAY, idempotencyKey: key() }, actor, T + 3 * DAY))).toBe("invalid_input");
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 1.5 }], deliveredAt: T + 3 * DAY, idempotencyKey: key() }, actor, T + 3 * DAY))).toBe("invalid_input");
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 1 }, { lineId: o.caja.id, quantity: 1 }], deliveredAt: T + 3 * DAY, idempotencyKey: key() }, actor, T + 3 * DAY))).toBe("invalid_input");
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 1 }], deliveredAt: T + 30 * DAY, idempotencyKey: key() }, actor, T + 3 * DAY))).toBe("invalid_input"); // fecha futura
    progress = await lineProgress(db, o.id);
    expect(progress.find((l) => l.lineId === o.caja.id)!.delivered).toBe(2); // los rechazos no dejaron nada
    // Segunda entrega: las 3 cajas restantes y los 10 sobres → completo, queda marcado «Entregado» con esa fecha.
    expect(await recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 3 }, { lineId: o.sobre.id, quantity: 10 }], deliveredAt: T + 6 * DAY, note: null, idempotencyKey: key() }, actor, T + 6 * DAY))
      .toMatchObject({ complete: true, markedDelivered: true });
    const after = await track(o.id);
    expect(after.customerDeliveredAt).toBe(T + 6 * DAY);
    expect(after.stage).toBe((await track(o.id)).stage);
    expect(await code(recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.sobre.id, quantity: 1 }], deliveredAt: T + 7 * DAY, idempotencyKey: key() }, actor, T + 7 * DAY))).toBe("order_rule");
    // Historial: dos entregas, con fecha, contenido y nota.
    const history = await wholesaleDeliveryHistory(db, o.id);
    expect(history.map((h) => [h.deliveredAt, h.items.reduce((s, i) => s + i.quantity, 0), h.note])).toEqual([[T + 6 * DAY, 13, null], [T + 2 * DAY, 2, "Retiró en el local"]]);
    expect((await db.select().from(lineDeliveries).where(eq(lineDeliveries.inquiryId, o.id))).reduce((s, d) => s + d.quantity, 0)).toBe(15);
    // Pagos separados: entregar no crea pagos ni cambia el saldo.
    expect(await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, o.id))).toEqual(paysBefore);
    const events = await db.select().from(orderEvents).where(eq(orderEvents.inquiryId, o.id));
    expect(events.filter((e) => e.kind === "delivery").every((e) => e.publicText === null)).toBe(true); // interno, sin aviso al cliente
  });

  it("un pedido ya marcado como entregado (antiguo) conserva su fecha", async () => {
    const o = await order();
    await setCustomerDelivery(db, o.id, { delivered: true, deliveredAt: T + DAY, version: (await track(o.id)).updatedAt }, actor, T + DAY);
    await recordWholesalePartialDelivery(db, o.id, { lines: [{ lineId: o.caja.id, quantity: 5 }, { lineId: o.sobre.id, quantity: 10 }], deliveredAt: T + 4 * DAY, idempotencyKey: key() }, actor, T + 4 * DAY);
    expect((await track(o.id)).customerDeliveredAt).toBe(T + DAY);
  });
});
