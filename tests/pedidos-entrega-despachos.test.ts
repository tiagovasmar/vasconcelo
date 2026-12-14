import { hiddenDispatches, setDispatchHidden } from "@/features/importaciones/dispatch-visibility";
import fs from "node:fs";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { adminSettings, costExpenses, costPurchaseItems, costPurchases, importAllocations, inquiryLines, orderEvents, orderPayments, orderTracks } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { spendingReport } from "@/features/contabilidad/spending";
import { createPurchase } from "@/features/costos/service";
import { createDispatchFromLines, purchaseUnitSummary } from "@/features/importaciones/dispatch-lines";
import { rememberInvoiceProducts, rememberedMap } from "@/features/importaciones/factura-server";
import { matchInvoiceLine } from "@/features/importaciones/factura-samurai";
import { createInternalArticle, purchaseProductOptions } from "@/features/importaciones/internal-articles";
import { assignPurchaseUnits, orderLinkedCosts, unassignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { orderDispatchLinks } from "@/features/importaciones/order-dispatches";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { incomingProducts } from "@/features/importaciones/service";
import { deletePurchase } from "@/features/importaciones/purchase-delete";
import { adminSearch, exactRef } from "@/features/admin/buscar";
import { updateShipmentCosts, updateShipmentMetadata, updateShipmentStatus } from "@/features/pedidos/envios";
import { setCustomerDelivery } from "@/features/pedidos/entrega-mayorista";
import { isFullyPaid, wholesaleSection } from "@/features/pedidos/estado-mayorista";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment, voidPayment } from "@/features/pedidos/pagos";
import { customerOrderView, listOrders } from "@/features/pedidos/service";
import { boughtProgress, wholesaleLineOrderStatus } from "@/features/pedidos/wholesale-line-checks";
import { openTestDb, type TestDb } from "./helpers/pg";

/**
 * Tanda del 08/12/2026: entrega y finalizados de pedidos mayoristas, checklist de compra automático, seguimiento desde despachos, número correlativo de
 * compras, artículos internos de la factura de Samurai e integridad de gastos. PostgreSQL descartable y datos ficticios.
 */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
const T = Date.now() - 20 * DAY;
let db: TestDb;
let n = 0;
const key = () => `entrega-desp-${String(++n).padStart(8, "0")}`;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function code(p: Promise<unknown>) {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}

/** Pedido mayorista manual (USD 200 a $1.500). Con `deposit`, se confirma la seña: sin seña sus unidades no pueden viajar en un despacho. */
async function order(name: string, lines: Array<{ productId: string; quantity: number }>, deposit = false) {
  const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines, idempotencyKey: key() }, actor, T);
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, reference));
  if (deposit) await confirmPayment(db, reference, { kind: "sena", method: "transferencia", amountMinor: senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor)!, paidAt: T, idempotencyKey: key() }, actor, T);
  const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  return { id: reference, total: track.agreedMinor!, line: (productId: string) => ls.find((l) => l.productId === productId)!.id };
}
const pay = (id: string, amountMinor: number) => confirmPayment(db, id, { kind: "otro", method: "transferencia", amountMinor, paidAt: T + DAY, idempotencyKey: key() }, actor, T + DAY);
const row = async (id: string) => (await listOrders(db, { kind: "mayorista" })).find((r) => r.reference === id)!;
const version = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0].updatedAt;
const deliver = async (id: string, delivered: boolean, at?: number) => setCustomerDelivery(db, id, { delivered, deliveredAt: at, version: await version(id) }, actor, T + 3 * DAY);

const rmb = (items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>, extra: Record<string, unknown> = {}) => ({
  supplier: "Agente China (prueba)", reference: `CN-${n}`, purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000, items, expenses: [], idempotencyKey: key(), ...extra,
});
const yen = (items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>, extra: Record<string, unknown> = {}) => ({
  supplier: "Samurai Sword Tokyo", reference: `Pedido ${n}`, purchasedAt: T, currency: "JPY", rateToArs10k: 91_500, rmbPerUsd10k: 1_500_000, usdToArs10k: 13_725_000, items, expenses: [], idempotencyKey: key(), ...extra,
});
async function purchase(body: Record<string, unknown>, now = T) {
  const { id } = await createPurchase(db, body, actor, now, { managedImport: true });
  const rows = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
  const [p] = await db.select().from(costPurchases).where(eq(costPurchases.id, id));
  return { id, number: p.number, item: (i = 0) => rows[i].id };
}
const assign = (o: { id: string; line: (p: string) => number }, productId: string, itemId: number, quantity: number) =>
  assignPurchaseUnits(db, { inquiryId: o.id, orderLineId: o.line(productId), itemId, quantity, idempotencyKey: key() }, actor, T);
const dispatch = (label: string, lines: Array<{ itemId: number; quantity: number; expectedPending: number }>, leg: "miami" | "argentina") =>
  createDispatchFromLines(db, { label, idempotencyKey: key(), lines, leg }, actor, T + DAY);
const status = (shipmentId: string, s: string, at: number) => updateShipmentStatus(db, shipmentId, { status: s, occurredAt: at, idempotencyKey: key() }, actor, at);

describe("Pedidos mayoristas: pago y entrega por separado (escenarios 1 a 4)", () => {
  it("pagado y pendiente de entrega, entregado con saldo, pagado y entregado → Finalizados; anular un pago o desmarcar la entrega vuelve a Activos", async () => {
    const a = await order("Pagado sin entregar (prueba)", [{ productId: CAJA, quantity: 2 }]);
    const b = await order("Entregado con saldo (prueba)", [{ productId: CAJA, quantity: 2 }]);

    // 1. Pago completo, entrega pendiente → Activos, con FINALIZADO (pago) y «pendiente de entrega».
    await pay(a.id, a.total);
    let ra = await row(a.id);
    expect([isFullyPaid(ra), ra.deliveredAt, wholesaleSection(ra)]).toEqual([true, null, "activos"]);

    // 2. Entregado con saldo pendiente → Activos.
    await pay(b.id, Math.round(b.total / 2));
    await deliver(b.id, true, T + 2 * DAY);
    const rb = await row(b.id);
    expect([isFullyPaid(rb), rb.deliveredAt, wholesaleSection(rb)]).toEqual([false, T + 2 * DAY, "activos"]);

    // 3. Pagado y entregado → Finalizados. Fecha automática = ahora; el historial lo registra y el cliente no lo ve.
    const done = await deliver(a.id, true);
    expect(done).toMatchObject({ delivered: true, deliveredAt: T + 3 * DAY, changed: true });
    ra = await row(a.id);
    expect(wholesaleSection(ra)).toBe("finalizados");
    const events = await db.select().from(orderEvents).where(and(eq(orderEvents.inquiryId, a.id), eq(orderEvents.kind, "delivery")));
    expect(events.map((e) => [e.publicText, e.internalText?.startsWith("Pedido entregado al cliente")])).toEqual([[null, true]]);
    expect(JSON.stringify((await customerOrderView(db, a.id))!.timeline)).not.toContain("entregado al cliente");
    // Repetir no cambia nada; una pestaña vieja no pisa el dato; corregir la fecha queda en el historial.
    expect((await deliver(a.id, true, T + 3 * DAY)).changed).toBe(false);
    expect(await code(setCustomerDelivery(db, a.id, { delivered: true, deliveredAt: T + 2 * DAY, version: 1 }, actor, T + 3 * DAY))).toBe("stale");
    await deliver(a.id, true, T + 2 * DAY);
    expect((await row(a.id)).deliveredAt).toBe(T + 2 * DAY);
    expect(await code(deliver(a.id, true, T + 30 * DAY))).toBe("invalid_input");

    // 4. Anular un pago → vuelve a Activos (sigue entregado). Volver a pagar → Finalizados. Desmarcar la entrega → Activos.
    const [payment] = await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, a.id));
    await voidPayment(db, payment.id, { reason: "Cargado por error (prueba)" }, actor, T + 4 * DAY);
    ra = await row(a.id);
    expect([isFullyPaid(ra), wholesaleSection(ra)]).toEqual([false, "activos"]);
    await pay(a.id, a.total);
    expect(wholesaleSection(await row(a.id))).toBe("finalizados");
    await deliver(a.id, false);
    ra = await row(a.id);
    expect([ra.deliveredAt, wholesaleSection(ra)]).toEqual([null, "activos"]);
    expect((await db.select().from(orderEvents).where(and(eq(orderEvents.inquiryId, a.id), eq(orderEvents.kind, "delivery")))).length).toBe(3);
  });

  it("los cancelados conservan su tratamiento (sección propia, nunca Finalizados) y no admiten marcar la entrega", async () => {
    const c = await order("Cancelado (prueba)", [{ productId: CAJA, quantity: 1 }]);
    await db.update(orderTracks).set({ cancelledAt: T + DAY }).where(eq(orderTracks.inquiryId, c.id));
    expect(wholesaleSection(await row(c.id))).toBe("cancelados");
    expect(await code(deliver(c.id, true))).toBe("order_rule");
  });
});

describe("Checklist de productos comprados (escenario 5)", () => {
  it("cuenta las unidades asignadas desde dos compras: 0/4 → 3/4 parcial → 4/4 comprado; quitar vuelve atrás; una marca manual vieja no se suma dos veces", async () => {
    const o = await order("Checklist (prueba)", [{ productId: CAJA, quantity: 4 }, { productId: SOBRE, quantity: 2 }]);
    const p1 = await purchase(rmb([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 50_000 }]));
    const p2 = await purchase(yen([{ productId: CAJA, quantity: 5, unitPriceOriginalMinor: 1_500_000 }]));
    const lines = [{ id: o.line(CAJA), quantity: 4 }, { id: o.line(SOBRE), quantity: 2 }];
    const st = async () => wholesaleLineOrderStatus(db, lines);

    expect((await st()).get(o.line(CAJA))).toMatchObject({ bought: 0, state: "sin_comprar" });
    await assign(o, CAJA, p1.item(), 2);
    await assign(o, CAJA, p2.item(), 1);
    expect((await st()).get(o.line(CAJA))).toMatchObject({ assigned: 3, bought: 3, state: "parcial", ordered: false });
    expect(boughtProgress((await st()).values())).toEqual({ bought: 3, total: 6, percent: 50 });
    await assign(o, CAJA, p2.item(), 1);
    expect((await st()).get(o.line(CAJA))).toMatchObject({ bought: 4, state: "comprado", ordered: true });
    const [last] = await db.select().from(importAllocations).where(eq(importAllocations.itemId, p2.item()));
    await unassignPurchaseUnits(db, { allocationId: last.id, quantity: 2, idempotencyKey: key() }, actor, T);
    expect((await st()).get(o.line(CAJA))).toMatchObject({ bought: 2, state: "parcial" });

    // Marca manual anterior del sobre (casilla vieja) + 1 unidad asignada: cuenta la línea completa una sola vez (2/2), no 3.
    await db.insert(adminSettings).values({ key: `wholesale_line_check:${o.line(SOBRE)}`, value: JSON.stringify({ ordered: true, note: "nota (prueba)" }), updatedAt: T, updatedByEmail: actor.email });
    const p3 = await purchase(rmb([{ productId: SOBRE, quantity: 3, unitPriceOriginalMinor: 3_000 }]));
    await assign(o, SOBRE, p3.item(), 1);
    expect((await st()).get(o.line(SOBRE))).toMatchObject({ assigned: 1, bought: 2, legacy: true, state: "comprado", check: { note: "nota (prueba)" } });
    expect(boughtProgress((await st()).values())).toEqual({ bought: 4, total: 6, percent: 66 });
  });
});

describe("Seguimiento desde despachos (escenarios 6 a 9)", () => {
  it("tres pedidos comparten un despacho y cada uno ve solo sus unidades; cambiar el tracking se refleja en los tres", async () => {
    const [a, b, c] = await Promise.all(["A", "B", "C"].map((x) => order(`Cliente ${x} (prueba)`, [{ productId: CAJA, quantity: 3 }], true)));
    const p = await purchase(rmb([{ productId: CAJA, quantity: 10, unitPriceOriginalMinor: 50_000 }]));
    await assign(a, CAJA, p.item(), 3);
    await assign(b, CAJA, p.item(), 2);
    await assign(c, CAJA, p.item(), 3);
    const d = await dispatch("China → Argentina (prueba)", [{ itemId: p.item(), quantity: 10, expectedPending: 10 }], "argentina");
    await updateShipmentMetadata(db, d.id, { carrier: "FedEx", trackingNumber: "123456789" }, T + DAY);
    await status(d.id, "enviado_proveedor", T + 2 * DAY);
    const links = await orderDispatchLinks(db, [a.id, b.id, c.id]);
    expect([a, b, c].map((o) => links.get(o.id)!.map((l) => [l.origin, l.destination, l.carrier, l.trackingNumber, l.units, l.statusLabel, l.sentAt]))).toEqual([
      [["China", "Argentina", "FedEx", "123456789", 3, "En camino", T + 2 * DAY]],
      [["China", "Argentina", "FedEx", "123456789", 2, "En camino", T + 2 * DAY]],
      [["China", "Argentina", "FedEx", "123456789", 3, "En camino", T + 2 * DAY]],
    ]);
    expect(links.get(a.id)![0].trackingUrl).toBe("https://www.fedex.com/fedextrack/?trknbr=123456789");
    expect(links.get(b.id)![0].lines).toEqual([{ lineId: b.line(CAJA), title: expect.any(String), quantity: 2 }]);

    await setDispatchHidden(db, d.id, true, actor.email);
    expect(await hiddenDispatches(db, [d.id])).toEqual(new Set([d.id]));
    // 9. Corregir el tracking en Despachos: los tres pedidos lo ven sin copiar nada.
    await updateShipmentMetadata(db, d.id, { carrier: "DHL Express", trackingNumber: "JD0002" }, T + 3 * DAY);
    const again = await orderDispatchLinks(db, [a.id, b.id, c.id]);
    await setDispatchHidden(db, d.id, false, actor.email);
    expect((await hiddenDispatches(db, [d.id])).size).toBe(0);
    expect(await orderDispatchLinks(db, [a.id, b.id, c.id])).toEqual(again);
    expect([...again.values()].map((l) => [l[0].carrier, l[0].trackingNumber, l[0].trackingUrl?.includes("dhl.com")])).toEqual([["DHL Express", "JD0002", true], ["DHL Express", "JD0002", true], ["DHL Express", "JD0002", true]]);
  });

  it("un pedido con dos despachos (6 directo de China y 4 por Miami) y el tramo Miami → Argentina conserva el historial de los dos tramos", async () => {
    const o = await order("Diez cajas (prueba)", [{ productId: CAJA, quantity: 10 }], true);
    const china = await purchase(rmb([{ productId: CAJA, quantity: 6, unitPriceOriginalMinor: 50_000 }]));
    const japan = await purchase(yen([{ productId: CAJA, quantity: 4, unitPriceOriginalMinor: 1_500_000 }]));
    await assign(o, CAJA, china.item(), 6);
    await assign(o, CAJA, japan.item(), 4);
    const direct = await dispatch("China → Argentina (prueba)", [{ itemId: china.item(), quantity: 6, expectedPending: 6 }], "argentina");
    await updateShipmentMetadata(db, direct.id, { carrier: "FedEx", trackingNumber: "123456789" }, T);
    await status(direct.id, "enviado_proveedor", T + 2 * DAY);
    const miami = await dispatch("Japón → Miami (prueba)", [{ itemId: japan.item(), quantity: 4, expectedPending: 4 }], "miami");
    await updateShipmentMetadata(db, miami.id, { carrier: "DHL", trackingNumber: "987654321" }, T);
    await status(miami.id, "enviado_proveedor", T + 3 * DAY);

    // 7. Dos despachos distintos, cada uno con sus unidades.
    let links = (await orderDispatchLinks(db, [o.id])).get(o.id)!;
    expect(links.map((l) => [l.origin, l.destination, l.carrier, l.units, l.statusLabel])).toEqual([
      ["China", "Argentina", "FedEx", 6, "En camino"],
      ["Japón", "Miami", "DHL", 4, "En camino a Miami"],
    ]);

    // 8. Llega a Miami y sale el tramo Miami → Argentina: se ven los dos tramos (el de Miami como historial).
    await status(miami.id, "recibido_origen", T + 5 * DAY);
    const toArg = await dispatch("Miami → Argentina (prueba)", [{ itemId: japan.item(), quantity: 4, expectedPending: 4 }], "argentina");
    await updateShipmentMetadata(db, toArg.id, { carrier: "UPS", trackingNumber: "1Z999" }, T);
    await status(toArg.id, "enviado_proveedor", T + 6 * DAY);
    links = (await orderDispatchLinks(db, [o.id])).get(o.id)!;
    expect(links.map((l) => [l.origin, l.destination, l.carrier, l.trackingNumber, l.units, l.statusLabel])).toEqual([
      ["China", "Argentina", "FedEx", "123456789", 6, "En camino"],
      ["Japón", "Miami", "DHL", "987654321", 4, "Llegó a Miami"],
      ["Miami", "Argentina", "UPS", "1Z999", 4, "En camino"],
    ]);
    // Las unidades que pasaron por Miami cuentan una sola vez como despachadas.
    expect((await purchaseUnitSummary(db, [japan.id])).get(japan.id)).toMatchObject({ units: 4, customers: 4, dispatched: 4 });
  });
});

describe("Número correlativo de compras (escenarios 10 y 11)", () => {
  it("numera las históricas por fecha de creación (empate por id), las nuevas siguen y dos simultáneas no comparten número", async () => {
    // Backfill de la migración, sobre una copia: misma sentencia que 0034.
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0034_pedidos_entrega_compras_numero.sql"), "utf8");
    const backfill = migration.split("--> statement-breakpoint").find((s) => s.includes("row_number()"))!.trim();
    await db.execute(sql.raw(`create temp table cp_copy as select id, created_at, null::integer as number from cost_purchases limit 0`));
    await db.execute(sql.raw(`insert into cp_copy (id, created_at) values ('CO-BBBB', 200), ('CO-AAAA', 200), ('CO-ZZZZ', 100), ('CO-CCCC', 300)`));
    await db.execute(sql.raw(backfill.replaceAll('"cost_purchases"', "cp_copy")));
    const numbered = (await db.execute(sql.raw(`select id, number from cp_copy order by number`))) as unknown as Array<{ id: string; number: number }>;
    expect(numbered.map((r) => `${r.number}:${r.id}`)).toEqual(["1:CO-ZZZZ", "2:CO-AAAA", "3:CO-BBBB", "4:CO-CCCC"]);

    const first = await purchase(rmb([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 50_000 }]));
    const second = await purchase(rmb([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 50_000 }]));
    expect(second.number).toBe(first.number + 1);
    const together = await Promise.all(Array.from({ length: 6 }, () => createPurchase(db, rmb([{ productId: SOBRE, quantity: 1, unitPriceOriginalMinor: 3_000 }]), actor, T, { managedImport: true })));
    const numbers = (await db.select({ id: costPurchases.id, number: costPurchases.number }).from(costPurchases)).filter((r) => together.some((t) => t.id === r.id)).map((r) => r.number).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(6);
    expect(numbers[0]).toBeGreaterThan(second.number);
    // Editar una compra no cambia su número.
    await createPurchase(db, rmb([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 50_000 }]), actor, T, { managedImport: true, editId: first.id });
    expect((await db.select().from(costPurchases).where(eq(costPurchases.id, first.id)))[0].number).toBe(first.number);
  });

  it("eliminar una compra no cambia los números de las demás ni se reutiliza; «#N» la encuentra", async () => {
    const p = [];
    for (let i = 0; i < 5; i++) p.push(await purchase(rmb([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 50_000 }])));
    await deletePurchase(db, { purchaseId: p[4].id, mode: "eliminar" }, actor, T);
    // Aunque la fila se borrara por completo, la secuencia no vuelve atrás.
    await db.delete(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, p[3].id));
    await db.delete(costPurchases).where(eq(costPurchases.id, p[3].id));
    const next = await purchase(rmb([{ productId: CAJA, quantity: 1, unitPriceOriginalMinor: 50_000 }]));
    expect(next.number).toBe(p[4].number + 1);
    const after = await db.select({ id: costPurchases.id, number: costPurchases.number }).from(costPurchases);
    expect(p.slice(0, 3).map((x) => after.find((r) => r.id === x.id)!.number)).toEqual(p.slice(0, 3).map((x) => x.number));
    expect(await exactRef(db as never, `#${p[1].number}`)).toBe(`/admin/compras/${p[1].id}`);
    expect((await adminSearch(db as never, `#${p[2].number}`)).filter((h) => h.kind === "Compra").map((h) => h.href)).toEqual([`/admin/compras/${p[2].id}`]);
    expect(await exactRef(db as never, "#99999")).toBeNull();
  });
});

describe("Factura con productos desconocidos (escenario 12)", () => {
  it("indica el renglón exacto, permite crear un artículo interno, guardar la compra y recordar la asociación", async () => {
    const body = yen([{ productId: CAJA, quantity: 14, unitPriceOriginalMinor: 1_500_000 }, { productId: "magikarp-no-existe", quantity: 1, unitPriceOriginalMinor: 350_000 }]);
    let error: { code?: string; details?: unknown; message?: string } = {};
    try { await createPurchase(db, body, actor, T, { managedImport: true }); } catch (e) { error = e as typeof error; }
    expect(error).toMatchObject({ code: "invalid_input", details: { rows: [1] } });
    expect(error.message).toContain("renglón 2");

    const { article, created } = await createInternalArticle(db, { title: "Magikarp AR 080/073 (carta suelta)", category: "carta" }, actor, T);
    expect(created).toBe(true);
    expect(article.id.startsWith("interno-magikarp")).toBe(true);
    // Un segundo intento con el mismo nombre no duplica.
    expect((await createInternalArticle(db, { title: "magikarp ar 080/073 (carta suelta)", category: "carta" }, actor, T)).article.id).toBe(article.id);
    expect(await code(createInternalArticle(db, { title: "X", category: "carta" }, actor, T))).toBe("invalid_input");

    const saved = await purchase({ ...body, idempotencyKey: key(), items: [body.items[0], { ...body.items[1], productId: article.id }] });
    const items = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, saved.id));
    expect(items.map((i) => i.productId)).toContain(article.id);
    expect((await purchaseProductOptions(db)).find((o) => o.value === article.id)?.label).toContain("interno");
    expect(catalog.products.some((p) => p.id === article.id)).toBe(false);

    await rememberInvoiceProducts(db, { pairs: [{ key: "magikarp ar 080 073", productId: article.id }] }, actor.email);
    const remembered = await rememberedMap(db as never);
    expect(remembered["magikarp ar 080 073"]).toBe(article.id);
    expect(matchInvoiceLine({ name: "Magikarp AR 080/073" }, [{ id: article.id, title: article.title, sku: article.id, kind: "interno" }], { [Object.keys(remembered)[0]]: article.id }).productId).toBe(article.id);
  });
});

describe("Integridad de costos y gastos (escenario 13)", () => {
  it("el envío de una compra que viaja por Miami se cuenta una sola vez y una compra eliminada no suma; el costo del pedido no duplica unidades", async () => {
    const o = await order("Costos (prueba)", [{ productId: CAJA, quantity: 2 }], true);
    const shipping = { kind: "envio", currency: "JPY", amountMinor: 600_000, allocation: "unidades", certainty: "definitivo", description: "Shipping", manual: null };
    const japan = await purchase(yen([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 1_500_000 }], { orderedAt: T, expenses: [shipping] }));
    await db.update(costPurchases).set({ orderedAt: T }).where(eq(costPurchases.id, japan.id));
    await assign(o, CAJA, japan.item(), 2);
    const purchaseShippingArs = (await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, japan.id)))[0].amountMinor!;
    const before = await spendingReport(db as never, {});
    const shippingOf = (r: Awaited<ReturnType<typeof spendingReport>>) => r.purchase.find((x) => x.key === "shipping")?.total ?? 0;
    expect(shippingOf(before)).toBe(purchaseShippingArs);

    // Tramo a Miami con el mismo envío cargado: el gasto pasa a contarse en el tramo, no dos veces.
    const leg = await dispatch("Japón → Miami (prueba)", [{ itemId: japan.item(), quantity: 2, expectedPending: 2 }], "miami");
    await updateShipmentCosts(db, leg.id, { freightCurrency: "JPY", freightAmountMinor: 600_000, freightRateText: "9,15" }, T + DAY);
    const withLeg = await spendingReport(db as never, {});
    expect(shippingOf(withLeg)).toBe(purchaseShippingArs);

    // Despacho Miami → Argentina con su envío: se suma ese tramo (antes desaparecía el de Miami).
    await status(leg.id, "enviado_proveedor", T + 2 * DAY);
    await status(leg.id, "recibido_origen", T + 3 * DAY);
    const arg = await dispatch("Miami → Argentina (prueba)", [{ itemId: japan.item(), quantity: 2, expectedPending: 2 }], "argentina");
    await updateShipmentCosts(db, arg.id, { freightCurrency: "USD", freightAmountMinor: 4_000, freightRateText: "1.000", customsCurrency: "ARS", customsAmountMinor: 0 }, T + 4 * DAY);
    const both = await spendingReport(db as never, {});
    expect(shippingOf(both)).toBe(purchaseShippingArs + 4_000_000);
    const costs = (await orderLinkedCosts(db, [o.id])).get(o.id)!;
    expect([costs.units, costs.orderUnits, costs.freightMinor]).toEqual([2, 2, purchaseShippingArs + 4_000_000]);

    // Una compra eliminada (sin movimientos) deja de sumar (10 sobres × 30 RMB × $200 = $60.000); una archivada con movimientos sigue sumando.
    const extra = await purchase(rmb([{ productId: SOBRE, quantity: 10, unitPriceOriginalMinor: 3_000 }]));
    await db.update(costPurchases).set({ orderedAt: T }).where(eq(costPurchases.id, extra.id));
    const products = (r: Awaited<ReturnType<typeof spendingReport>>) => r.purchase.find((x) => x.key === "products")?.total ?? 0;
    const withExtra = products(await spendingReport(db as never, {}));
    await deletePurchase(db, { purchaseId: extra.id, mode: "eliminar" }, actor, T);
    expect(products(await spendingReport(db as never, {}))).toBe(withExtra - 6_000_000);
    await deletePurchase(db, { purchaseId: japan.id, mode: "archivar" }, actor, T);
    expect(products(await spendingReport(db as never, {}))).toBe(withExtra - 6_000_000);
  });
});

describe("«Próximamente» de la tienda: solo lo que no es de nadie (corrección del 09/12/2026, ajustada el 11/12/2026)", () => {
  it("las unidades sin destino no se publican; el panel sigue viendo todo lo que viene y las compras eliminadas no cuentan", async () => {
    const free = async () => (await freeIncomingProducts(db as never)).get(CAJA)?.quantity ?? 0;
    const p = await purchase(rmb([{ productId: CAJA, quantity: 14, unitPriceOriginalMinor: 50_000 }]));
    expect(await free()).toBe(0); // sin destino: puede ser para mayoristas
    const a = await order("Pide diez (prueba)", [{ productId: CAJA, quantity: 10 }]);
    await order("Pide cinco (prueba)", [{ productId: CAJA, quantity: 5 }]);
    await assign(a, CAJA, p.item(), 3);
    expect(await free()).toBe(0);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(11); // el total que viene, para el panel, no cambia de criterio
    const extra = await purchase(rmb([{ productId: CAJA, quantity: 4, unitPriceOriginalMinor: 50_000 }]));
    expect(await free()).toBe(0);
    await deletePurchase(db, { purchaseId: extra.id, mode: "eliminar" }, actor, T);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(11);
  });
});


describe("Despacho por kilo y seguimiento externo", () => {
  it("guarda el flete de Miami una vez, sin guía ni impuestos y con salida independiente", async () => {
    const { shipments } = await import("@/db/schema");
    const { weightRates } = await import("@/features/importaciones/weight-rates");
    const o = await order("Envío por kilo", [{ productId: CAJA, quantity: 2 }], true);
    const p = await purchase(rmb([{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 50_000 }]));
    await assign(o, CAJA, p.item(), 2);
    const d = await dispatch("Bolso 14", [{ itemId: p.item(), quantity: 2, expectedPending: 2 }], "argentina");
    const input = { method: "miami_kg", kg: "2,500", price: "40", freightRateText: "1500" };
    await updateShipmentCosts(db, d.id, input, T);
    await updateShipmentCosts(db, d.id, input, T);
    expect((await weightRates(db, [d.id])).get(d.id)).toEqual({ grams: 2500, cents: 4000 });
    const [s] = await db.select().from(shipments).where(eq(shipments.id, d.id));
    expect(s).toMatchObject({ freightMinor: 15000000, freightUsdMinor: 10000, customsMinor: 0, trackingNumber: null });
    expect((await orderDispatchLinks(db, [o.id])).get(o.id)?.[0]).toMatchObject({ byWeight: true, origin: "Miami", transitAt: null });
    await expect(updateShipmentMetadata(db, d.id, { carrier: "UPS", trackingNumber: "123456" })).rejects.toThrow();
    await expect(updateShipmentCosts(db, d.id, { ...input, kg: "-1" })).rejects.toThrow();
    await status(d.id, "en_transito", T + DAY);
    expect((await orderDispatchLinks(db, [o.id])).get(o.id)?.[0].transitAt).toBe(T + DAY);
  });

  it("lee el estado y la fecha estimada sin modificar la recepción, y reutiliza la consulta", async () => {
    const { carrierStatus, parseCarrierStatus } = await import("@/features/importaciones/carrier-status");
    const { createShipment } = await import("@/features/pedidos/envios");
    const { vi } = await import("vitest");
    const d = await createShipment(db, { label: "FedEx prueba", carrier: "FedEx", trackingNumber: "12345678", idempotencyKey: key() }, actor);
    expect(parseCarrierStatus({ tracking_status: { status: "PRE_TRANSIT" } }).label).toBe("Preimposición");
    const remote = vi.fn(async () => Response.json({ tracking_status: { status: "TRANSIT" }, eta: "2026-12-19T00:00:00Z" }));
    try {
      vi.stubGlobal("fetch", remote);
      vi.stubEnv("SHIPPO_API_TOKEN", "test");
      vi.stubEnv("SHIPPO_TRACKING_ENABLED", "true");
      for (let i = 0; i < 2; i++) expect(await carrierStatus(db, d.id, actor.email)).toEqual({ label: "En tránsito", eta: "2026-12-19" });
      expect(remote).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });
});

it("el precio por kg no adelanta la salida del bolso de Miami", async () => {
  const { logisticsLabel } = await import("@/features/pedidos/estado-mayorista");
  const facts = { productPaid: true, freightLoaded: true, taxesPaid: false };
  const leg = { leg: "argentina", byWeight: true, status: "preparando", transitAt: null };
  expect(logisticsLabel(facts, [leg])).toBe("sin_despachar");
  expect(logisticsLabel(facts, [{ ...leg, status: "en_transito", transitAt: T }])).toBe("en_camino");
  expect(logisticsLabel(facts, [{ ...leg, status: "recibido_argentina" }])).toBe("proxima_entrega");
});
