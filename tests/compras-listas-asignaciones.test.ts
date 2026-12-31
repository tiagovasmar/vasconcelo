import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalog } from "@/content/catalog";
import { adminSettings, costPurchaseItems, importAllocations, importParcels, importPurchaseSuggestions, inquiryLines, orderTracks, saleLines } from "@/db/schema";
import { travelState } from "@/components/admin-order-assignments";
import { staleCostRows, unboughtOrders } from "@/features/admin/pendientes";
import { loadOverrides } from "@/features/catalog/overrides";
import { renamePurchase } from "@/features/importaciones/purchase-names";
import { applyLineCost, listPurchases, createPurchase, profitReport } from "@/features/costos/service";
import { assignOwnStock, stockAssignmentView, createDispatchFromLines, dispatchablePurchases, receiveDispatchLines } from "@/features/importaciones/dispatch-lines";
import { saveDispatchBasis, assignPurchaseUnits, orderLinkedCosts, shipmentSplits, summarizeSplit, unassignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { deletePurchase, purchaseDependencies } from "@/features/importaciones/purchase-delete";
import { groupShoppingList, shoppingListOrders } from "@/features/importaciones/shopping-list";
import { updateShipmentCosts, updateShipmentStatus } from "@/features/pedidos/envios";
import { recordWholesalePartialDelivery, setCustomerDelivery } from "@/features/pedidos/entrega-mayorista";
import { senaFor } from "@/features/pedidos/etapas";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment } from "@/features/pedidos/pagos";
import { lineProgress } from "@/features/pedidos/service";
import { saveWholesaleLineCheck, wholesaleLineOrderStatus } from "@/features/pedidos/wholesale-line-checks";
import { registerSale } from "@/features/sales/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Tanda del 06/12/2026: lista de compra, asignación de compras a pedidos, reparto del despacho, eliminar compra y aviso de costo pendiente. Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
const T = Date.now();
const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
let db: TestDb;
let n = 0;
const key = () => `compras-lista-${String(++n).padStart(8, "0")}`;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function code(p: Promise<unknown>) {
  try { await p; return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); }
}
async function message(p: Promise<unknown>) {
  try { await p; return ""; } catch (e) { return (e as Error).message; }
}

/** Pedido mayorista manual (USD 200 a $1.500) con la seña confirmada, para que sus líneas puedan viajar. */
async function order(name: string, lines: Array<{ productId: string; quantity: number }>, deposit = true) {
  const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines, idempotencyKey: key() }, actor, T);
  if (deposit) {
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, reference));
    const sena = senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor)!;
    await confirmPayment(db, reference, { kind: "sena", method: "transferencia", amountMinor: sena, paidAt: T, idempotencyKey: key() }, actor, T);
  }
  const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  return { id: reference, line: (productId: string) => ls.find((l) => l.productId === productId)!.id };
}

const body = (items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor?: number }>, extra: Record<string, unknown> = {}) => ({
  supplier: "Proveedor ficticio", reference: `REF-${n}`, purchasedAt: T, currency: "ARS", idempotencyKey: key(),
  items: items.map((i) => ({ unitPriceOriginalMinor: 1_000_000, ...i })), expenses: [], ...extra,
});
async function purchase(items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor?: number }>, extra: Record<string, unknown> = {}) {
  const b = body(items, extra);
  const { id } = await createPurchase(db, b, actor, T, { managedImport: true });
  const rows = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
  return { id, body: b, item: (i = 0) => rows[i].id };
}
it("el nombre de compra se refleja en los despachos y puede quitarse sin cambiar la referencia", async () => {
  const { id } = await purchase([{ productId: CAJA, quantity: 2 }], { purchaseName: "  Enero  ", reference: "REF1" });
  const [initial] = await listPurchases(db, id);
  expect(initial.purchaseName).toBe("Enero");
  await renamePurchase(db, { purchaseId: id, purchaseName: "Reposición" }, actor.email);
  for (const leg of ["argentina", "miami"] as const) {
    expect((await dispatchablePurchases(db, leg)).find((p) => p.id === id)).toMatchObject({ purchaseName: "Reposición", reference: "REF1" });
  }
  await renamePurchase(db, { purchaseId: id, purchaseName: null }, actor.email);
  expect((await listPurchases(db, id))[0]).toEqual({ ...initial, purchaseName: undefined });
});

const assign = (inquiryId: string, orderLineId: number, itemId: number, quantity: number, idempotencyKey = key()) =>
  assignPurchaseUnits(db, { inquiryId, orderLineId, itemId, quantity, idempotencyKey }, actor, T);
const allocationsOf = async (itemId: number) => db.select().from(importAllocations).where(eq(importAllocations.itemId, itemId)).orderBy(importAllocations.id);
it("stock propio completo, reparto parcial y tope de unidades en despacho", async () => {
  const before = await stock(CAJA);
  const p = await purchase([{ productId: CAJA, quantity: 6 }], { ownStock: true });
  const view = async () => (await stockAssignmentView(db, p.id))[0];
  expect(await view()).toMatchObject({ stock: 6, max: 6, min: 0 });
  expect(await stock(CAJA)).toBe(before);
  const save = (qty: number, expected: number) => assignOwnStock(db, { purchaseId: p.id, lines: [
    { itemId: p.item(), productId: CAJA, stock: qty, expected, expectedMax: 6 },
  ] });
  await save(3, 6);
  await save(3, 6);
  expect(await view()).toMatchObject({ stock: 3, max: 6 });
  await createDispatchFromLines(db, { label: "Stock tienda", idempotencyKey: key(), lines: [
    { itemId: p.item(), quantity: 2, expectedPending: 6 },
  ] }, actor, T);
  await expect(save(1, 3)).rejects.toMatchObject({ status: 409 });
  await save(5, 3);
  expect(await view()).toMatchObject({ stock: 5, min: 2 });
  expect(await stock(CAJA)).toBe(before);
});

it("una compra mixta conserva las cajas previstas y asignadas al mayorista", async () => {
  const o = await order("Pedido mixto", [{ productId: CAJA, quantity: 2 }]);
  const p = await purchase([{ productId: CAJA, quantity: 5 }], { suggestions: [{ productId: CAJA, orderLineId: o.line(CAJA), quantity: 2 }] });
  expect((await stockAssignmentView(db, p.id))[0]).toMatchObject({ suggested: 2, max: 3 });
  const save = (qty: number) => assignOwnStock(db, { purchaseId: p.id, lines: [
    { itemId: p.item(), productId: CAJA, stock: qty, expected: 0, expectedMax: 3 },
  ] });
  await expect(save(4)).rejects.toMatchObject({ status: 409 });
  await save(3);
  await assign(o.id, o.line(CAJA), p.item(), 2);
  expect((await stockAssignmentView(db, p.id))[0]).toMatchObject({ stock: 3, other: 2, max: 3 });
});

const stock = async (productId: string) => (await loadOverrides(db)).get(productId)?.stockQuantity ?? catalog.products.find((p) => p.id === productId)!.stockQuantity ?? 0;

it("muestra los pedidos por compra, suma asignaciones repetidas y excluye unidades libres", async () => {
  const a = await order("Ana Pérez", [{ productId: CAJA, quantity: 4 }]);
  const b = await order("Juan López", [{ productId: CAJA, quantity: 1 }]);
  const p = await purchase([{ productId: CAJA, quantity: 5 }]);
  const other = await purchase([{ productId: CAJA, quantity: 1 }]);
  await assign(a.id, a.line(CAJA), p.item(), 2);
  await assign(a.id, a.line(CAJA), p.item(), 1);
  await assign(b.id, b.line(CAJA), p.item(), 1);
  for (const leg of ["argentina", "miami"] as const) {
    const list = await dispatchablePurchases(db, leg);
    const orders = list.find((x) => x.id === p.id)!.wholesaleOrders;
    expect(orders).toHaveLength(2);
    expect(orders.find((o) => o.id === a.id)).toMatchObject({ name: "Ana Pérez", date: T, items: [{ productId: CAJA, quantity: 3 }] });
    expect(orders.find((o) => o.id === b.id)?.items).toMatchObject([{ quantity: 1 }]);
    expect(list.find((x) => x.id === other.id)?.wholesaleOrders).toEqual([]);
  }
});

describe("Bug A: cambiar la cantidad de una compra abierta con unidades asignadas", () => {
  it("6 cajas asignadas: sube a 7 conservando las 6 y deja 1 libre; bajar por debajo de lo comprometido explica qué está vinculado", async () => {
    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 6 }]);
    const p = await purchase([{ productId: CAJA, quantity: 6 }]);
    await assign(a.id, a.line(CAJA), p.item(), 6);

    await createPurchase(db, { ...p.body, idempotencyKey: key(), items: [{ productId: CAJA, quantity: 7, unitPriceOriginalMinor: 1_000_000 }] }, actor, T, { managedImport: true, editId: p.id });
    const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, p.id));
    expect(item.id).toBe(p.item()); // el renglón se actualiza en su lugar: las asignaciones siguen apuntando a él
    expect(item.quantity).toBe(7);
    expect((await allocationsOf(item.id)).map((x) => [x.destination, x.orderLineId, x.quantity])).toEqual([["encargo", a.line(CAJA), 6]]);
    const free = (await dispatchablePurchases(db)).find((x) => x.id === p.id)!;
    expect(free.pending).toBe(7); // 6 del pedido + 1 libre, todas sin despacho

    // Guardar dos veces lo mismo no duplica nada.
    await createPurchase(db, { ...p.body, idempotencyKey: key(), items: [{ productId: CAJA, quantity: 7, unitPriceOriginalMinor: 1_000_000 }] }, actor, T, { managedImport: true, editId: p.id });
    expect(await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, p.id))).toHaveLength(1);
    expect((await allocationsOf(item.id)).reduce((s, x) => s + x.quantity, 0)).toBe(6);

    // Bajar a 6 sigue cubriendo lo comprometido; a 5, no: dice cuántas y a qué pedido están vinculadas.
    await createPurchase(db, { ...p.body, idempotencyKey: key(), items: [{ productId: CAJA, quantity: 6, unitPriceOriginalMinor: 1_000_000 }] }, actor, T, { managedImport: true, editId: p.id });
    const err = await message(createPurchase(db, { ...p.body, idempotencyKey: key(), items: [{ productId: CAJA, quantity: 5, unitPriceOriginalMinor: 1_000_000 }] }, actor, T, { managedImport: true, editId: p.id }));
    expect(err).toContain("6");
    expect(err).toContain(a.id);
    expect((await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, p.id)))[0].quantity).toBe(6);
  });
});

describe("Armar lista de compra", () => {
  it("asignar unidades desde una compra marca el producto como pedido (2/3 parcial, 3/3 pedido) y no se puede marcar a mano", async () => {
    const a = await order("Mayorista asignado", [{ productId: CAJA, quantity: 3 }, { productId: SOBRE, quantity: 3 }]);
    const p = await purchase([{ productId: CAJA, quantity: 3 }]);
    const status = async () => wholesaleLineOrderStatus(db, [{ id: a.line(CAJA), quantity: 3 }, { id: a.line(SOBRE), quantity: 3 }]);
    expect((await status()).get(a.line(CAJA))).toMatchObject({ assigned: 0, ordered: false });
    await assign(a.id, a.line(CAJA), p.item(), 2);
    expect((await status()).get(a.line(CAJA))).toMatchObject({ assigned: 2, quantity: 3, ordered: false, legacy: false });
    await assign(a.id, a.line(CAJA), p.item(), 1);
    expect((await status()).get(a.line(CAJA))).toMatchObject({ assigned: 3, ordered: true, legacy: false });
    expect((await status()).get(a.line(SOBRE))).toMatchObject({ assigned: 0, ordered: false });
    // Armar lista: la caja asignada ya no falta; el sobre sí.
    const oa = (await shoppingListOrders(db)).find((o) => o.inquiryId === a.id)!;
    expect(oa.lines.map((l) => [l.productId, l.missing])).toEqual([[CAJA, 0], [SOBRE, 3]]);
    // La casilla manual ya no existe: el servidor rechaza marcar a mano.
    expect(await code(saveWholesaleLineCheck(db, a.id, { lineId: a.line(SOBRE), version: 0, ordered: true }, actor.email))).toBe("order_rule");
  });

  it("respeta las marcas manuales anteriores y permite quitarlas", async () => {
    const a = await order("Mayorista marcado antes", [{ productId: CAJA, quantity: 4 }, { productId: SOBRE, quantity: 3 }]);
    await db.insert(adminSettings).values({ key: `wholesale_line_check:${a.line(CAJA)}`, value: JSON.stringify({ ordered: true, note: "" }), updatedAt: T, updatedByEmail: actor.email });
    const [st] = (await wholesaleLineOrderStatus(db, [{ id: a.line(CAJA), quantity: 4 }])).values();
    expect(st).toMatchObject({ assigned: 0, ordered: true, legacy: true });
    const orders = await shoppingListOrders(db);
    expect(orders.find((o) => o.inquiryId === a.id)!.lines.map((l) => [l.productId, l.missing])).toEqual([[CAJA, 0], [SOBRE, 3]]);
    await saveWholesaleLineCheck(db, a.id, { lineId: a.line(CAJA), version: T, ordered: false }, actor.email);
    expect([...(await wholesaleLineOrderStatus(db, [{ id: a.line(CAJA), quantity: 4 }])).values()][0]).toMatchObject({ ordered: false, legacy: false });
    const list = groupShoppingList(await shoppingListOrders(db));
    expect(list.find((x) => x.productId === CAJA)).toMatchObject({ total: 4 });
  });

  it("no figura un pedido marcado como entregado, y lo entregado en partes no se vuelve a comprar", async () => {
    const a = await order("Mayorista entregado", [{ productId: CAJA, quantity: 6 }]);
    const b = await order("Mayorista parcial", [{ productId: CAJA, quantity: 5 }]);
    const version = async (id: string) => (await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id)))[0].updatedAt;
    await setCustomerDelivery(db, a.id, { delivered: true, version: await version(a.id) }, actor);
    await recordWholesalePartialDelivery(db, b.id, { lines: [{ lineId: b.line(CAJA), quantity: 2 }], deliveredAt: Date.now(), idempotencyKey: "entrega-parcial-lista-01" }, actor);
    expect((await shoppingListOrders(db)).map((o) => [o.inquiryId, o.missing])).toEqual([[b.id, 3]]);
    // Asignar esas mismas unidades desde una compra no las descuenta dos veces.
    const p = await purchase([{ productId: CAJA, quantity: 2 }]);
    await assign(b.id, b.line(CAJA), p.item(), 2);
    expect((await shoppingListOrders(db))[0].missing).toBe(3);
    // Si se desmarca la entrega, vuelve a la lista.
    await setCustomerDelivery(db, a.id, { delivered: false, version: await version(a.id) }, actor);
    expect((await shoppingListOrders(db)).some((o) => o.inquiryId === a.id)).toBe(true);
  });

  it("agrupa el faltante por producto con desglose por pedido, sin cancelados; crear la compra desde la lista no asigna ni marca nada", async () => {
    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 6 }]);
    const b = await order("Mayorista B", [{ productId: CAJA, quantity: 5 }, { productId: SOBRE, quantity: 2 }]);
    const d = await order("Mayorista cancelado", [{ productId: CAJA, quantity: 3 }]);
    await db.update(orderTracks).set({ cancelledAt: T }).where(eq(orderTracks.inquiryId, d.id));

    const orders = await shoppingListOrders(db);
    expect(orders.map((o) => o.inquiryId).sort()).toEqual([a.id, b.id].sort());
    const list = groupShoppingList(orders);
    expect(list.find((x) => x.productId === CAJA)).toMatchObject({ total: 11 });
    expect(list.find((x) => x.productId === CAJA)!.orders.map((o) => [o.inquiryId, o.missing]).sort()).toEqual([[a.id, 6], [b.id, 5]].sort());
    expect(list.find((x) => x.productId === SOBRE)).toMatchObject({ total: 2 });

    // Ya asignadas descuentan: solo el faltante.
    const stockPurchase = await purchase([{ productId: CAJA, quantity: 2 }]);
    await assign(b.id, b.line(CAJA), stockPurchase.item(), 2);
    expect(groupShoppingList(await shoppingListOrders(db)).find((x) => x.productId === CAJA)!.total).toBe(9);

    // Borrador desde la lista (con 1 caja extra para stock propio): queda como sugerencia, no como asignación.
    const p = await purchase([{ productId: CAJA, quantity: 10 }, { productId: SOBRE, quantity: 2 }], {
      suggestions: [{ productId: CAJA, orderLineId: a.line(CAJA), quantity: 6 }, { productId: CAJA, orderLineId: b.line(CAJA), quantity: 3 }, { productId: SOBRE, orderLineId: b.line(SOBRE), quantity: 2 }],
    });
    expect(await allocationsOf(p.item(0))).toHaveLength(0);
    expect(await allocationsOf(p.item(1))).toHaveLength(0);
    const suggestions = await db.select().from(importPurchaseSuggestions).where(eq(importPurchaseSuggestions.purchaseId, p.id));
    expect(suggestions.map((s) => [s.orderLineId, s.quantity, s.status]).sort()).toEqual([[a.line(CAJA), 6, "pendiente"], [b.line(CAJA), 3, "pendiente"], [b.line(SOBRE), 2, "pendiente"]].sort());
    const after = await shoppingListOrders(db);
    expect(after.reduce((s, o) => s + o.missing, 0)).toBe(0); // ya está en una compra…
    expect(after.find((o) => o.inquiryId === a.id)!.lines[0]).toMatchObject({ covered: 0, inPurchase: 6 }); // …pero no asignado

    // Confirmar la sugerencia la aplica; confirmarla dos veces con la misma clave no duplica.
    const k = key();
    await assign(a.id, a.line(CAJA), p.item(0), 6, k);
    expect((await assign(a.id, a.line(CAJA), p.item(0), 6, k)).replayed).toBe(true);
    expect((await allocationsOf(p.item(0))).filter((x) => x.orderLineId === a.line(CAJA)).reduce((s, x) => s + x.quantity, 0)).toBe(6);
    const [applied] = await db.select().from(importPurchaseSuggestions).where(eq(importPurchaseSuggestions.orderLineId, a.line(CAJA)));
    expect(applied.status).toBe("aplicada");
  });
});

describe("Asignar unidades de compras al pedido", () => {
  it("valida el producto, no asigna una unidad dos veces, admite parciales de varias compras y devuelve unidades", async () => {
    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 6 }, { productId: SOBRE, quantity: 1 }]);
    const c = await order("Mayorista C", [{ productId: CAJA, quantity: 4 }]);
    const p1 = await purchase([{ productId: CAJA, quantity: 4 }, { productId: SOBRE, quantity: 1 }]);
    const p2 = await purchase([{ productId: CAJA, quantity: 3 }]);

    expect(await message(assign(a.id, a.line(SOBRE), p1.item(0), 1))).toContain("Elegí el mismo producto");
    await assign(a.id, a.line(CAJA), p1.item(0), 4);
    expect(await message(assign(c.id, c.line(CAJA), p1.item(0), 1))).toContain("0 unidades libres"); // no se asigna dos veces
    expect(await message(assign(a.id, a.line(CAJA), p2.item(), 3))).toContain("le faltan 2"); // no supera lo pedido
    await assign(a.id, a.line(CAJA), p2.item(), 2);
    await assign(c.id, c.line(CAJA), p2.item(), 1);
    expect(await code(assign(c.id, c.line(CAJA), p2.item(), 1))).toBe("order_rule");

    const costs = (await orderLinkedCosts(db, [a.id])).get(a.id)!;
    expect(costs.rows.map((r) => [r.purchaseId, r.quantity]).sort()).toEqual([[p1.id, 4], [p2.id, 2]].sort());
    expect(costs).toMatchObject({ merchMinor: 6 * 1_000_000, complete: { merch: false } }); // falta asignar el sobre: no entra al margen a medias
    await assign(a.id, a.line(SOBRE), p1.item(1), 1);
    const full = (await orderLinkedCosts(db, [a.id])).get(a.id)!;
    expect(full).toMatchObject({ merchMinor: 7 * 1_000_000, complete: { merch: true } });

    // Quitar devuelve las unidades a la compra; guardar dos veces no devuelve dos veces.
    const [alloc] = (await allocationsOf(p2.item())).filter((x) => x.orderLineId === a.line(CAJA));
    const k = key();
    await unassignPurchaseUnits(db, { allocationId: alloc.id, quantity: 2, idempotencyKey: k }, actor, T);
    expect((await unassignPurchaseUnits(db, { allocationId: alloc.id, quantity: 2, idempotencyKey: k }, actor, T)).replayed).toBe(true);
    expect((await allocationsOf(p2.item())).map((x) => [x.orderLineId, x.quantity])).toEqual([[c.line(CAJA), 1]]);
  });
});

describe("Despacho de 14 unidades con reparto de envío e impuestos", () => {
  it("reparte exacto por unidad (6/14 al pedido A), muestra «En camino parcial» y en la recepción solo el stock libre entra a la venta", async () => {
    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 6 }]);
    const b = await order("Mayorista B", [{ productId: CAJA, quantity: 5 }]);
    const p1 = await purchase([{ productId: CAJA, quantity: 6 }]);
    await assign(a.id, a.line(CAJA), p1.item(), 6);
    await createPurchase(db, { ...p1.body, idempotencyKey: key(), items: [{ productId: CAJA, quantity: 7, unitPriceOriginalMinor: 1_000_000 }] }, actor, T, { managedImport: true, editId: p1.id });
    const p2 = await purchase([{ productId: CAJA, quantity: 10 }]);
    await assign(b.id, b.line(CAJA), p2.item(), 3);

    const dispatchKey = key();
    const lines = [{ itemId: p1.item(), quantity: 7, expectedPending: 7 }, { itemId: p2.item(), quantity: 7, expectedPending: 10 }];
    const sh = await createDispatchFromLines(db, { label: "Despacho ficticio 14", idempotencyKey: dispatchKey, lines }, actor, T);
    expect(sh.quantity).toBe(14);
    expect((await createDispatchFromLines(db, { label: "Despacho ficticio 14", idempotencyKey: dispatchKey, lines }, actor, T)).replayed).toBe(true);
    expect((await db.select().from(importParcels).where(eq(importParcels.shipmentId, sh.id))).reduce((s, x) => s + x.quantity, 0)).toBe(14);

    // B pidió 5 y viajan 3: se le asignan 2 más de la compra que todavía no salieron.
    await assign(b.id, b.line(CAJA), p2.item(), 2);

    // Sin importes: figuran pendientes.
    let split = (await shipmentSplits(db, [sh.id])).get(sh.id)!;
    expect(split.units).toBe(14);
    expect(split.freightCheck).toBeNull();
    expect((await orderLinkedCosts(db, [a.id])).get(a.id)!.freightMinor).toBeNull();

    // Envío $140.000 (ARS) e impuestos $70.001: se reparten entre las 14 unidades, incluido el stock propio. Guardar dos veces da lo mismo.
    await updateShipmentCosts(db, sh.id, { freightMinor: 14_000_000, customsMinor: 7_000_100 }, T);
    await updateShipmentCosts(db, sh.id, { freightMinor: 14_000_000, customsMinor: 7_000_100 }, T);
    split = (await shipmentSplits(db, [sh.id])).get(sh.id)!;
    expect(split.freightCheck).toBe(14_000_000);
    expect(split.customsCheck).toBe(7_000_100);
    const summary = summarizeSplit(split);
    const owner = (label: string) => summary.byOwner.find((o) => o.label === label)!;
    expect(owner(`Pedido ${a.id}`)).toMatchObject({ units: 6, freight: 6_000_000 }); // 6/14
    expect(owner(`Pedido ${b.id}`)).toMatchObject({ units: 3, freight: 3_000_000 });
    expect(owner("Stock propio")).toMatchObject({ units: 5, freight: 5_000_000 });
    expect(summary.byOwner.reduce((s, o) => s + (o.customs ?? 0), 0)).toBe(7_000_100);
    expect((await orderLinkedCosts(db, [a.id])).get(a.id)).toMatchObject({ freightMinor: 6_000_000, merchMinor: 6 * 1_000_000 });

    // Despachado y en camino con fecha real: A viaja completo, B en parte.
    await updateShipmentStatus(db, sh.id, { status: "enviado_proveedor", occurredAt: T, idempotencyKey: key() }, actor, T);
    await updateShipmentStatus(db, sh.id, { status: "en_transito", occurredAt: T + 1000, idempotencyKey: key() }, actor, T + 1000);
    expect(travelState(await lineProgress(db, a.id))).toMatchObject({ label: "En camino", traveling: 6 });
    expect(travelState(await lineProgress(db, b.id))).toMatchObject({ label: "En camino parcial", traveling: 3, notShipped: 2 });

    // Recepción completa: solo las 5 libres entran al stock disponible; las 9 de pedidos quedan apartadas. Repetir no suma de nuevo.
    const before = await stock(CAJA);
    const parcels = await db.select().from(importParcels).where(eq(importParcels.shipmentId, sh.id));
    const receive = { shipmentId: sh.id, operationKey: key(), occurredAt: T + 2000, lines: parcels.map((x) => ({ parcelId: x.id, expectedRevision: x.revision, good: x.quantity, damaged: 0, missing: 0 })) };
    await receiveDispatchLines(db, receive, actor, T + 2000);
    expect(await stock(CAJA)).toBe(before + 5);
    expect((await receiveDispatchLines(db, receive, actor, T + 2000)).replayed).toBe(true);
    expect(await stock(CAJA)).toBe(before + 5);
  });
});

describe("Eliminar compra", () => {
  it("sin movimientos va a Eliminadas; con asignaciones muestra las dependencias y solo se archiva conservándolas", async () => {
    const empty = await purchase([{ productId: CAJA, quantity: 1 }]);
    expect(await deletePurchase(db, { purchaseId: empty.id, mode: "eliminar" }, actor)).toMatchObject({ changed: true, mode: "eliminada" });
    expect((await deletePurchase(db, { purchaseId: empty.id, mode: "eliminar" }, actor)).changed).toBe(false);

    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 2 }]);
    const p = await purchase([{ productId: CAJA, quantity: 2 }]);
    await assign(a.id, a.line(CAJA), p.item(), 2);
    const deps = (await purchaseDependencies(db, [p.id])).get(p.id)!;
    expect(deps.map((d) => d.kind)).toContain("pedido");
    expect(await message(deletePurchase(db, { purchaseId: p.id, mode: "eliminar" }, actor))).toContain(a.id);
    expect(await deletePurchase(db, { purchaseId: p.id, mode: "archivar" }, actor)).toMatchObject({ mode: "archivada" });
    expect((await allocationsOf(p.item())).reduce((s, x) => s + x.quantity, 0)).toBe(2); // las asignaciones siguen
    expect((await dispatchablePurchases(db)).some((x) => x.id === p.id)).toBe(false);
  });
});

describe("Aviso de costo pendiente", () => {
  it("una venta de hace 12 días no avisa; la de 13 sí, abre la lista filtrada y desaparece al completar el costo", async () => {
    const soldOn = (days: number) => arDay.format(T - days * DAY);
    for (const days of [12, 13]) {
      await registerSale(db, { items: [{ productId: "ejemplo-sobre", quantity: 1, unitPriceMinor: 400_000 }], paymentMethod: "efectivo", soldOn: soldOn(days), idempotencyKey: key() }, actor);
    }
    const rows = (await profitReport(db, {})).rows;
    expect(rows.filter((r) => r.costPending)).toHaveLength(2);
    expect(staleCostRows(rows, T).map((r) => r.day)).toEqual([soldOn(13)]);

    const old = rows.find((r) => r.day === soldOn(13))!;
    const [line] = await db.select().from(saleLines).where(eq(saleLines.saleId, old.ref));
    await applyLineCost(db, { refKind: "sale_line", refId: line.id, unitCostMinor: 150_000 }, actor, T);
    expect(staleCostRows((await profitReport(db, {})).rows, T)).toEqual([]);
  });
});

it("sin dimensiones, envío por tamaño e impuestos por valor, con el mismo reparto al cerrar y promediar", async ({onTestFinished}) => {
  const {boxes}=await import("@/features/costos/box-library");
  const saved=boxes[SOBRE];
  delete boxes[SOBRE];
  onTestFinished(()=>{boxes[SOBRE]=saved;});
  const p=await purchase([{productId:CAJA,quantity:1,unitPriceOriginalMinor:80000},{productId:SOBRE,quantity:2,unitPriceOriginalMinor:10000}]);
  const sh=await createDispatchFromLines(db,{label:"Reparto por valor",idempotencyKey:key(),lines:[{itemId:p.item(0),quantity:1,expectedPending:1},{itemId:p.item(1),quantity:2,expectedPending:2}]},actor,T);
  await updateShipmentCosts(db,sh.id,{freightMinor:3200,customsMinor:5000},T);
  const split=(await shipmentSplits(db,[sh.id])).get(sh.id)!;
  expect(split.rows.find(r=>r.productId===CAJA)).toMatchObject({freightMinor:3000,customsMinor:4000});
  expect(split.rows.find(r=>r.productId===SOBRE)).toMatchObject({freightMinor:200,customsMinor:1000});
  await updateShipmentStatus(db,sh.id,{status:"enviado_proveedor",occurredAt:T,idempotencyKey:key()},actor,T);
  const {confirmPurchase,averageCosts}=await import("@/features/costos/service");
  await confirmPurchase(db,p.id,actor,T);
  const averages=await averageCosts(db,[CAJA,SOBRE]);
  expect(averages.get(CAJA)).toBe(87000);
  expect(averages.get(SOBRE)).toBe(10600);
});

it("inicio: avisa lo señado que no se compró a los 2 días y deja de avisar al asignar la compra", async () => {
  const o = await order("Ana Señada", [{ productId: CAJA, quantity: 3 }, { productId: SOBRE, quantity: 1 }]);
  const unpaid = await order("Beto Sin Seña", [{ productId: CAJA, quantity: 1 }], false);
  expect(await unboughtOrders(db, T + DAY)).toEqual([]);
  const due = await unboughtOrders(db, T + 2 * DAY);
  expect(due.map((x) => [x.inquiryId, x.days, x.deposit, x.units])).toEqual([[o.id, 2, true, 4], [unpaid.id, 2, false, 1]]);
  expect(due[0]).toMatchObject({ name: "Ana Señada", kind: "mayorista" });
  const p = await purchase([{ productId: CAJA, quantity: 3 }, { productId: SOBRE, quantity: 1 }]);
  await assign(o.id, o.line(CAJA), p.item(0), 2);
  expect((await unboughtOrders(db, T + 5 * DAY)).find((x) => x.inquiryId === o.id)).toMatchObject({ units: 2, days: 5 });
  await assign(o.id, o.line(CAJA), p.item(0), 1);
  await assign(o.id, o.line(SOBRE), p.item(1), 1);
  expect((await unboughtOrders(db, T + 5 * DAY)).map((x) => x.inquiryId)).toEqual([unpaid.id]);
});

it("inicio: los días se cuentan desde que se completó la seña, no desde que se cargó el pedido", async () => {
  const o = await order("Carla Señó Después", [{ productId: CAJA, quantity: 1 }], false);
  await confirmPayment(db, o.id, { kind: "sena", method: "transferencia", amountMinor: 3_000_000, paidAt: T + 4 * DAY, idempotencyKey: key() }, actor, T + 4 * DAY);
  expect(await unboughtOrders(db, T + 5 * DAY)).toEqual([]);
  expect(await unboughtOrders(db, T + 6 * DAY)).toMatchObject([{ inquiryId: o.id, days: 2, deposit: true }]);
});

it("reparte por volumen y declaración y respeta el cierre", async()=>{
  const p=await purchase([{productId:CAJA,quantity:1,unitPriceOriginalMinor:80000},{productId:SOBRE,quantity:2,unitPriceOriginalMinor:10000}]);
  const sh=await createDispatchFromLines(db,{label:"Reparto por valor",idempotencyKey:key(),lines:[{itemId:p.item(0),quantity:1,expectedPending:1},{itemId:p.item(1),quantity:2,expectedPending:2}]},actor,T);
  await updateShipmentCosts(db,sh.id,{freightMinor:3200,customsMinor:5000},T);

  const basis={total:4800,items:[
    {productId:CAJA,units:1,dims:[200,100,100],declared:2400},
    {productId:SOBRE,units:2,dims:[100,100,100],declared:1200}
  ]};
  const save=(version:number,total=4800)=>saveDispatchBasis(db,{shipmentId:sh.id,version,basis:{...basis,total}},actor.email);
  const initial=(await shipmentSplits(db,[sh.id])).get(sh.id)!;
  expect(initial.automatic).toBe(true);
  expect(initial.rows.find(r=>r.productId===CAJA)?.freightMinor).toBe(2829);
  await expect(save(initial.basisVersion!,46500)).rejects.toThrow();
  const {version}=await save(initial.basisVersion!);
  await expect(save(initial.basisVersion!)).rejects.toThrow();
  const split=(await shipmentSplits(db,[sh.id])).get(sh.id)!;
  expect(split.rows.find(r=>r.productId===CAJA)).toMatchObject({freightMinor:1600,customsMinor:2500});
  expect(split.rows.find(r=>r.productId===SOBRE)).toMatchObject({freightMinor:1600,customsMinor:2500});
  await updateShipmentStatus(db,sh.id,{status:"enviado_proveedor",occurredAt:T,idempotencyKey:key()},actor,T);
  const {confirmPurchase,averageCosts}=await import("@/features/costos/service");
  await confirmPurchase(db,p.id,actor,T);
  await expect(save(version)).rejects.toThrow();
  expect((await averageCosts(db,[CAJA])).get(CAJA)).toBe(84100);
});

it("aplica la biblioteca, conserva el despacho y reutiliza la medida corregida",async({onTestFinished})=>{
 const productId=CAJA;
 const {boxes}=await import("@/features/costos/box-library");
 const previous=boxes[CAJA];
 boxes[CAJA]=boxes["mega-dream-ex-caja"];
 onTestFinished(()=>{if(previous) boxes[CAJA]=previous; else delete boxes[CAJA];});
 async function make(){
  const p=await purchase([{productId,quantity:2}]);
  const sh=await createDispatchFromLines(db,{label:"Biblioteca",idempotencyKey:key(),lines:[{itemId:p.item(0),quantity:2,expectedPending:2}]},actor,T);
  return (await shipmentSplits(db,[sh.id])).get(sh.id)!;
 }
 const one=await make(),two=await make();
 expect(one.basis).toMatchObject({total:2400,items:[{dims:[139,74,43]}]});
 const basis={...one.basis,items:[{productId,units:2,dims:[140,75,44],declared:1200}]};
 await saveDispatchBasis(db,{shipmentId:one.shipmentId,version:one.basisVersion,basis,remember:true},actor.email);
 expect((await make()).basis).toEqual(basis);
 expect((await shipmentSplits(db,[two.shipmentId])).get(two.shipmentId)?.basis).toEqual(two.basis);
});
