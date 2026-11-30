import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customerCreditEntries, customers, inquiries, orderLosses, orderPayments, orderTracks, productOverrides, stockMovements } from "@/db/schema";
import { openTestDb } from "./helpers/pg";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment, voidPayment } from "@/features/pedidos/pagos";
import { addWholesaleCost } from "@/features/pedidos/mayorista-admin";
import { adminOrderDetail, lineProgress, paymentTotals } from "@/features/pedidos/service";
import { recordOrderLoss, voidOrderLoss } from "@/features/customers/losses";
import { applyCustomerCredit } from "@/features/customers/credit";
import { createProfilesFromWholesaleOrders, creditBalances, customerDetail, listCustomers, mergeCustomers, saveCustomer, wholesaleOrdersWithoutCustomer } from "@/features/customers/service";
import { setRecordArchived } from "@/features/admin/record-archives";
import { canonicalCustomerId } from "@/features/customers/aliases";
import { profitReport } from "@/features/costos/service";
import { wholesaleReceipts } from "@/features/contabilidad/service";

let db: Db; let n = 0;
const at = Date.UTC(2026, 10, 20, 15); const lostAt = Date.UTC(2026, 10, 29, 15);
const actor = { id: "owner", email: "owner@example.com" };
const key = () => `customer-loss-${String(++n).padStart(16, "0")}`;
async function order(phone = "+541112345678", amount = 10000) { return (await createManualWholesaleOrder(db, { contactName: "Ana Cliente", contactPhone: phone, amountUsdMinor: amount, rateMinor: 150000, note: null, lines: [{ productId: "storm-sobre", quantity: 2 }], idempotencyKey: key() }, actor, at)).reference; }
async function funded() {
  const id = await order();
  await confirmPayment(db, id, { kind: "sena", currency: "USD", amountMinor: 1000, method: "transferencia", paidAt: at, idempotencyKey: key() }, actor, at);
  for (const [category, amountMinor] of [["mercaderia", 6000], ["envio", 2000], ["aduana", 1000]] as const) await addWholesaleCost(db, id, { category, amountMinor, currency: "USD", idempotencyKey: key() }, actor, at);
  return id;
}
async function lossBody(id: string, quantity = 2, amount = 9000, credit = 1000) {
  const d = (await adminOrderDetail(db, id))!;
  return { lines: [{ lineId: d.items[0].lineId, quantity }], occurredAt: lostAt, reason: "Transportista confirmó el paquete perdido", reference: "Guía de prueba", costCurrency: "USD", costMinor: amount, credits: [{ currency: "USD", amountMinor: credit }], expectedVersion: d.track.updatedAt, idempotencyKey: key() };
}
beforeEach(async () => { db = await openTestDb({ max: 6 }); n = 0; });

describe("pérdidas y cuenta corriente de clientes", () => {
  it("permite saldo mayor al cobrado con advertencia y separa el adicional para no inventar ingresos", async () => {
    const source = await funded(); const base = await lossBody(source, 2, 9000, 1500);
    await expect(recordOrderLoss(db, source, base, actor, lostAt)).rejects.toThrow(/advertencia/);
    const body = { ...base, allowCreditOverride: true };
    const result = await recordOrderLoss(db, source, body, actor, lostAt);
    expect(await recordOrderLoss(db, source, body, actor, lostAt)).toMatchObject({ replayed: true });
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 1500, ARS: 0 });
    expect((await paymentTotals(db, source)).confirmedMinor).toBe(0);
    expect((await wholesaleReceipts(db)).totalMinor).toBe(1_500_000);
    const entries = await db.select().from(customerCreditEntries);
    expect(entries.find((e) => e.kind === "loss_credit")).toMatchObject({ amountMinor: 1000, arsMinor: 1_500_000, sourceInquiryId: source });
    expect(entries.find((e) => e.kind === "goodwill_credit")).toMatchObject({ amountMinor: 500, arsMinor: 750_000, sourceInquiryId: null });
    const target = await order();
    await applyCustomerCredit(db, target, { currency: "USD", amountMinor: 100, occurredAt: lostAt, note: "Uso parcial del crédito otorgado", idempotencyKey: key() }, actor, lostAt);
    // 1400 disponibles cubren cada entrada individual, pero no la suma de 1500.
    await expect(voidOrderLoss(db, source, { lossId: `loss:${body.idempotencyKey}`, reason: "Corregir después de uso parcial" }, actor, lostAt)).rejects.toThrow(/ya se usó/);
    const [payment] = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, target));
    await voidPayment(db, payment.id, { reason: "Deshacer aplicación del saldo" }, actor, lostAt);
    await voidOrderLoss(db, source, { lossId: `loss:${body.idempotencyKey}`, reason: "Corregir crédito autorizado por error" }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 0 });
    expect((await paymentTotals(db, source)).confirmedMinor).toBe(1_500_000);
  });
  it("permite cambiar la moneda del crédito con confirmación sin modificar el cobro original", async () => {
    const source = await funded(); const base = await lossBody(source);
    const result = await recordOrderLoss(db, source, { ...base, allowCreditOverride: true, credits: [{ currency: "ARS", amountMinor: 1_500_000 }] }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 1_500_000 });
    expect((await paymentTotals(db, source)).confirmedMinor).toBe(0);
    expect((await db.select().from(orderPayments))[0]).toMatchObject({ currency: "USD", amountUsdMinor: 1000 });
    expect((await wholesaleReceipts(db)).totalMinor).toBe(1_500_000);
  });
  it("permite otorgar crédito adicional sin seña cobrada, sin crear un ingreso ni un saldo negativo del pedido", async () => {
    const source = await order(); const base = await lossBody(source, 2, 0, 1000);
    const result = await recordOrderLoss(db, source, { ...base, allowCreditOverride: true }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 1000, ARS: 0 });
    expect((await paymentTotals(db, source)).confirmedMinor).toBe(0);
    expect((await wholesaleReceipts(db)).totalMinor).toBe(0);
    expect(await db.select().from(orderPayments)).toHaveLength(0);
  });
  it("conserva una seña en pesos de un pedido en USD y explica por qué no puede crear crédito en dólares", async () => {
    const id = await order(undefined, 130000);
    await confirmPayment(db, id, { kind: "sena", currency: "ARS", amountMinor: 19_500_000, method: "transferencia", paidAt: at, idempotencyKey: key() }, actor, at);
    const body = { ...await lossBody(id, 2, 60000, 12900), credits: [{ currency: "USD", amountMinor: 12900 }, { currency: "ARS", amountMinor: 100 }] };
    await expect(recordOrderLoss(db, id, body, actor, lostAt)).rejects.toThrow(/saldo en USD.*pagos disponibles/);
    expect(await db.select().from(orderLosses)).toHaveLength(0);
    const result = await recordOrderLoss(db, id, { ...body, credits: [{ currency: "ARS", amountMinor: 19_500_000 }], idempotencyKey: key() }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 19_500_000 });
    expect((await paymentTotals(db, id)).confirmedMinor).toBe(0);
    expect((await wholesaleReceipts(db)).totalMinor).toBe(19_500_000);
  });
  it("excluye eliminados al recuperar clientes y bloquea una selección vieja hasta restaurar el pedido", async () => {
    const archived = await order(); const active = await order();
    await db.update(inquiries).set({ customerId: null }); await db.delete(customers);
    await setRecordArchived(db, { kind: "wholesale", recordId: archived, archived: true }, actor, at);
    expect((await wholesaleOrdersWithoutCustomer(db)).map((o) => o.id)).toEqual([active]);
    const result = await createProfilesFromWholesaleOrders(db, { inquiryIds: [active, archived] }, actor.email);
    expect(result.linked).toBe(1); expect(result.errors).toEqual([{ id: archived, message: expect.stringContaining("eliminado") }]);
    expect((await db.select().from(inquiries).where(eq(inquiries.id, archived)))[0].customerId).toBeNull();
    await setRecordArchived(db, { kind: "wholesale", recordId: archived, archived: false }, actor, lostAt);
    expect((await wholesaleOrdersWithoutCustomer(db)).map((o) => o.id)).toEqual([archived]);
  });
  it("unifica perfiles explícitos, conserva las dos monedas y reutiliza ambos contactos sin duplicar ingresos", async () => {
    const source = await funded(); const lost = await recordOrderLoss(db, source, await lossBody(source), actor, lostAt);
    const other = await order("+541198765432");
    const [target] = await db.select().from(inquiries).where(eq(inquiries.id, other));
    const paymentsBefore = await db.select().from(orderPayments);
    await setRecordArchived(db, { kind: "wholesale", recordId: source, archived: true }, actor, lostAt);
    const input = { sourceId: lost.customerId, targetId: target.customerId!, reason: "El dueño confirmó que es la misma persona" };
    expect(await mergeCustomers(db, input, actor, lostAt)).toMatchObject({ targetId: target.customerId, replayed: false });
    expect(await mergeCustomers(db, input, actor, lostAt)).toMatchObject({ replayed: true });
    expect(await canonicalCustomerId(db, lost.customerId)).toBe(target.customerId);
    expect(await listCustomers(db)).toHaveLength(1);
    expect((await listCustomers(db, "+541112345678"))[0].id).toBe(target.customerId);
    expect(await creditBalances(db, target.customerId!)).toEqual({ USD: 1000, ARS: 0 });
    const profile = (await customerDetail(db, target.customerId!))!;
    expect(profile.orders).toHaveLength(2); expect(profile.orders.filter((o) => o.archived)).toHaveLength(1);
    const next = await order();
    expect((await db.select().from(inquiries).where(eq(inquiries.id, next)))[0].customerId).toBe(target.customerId);
    expect(await listCustomers(db)).toHaveLength(1);
    expect(await db.select().from(orderPayments)).toEqual(paymentsBefore);
    expect(await db.select().from(customers)).toHaveLength(2); // El original se conserva como alias.
  });
  it("recupera mayoristas anteriores por teléfono sin duplicar perfiles ni cobros ante reintentos concurrentes", async () => {
    const first = await funded(); const second = await order();
    await db.update(inquiries).set({ customerId: null });
    await db.delete(customers);
    const payments = await db.select().from(orderPayments); const tracks = await db.select().from(orderTracks);
    expect(await wholesaleOrdersWithoutCustomer(db)).toHaveLength(2);
    const results = await Promise.all([createProfilesFromWholesaleOrders(db, { inquiryIds: [first, second] }, actor.email), createProfilesFromWholesaleOrders(db, { inquiryIds: [second, first] }, actor.email)]);
    expect(results.reduce((n, r) => n + r.linked, 0)).toBe(2);
    expect(results.flatMap((r) => r.errors)).toEqual([]);
    expect(await db.select().from(customers)).toHaveLength(1);
    expect(await wholesaleOrdersWithoutCustomer(db)).toHaveLength(0);
    expect(await db.select().from(orderPayments)).toEqual(payments);
    expect(await db.select().from(orderTracks)).toEqual(tracks);
    const [profile] = await db.select().from(customers);
    expect((await customerDetail(db, profile.id))!.orders).toHaveLength(2);
  });
  it("no une mayoristas antiguos por nombre y deja los datos incompletos para revisión", async () => {
    const first = await order(); const second = await order("+541187654321"); const missing = await order("+541112121212");
    await db.update(inquiries).set({ customerId: null }); await db.delete(customers);
    await db.update(inquiries).set({ contactPhone: null }).where(eq(inquiries.id, missing));
    const result = await createProfilesFromWholesaleOrders(db, { inquiryIds: [first, second, missing] }, actor.email);
    expect(result.linked).toBe(2); expect(result.errors).toHaveLength(1); expect(result.errors[0].id).toBe(missing);
    expect(await db.select().from(customers)).toHaveLength(2);
    expect((await wholesaleOrdersWithoutCustomer(db)).map((o) => o.id)).toEqual([missing]);
    expect(await db.select().from(customerCreditEntries)).toHaveLength(0);
  });
  it("asocia los pedidos anteriores a un perfil guardado y el siguiente mayorista reutiliza ese perfil", async () => {
    const previous = await order();
    const [profile] = await db.select().from(customers);
    await db.update(inquiries).set({ customerId: null }).where(eq(inquiries.id, previous));
    expect(await createProfilesFromWholesaleOrders(db, { inquiryIds: [previous, previous] }, actor.email)).toMatchObject({ linked: 1, errors: [] });
    const next = await createManualWholesaleOrder(db, { customerId: profile.id, contactName: profile.name, contactPhone: profile.phone, amountUsdMinor: 10000, rateMinor: 150000, note: null, lines: [{ productId: "storm-sobre", quantity: 1 }], idempotencyKey: key() }, actor, at);
    expect((await db.select().from(inquiries).where(eq(inquiries.id, next.reference)))[0].customerId).toBe(profile.id);
    expect(await db.select().from(customers)).toHaveLength(1);
  });
  it("conserva la seña, registra la pérdida del mes y aplica el saldo a otro pedido sin inventar ingresos ni stock", async () => {
    const id = await funded(); const body = await lossBody(id);
    const beforeStock = await db.select().from(productOverrides);
    const result = await recordOrderLoss(db, id, body, actor, lostAt);
    expect(await recordOrderLoss(db, id, body, actor, lostAt)).toMatchObject({ replayed: true });
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 1000, ARS: 0 });
    expect((await paymentTotals(db, id)).confirmedMinor).toBe(0);
    expect((await lineProgress(db, id))[0]).toMatchObject({ lost: 2, deliverable: 0, notShipped: 0 });
    expect((await db.select().from(orderPayments)).filter((p) => p.creditEntryId === null)).toHaveLength(1);
    const report = await profitReport(db, { from: "2026-11-01", to: "2026-11-30" });
    expect(report.totals).toMatchObject({ billedMinor: 0, lostCostMinor: 13_500_000, profitMinor: -13_500_000 });
    const target = await order(undefined, 20000);
    const apply = { currency: "USD", amountMinor: 1000, occurredAt: lostAt, note: "Seña conservada del pedido perdido", idempotencyKey: key() };
    await applyCustomerCredit(db, target, apply, actor, lostAt);
    expect(await applyCustomerCredit(db, target, apply, actor, lostAt)).toEqual({ replayed: true });
    expect((await paymentTotals(db, target)).confirmedMinor).toBe(1_500_000);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 0 });
    expect((await wholesaleReceipts(db)).totalMinor).toBe(1_500_000);
    const profile = (await customerDetail(db, result.customerId))!;
    expect(profile.orders).toHaveLength(2); expect(profile.spent.USD).toBe(1000); expect(profile.paidArsEquivalent).toBe(1_500_000);
    expect(await db.select().from(productOverrides)).toEqual(beforeStock); expect(await db.select().from(stockMovements)).toHaveLength(0);
  });
  it("reparte pérdidas parciales sin duplicar costos ni exceder la seña cobrada", async () => {
    const id = await funded(); const first = await lossBody(id, 1, 4500, 500);
    await recordOrderLoss(db, id, first, actor, lostAt);
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id));
    expect(track).toMatchObject({ agreedUsdMinor: 5000, agreedMinor: 7_500_000, cancelledAt: null });
    const report = await profitReport(db);
    expect(report.totals).toMatchObject({ billedMinor: 7_500_000, costMinor: 13_500_000, profitMinor: -6_000_000 });
    await expect(recordOrderLoss(db, id, await lossBody(id, 1, 4500, 501), actor, lostAt)).rejects.toMatchObject({ code: "order_rule" });
    expect(await db.select().from(orderLosses)).toHaveLength(1);
    await recordOrderLoss(db, id, await lossBody(id, 1, 4500, 500), actor, lostAt);
    expect((await profitReport(db)).totals).toMatchObject({ billedMinor: 0, lostCostMinor: 13_500_000, profitMinor: -13_500_000 });
  });
  it("la pérdida aparece por la fecha real, aunque la compra sea de un mes anterior", async () => {
    const id = await funded(); const body = await lossBody(id);
    const december = Date.UTC(2026, 11, 2, 15);
    await recordOrderLoss(db, id, { ...body, occurredAt: december }, actor, december);
    expect((await profitReport(db, { from: "2026-11-01", to: "2026-11-30" })).totals.lostCostMinor).toBe(0);
    expect((await profitReport(db, { from: "2026-12-01", to: "2026-12-31" })).totals.profitMinor).toBe(-13_500_000);
  });
  it("serializa aplicaciones simultáneas y evita gastar dos veces el mismo saldo", async () => {
    const source = await funded(); const result = await recordOrderLoss(db, source, await lossBody(source), actor, lostAt);
    const one = await order(); const two = await order();
    const input = () => ({ currency: "USD", amountMinor: 1000, occurredAt: lostAt, note: "Usar saldo disponible", idempotencyKey: key() });
    const results = await Promise.allSettled([applyCustomerCredit(db, one, input(), actor, lostAt), applyCustomerCredit(db, two, input(), actor, lostAt)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 0 });
  });
  it("anular una aplicación devuelve el saldo, pero no permite anular el pago que lo respalda", async () => {
    const source = await funded(); const original = (await db.select().from(orderPayments))[0];
    const result = await recordOrderLoss(db, source, await lossBody(source), actor, lostAt);
    await expect(voidPayment(db, original.id, { reason: "Pago equivocado" }, actor, lostAt)).rejects.toMatchObject({ code: "order_rule" });
    const target = await order();
    await applyCustomerCredit(db, target, { currency: "USD", amountMinor: 1000, occurredAt: lostAt, note: "Aplicar seña anterior", idempotencyKey: key() }, actor, lostAt);
    const [applied] = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, target));
    await voidPayment(db, applied.id, { reason: "Aplicación equivocada" }, actor, lostAt);
    await voidPayment(db, applied.id, { reason: "Aplicación equivocada" }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 1000, ARS: 0 });
    expect((await paymentTotals(db, target)).confirmedMinor).toBe(0);
  });
  it("reutiliza el perfil por teléfono o correo, nunca solo por nombre", async () => {
    const id = await order(); const other = await order("54 11 1234-5678");
    const rows = await db.select().from(inquiries);
    expect(rows.find((r) => r.id === id)!.customerId).toBe(rows.find((r) => r.id === other)!.customerId);
    const separate = await saveCustomer(db, { customer: { name: "Ana Cliente" } }, actor.email, at);
    expect(separate!.id).not.toBe(rows[0].customerId);
    expect(await db.select().from(customers)).toHaveLength(2);
    expect(await db.select().from(customerCreditEntries)).toHaveLength(0);
  });
  it("revierte una pérdida equivocada sin borrar el historial y bloquea revertir crédito ya gastado", async () => {
    const source = await funded(); const body = await lossBody(source);
    const result = await recordOrderLoss(db, source, body, actor, lostAt);
    const target = await order();
    await applyCustomerCredit(db, target, { currency: "USD", amountMinor: 1000, occurredAt: lostAt, note: "Aplicar crédito por pérdida", idempotencyKey: key() }, actor, lostAt);
    await expect(voidOrderLoss(db, source, { lossId: `loss:${body.idempotencyKey}`, reason: "Pérdida cargada por error" }, actor, lostAt)).rejects.toMatchObject({ code: "order_rule" });
    const [applied] = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, target));
    await voidPayment(db, applied.id, { reason: "Deshacer aplicación para corregir" }, actor, lostAt);
    await voidOrderLoss(db, source, { lossId: `loss:${body.idempotencyKey}`, reason: "Pérdida cargada por error" }, actor, lostAt);
    expect(await creditBalances(db, result.customerId)).toEqual({ USD: 0, ARS: 0 });
    expect((await paymentTotals(db, source)).confirmedMinor).toBe(1_500_000);
    expect((await lineProgress(db, source))[0].lost).toBe(0);
    expect((await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, source)))[0]).toMatchObject({ agreedUsdMinor: 10000, agreedMinor: 15_000_000, cancelledAt: null });
    expect((await db.select().from(orderLosses))[0].voidedAt).toBe(lostAt);
    expect((await profitReport(db)).totals.lostCostMinor).toBe(0);
  });
  it("mantiene USD y pesos separados y usa la cotización del pedido de destino sin crear otro cobro", async () => {
    const source = await funded(); await recordOrderLoss(db, source, await lossBody(source), actor, lostAt);
    const target = (await createManualWholesaleOrder(db, { contactName: "Ana Cliente", contactPhone: "+541112345678", amountUsdMinor: 10000, rateMinor: 200000, note: null, lines: [{ productId: "storm-sobre", quantity: 1 }], idempotencyKey: key() }, actor, lostAt)).reference;
    await expect(applyCustomerCredit(db, target, { currency: "ARS", amountMinor: 1000, occurredAt: lostAt, note: "No hay saldo en pesos", idempotencyKey: key() }, actor, lostAt)).rejects.toMatchObject({ code: "order_rule" });
    await applyCustomerCredit(db, target, { currency: "USD", amountMinor: 1000, occurredAt: lostAt, note: "Cotización histórica del destino", idempotencyKey: key() }, actor, lostAt);
    expect((await paymentTotals(db, target)).confirmedMinor).toBe(2_000_000);
    expect((await wholesaleReceipts(db)).totalMinor).toBe(1_500_000);
  });
});
