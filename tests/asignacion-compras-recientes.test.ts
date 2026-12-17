import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, importAllocations, inquiryLines } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import {
  ageInArDays, ageLabel, isRecentPurchase, searchCandidates, singleProposal, splitByRecency, type AssignCandidate,
} from "@/features/importaciones/assignment-candidates";
import { assignPurchaseUnits, orderAssignmentView } from "@/features/importaciones/order-assignments";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Simplificación de la asignación de compras a pedidos mayoristas (16/12/2026): recientes, anteriores, búsqueda, propuesta y tope en el servidor. Datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const SOBRE = "storm-sobre";
const DAY = 86_400_000;
/** «Ahora» fijo: 17/12/2026 00:30 de Argentina (= 03:30 UTC). */
const NOW = Date.parse("2026-12-17T00:30:00-03:00");
const ar = (iso: string) => Date.parse(`${iso}-03:00`);

describe("ventana de 10 días en días calendario de Argentina", () => {
  it("cuenta días argentinos, no ventanas UTC", () => {
    expect(ageInArDays(ar("2026-12-16T23:59:00"), NOW)).toBe(1);
    expect(ageLabel(ar("2026-12-17T00:01:00"), NOW)).toBe("Hoy");
    expect(ageLabel(ar("2026-12-16T12:00:00"), NOW)).toBe("Ayer");
    // Borde de medianoche: el 07/12 00:01 tiene 10 días (entra); el 06/12 23:59 tiene 11 (queda en anteriores).
    expect(isRecentPurchase(ar("2026-12-07T00:01:00"), NOW)).toBe(true);
    expect(isRecentPurchase(ar("2026-12-06T23:59:00"), NOW)).toBe(false);
    // 07/12 02:00 UTC es todavía el 06/12 en Argentina: no es reciente aunque la fecha UTC sea 07/12.
    expect(isRecentPurchase(Date.parse("2026-12-07T02:00:00Z"), NOW)).toBe(false);
    expect(ageLabel(ar("2026-12-07T00:01:00"), NOW)).toBe("Hace 10 días");
  });

  const c = (itemId: number, number: number, effectiveAt: number, extra: Partial<AssignCandidate> = {}): AssignCandidate => ({
    itemId, productId: CAJA, purchaseId: `CO-${String(number).padStart(10, "0")}`, number, supplier: "Proveedor", reference: null, name: null, effectiveAt, quantity: 5, free: 2, ...extra,
  });
  it("ordena de la más reciente a la más antigua, cuenta las anteriores y usa la más reciente si no hay recientes", () => {
    const list = [c(1, 1, NOW - 30 * DAY), c(2, 2, NOW - 2 * DAY), c(3, 3, NOW - 5 * DAY), c(4, 4, NOW - 20 * DAY), c(5, 5, NOW - DAY, { free: 0 })];
    const view = splitByRecency(list, NOW);
    expect(view.recent.map((x) => x.number)).toEqual([2, 3]);
    expect(view.older.map((x) => x.number)).toEqual([4, 1]);
    expect(view).toMatchObject({ olderCount: 2, fallback: false });
    const old = splitByRecency([c(1, 1, NOW - 30 * DAY), c(4, 4, NOW - 20 * DAY), c(6, 6, NOW - 15 * DAY, { free: 0 })], NOW);
    expect(old.recent.map((x) => x.number)).toEqual([4]);
    expect(old).toMatchObject({ olderCount: 1, fallback: true });
  });
  it("busca por número, nombre, proveedor o referencia entre todas", () => {
    const list = [c(1, 24, NOW - 40 * DAY, { supplier: "Taobao", name: "Reposición diciembre" }), c(2, 7, NOW - DAY, { supplier: "Samurai", reference: "Pedido 131149" }), c(3, 124, NOW, { supplier: "Otro" })];
    expect(searchCandidates(list, "#24").map((x) => x.number)).toEqual([24]);
    expect(searchCandidates(list, "24").map((x) => x.number)).toEqual([24]);
    expect(searchCandidates(list, "reposicion").map((x) => x.number)).toEqual([24]);
    expect(searchCandidates(list, "SAMURAI").map((x) => x.number)).toEqual([7]);
    expect(searchCandidates(list, "131149").map((x) => x.number)).toEqual([7]);
    expect(searchCandidates(list, "nada")).toEqual([]);
  });
  it("propone la única compra compatible con lo que falta, sin superar lo disponible", () => {
    expect(singleProposal([c(1, 1, NOW, { free: 3 })], 5)).toEqual({ itemId: 1, quantity: 3 });
    expect(singleProposal([c(1, 1, NOW, { free: 9 })], 2)).toEqual({ itemId: 1, quantity: 2 });
    expect(singleProposal([c(1, 1, NOW), c(2, 2, NOW)], 2)).toBeNull();
    expect(singleProposal([c(1, 1, NOW)], 0)).toBeNull();
  });
});

describe("vista y asignación en el servidor", () => {
  let db: TestDb;
  let n = 0;
  const key = () => `asig-recientes-${String(++n).padStart(8, "0")}`;
  beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });

  async function order(name: string, lines: Array<{ productId: string; quantity: number }>) {
    const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines, idempotencyKey: key() }, actor, NOW - 40 * DAY);
    const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
    return { id: reference, line: (productId: string) => ls.find((l) => l.productId === productId)!.id };
  }
  async function purchase(productId: string, quantity: number, purchasedAt: number, extra: Record<string, unknown> = {}) {
    const { id } = await createPurchase(db, { supplier: "Proveedor ficticio", reference: `REF-${n}`, purchasedAt, currency: "ARS", idempotencyKey: key(),
      items: [{ productId, quantity, unitPriceOriginalMinor: 1_000_000 }], expenses: [], ...extra }, actor, purchasedAt, { managedImport: true });
    const [row] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
    return { id, item: row.id };
  }
  const assign = (inquiryId: string, orderLineId: number, itemId: number, quantity: number) =>
    assignPurchaseUnits(db, { inquiryId, orderLineId, itemId, quantity, idempotencyKey: key() }, actor, NOW);
  const lineView = async (inquiryId: string, lineId: number) => (await orderAssignmentView(db, inquiryId, NOW))!.lines.find((l) => l.lineId === lineId)!;

  it("recientes primero, anteriores contadas, asignaciones viejas visibles y solo el mismo producto", async () => {
    const o = await order("Mayorista Recientes", [{ productId: CAJA, quantity: 6 }]);
    const viejaAsignada = await purchase(CAJA, 2, NOW - 40 * DAY);
    await assign(o.id, o.line(CAJA), viejaAsignada.item, 2);
    const viejas: Array<{ id: string; item: number }> = [];
    for (let i = 0; i < 4; i++) viejas.push(await purchase(CAJA, 3, NOW - (12 + i) * DAY));
    const hace2 = await purchase(CAJA, 5, NOW - 2 * DAY, { purchaseName: "Reposición diciembre", supplier: "Taobao" });
    const hace5 = await purchase(CAJA, 2, NOW - 5 * DAY);
    const otro = await purchase(SOBRE, 9, NOW - DAY);

    const l = await lineView(o.id, o.line(CAJA));
    expect(l.allocations.map((a) => a.purchaseId)).toEqual([viejaAsignada.id]);
    expect(l.recentIds).toEqual([hace2.item, hace5.item]);
    expect(l.olderCount).toBe(4);
    expect(l.fallback).toBe(false);
    expect(l.candidates.map((c) => c.itemId)).toEqual([hace2.item, hace5.item, ...viejas.map((v) => v.item)]);
    expect(l.candidates.some((c) => c.itemId === otro.item || c.productId !== CAJA)).toBe(false);
    expect(l.candidates.some((c) => c.itemId === viejaAsignada.item)).toBe(false); // sin unidades libres
    expect(l.candidates[0]).toMatchObject({ name: "Reposición diciembre", supplier: "Taobao", free: 5, quantity: 5, shipping: "Sin despachar" });
    const vieja = l.candidates.find((c) => c.itemId === viejas[3].item)!;
    expect(searchCandidates(l.candidates, `#${vieja.number}`)[0].itemId).toBe(viejas[3].item); // el número exacto primero (las referencias «REF-n» también tienen dígitos)
    expect(searchCandidates(l.candidates, "taobao").map((c) => c.itemId)).toEqual([hace2.item]);
    expect(l.proposal).toBeNull();
  });

  it("sin compras recientes muestra la más reciente con disponibles; con una sola compatible la propone sin asignar", async () => {
    const o = await order("Mayorista Propuesta", [{ productId: CAJA, quantity: 4 }]);
    const p = await purchase(CAJA, 3, NOW - 25 * DAY);
    const l = await lineView(o.id, o.line(CAJA));
    expect(l.recentIds).toEqual([p.item]);
    expect(l).toMatchObject({ fallback: true, olderCount: 0, proposal: { itemId: p.item, quantity: 3 } });
    expect(await db.select().from(importAllocations).where(eq(importAllocations.itemId, p.item))).toEqual([]);
  });

  it("divide entre compras, admite parciales y el servidor no asigna más de lo disponible ni con dos pedidos a la vez", async () => {
    const a = await order("Mayorista A", [{ productId: CAJA, quantity: 5 }]);
    const b = await order("Mayorista B", [{ productId: CAJA, quantity: 5 }]);
    const p1 = await purchase(CAJA, 3, NOW - DAY);
    const p2 = await purchase(CAJA, 4, NOW - 3 * DAY);
    await assign(a.id, a.line(CAJA), p1.item, 1);
    await assign(a.id, a.line(CAJA), p2.item, 2);
    let l = await lineView(a.id, a.line(CAJA));
    expect(l.covered).toBe(3);
    expect(l.allocations.map((x) => x.quantity).sort()).toEqual([1, 2]);
    expect(l.candidates.find((c) => c.itemId === p1.item)).toMatchObject({ free: 2, assignedHere: 1 });
    await expect(assign(b.id, b.line(CAJA), p1.item, 3)).rejects.toMatchObject({ status: 409 });
    // Dos pedidos a la vez sobre las 2 unidades libres de p1: solo uno puede quedárselas.
    const results = await Promise.allSettled([assign(a.id, a.line(CAJA), p1.item, 2), assign(b.id, b.line(CAJA), p1.item, 2)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await db.select().from(importAllocations).where(eq(importAllocations.itemId, p1.item));
    expect(rows.reduce((s, r) => s + r.quantity, 0)).toBeLessThanOrEqual(3);
    l = await lineView(b.id, b.line(CAJA));
    expect(l.candidates.some((c) => c.itemId === p1.item)).toBe(false);
  });
});
