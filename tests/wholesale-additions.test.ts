import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openTestDb } from "./helpers/pg";
import type { Db } from "@/db/client";
import { catalog } from "@/content/catalog";
import { adminRecordArchives, costPurchaseItems, costPurchases, importAllocations, importParcels, inquiries, inquiryLines, orderEvents, orderPayments, orderTracks, shipmentItems, shipments, wholesaleAdditions } from "@/db/schema";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { addWholesaleProducts, wholesaleAdditionBlock } from "@/features/pedidos/wholesale-additions";
import { addWholesaleCost, listWholesaleOrderCosts, voidWholesaleCost } from "@/features/pedidos/mayorista-admin";
import { wholesaleResult } from "@/features/pedidos/mayorista-costos";
import { adminOrderDetail, customerOrderView } from "@/features/pedidos/service";
import { confirmPayment } from "@/features/pedidos/pagos";
import { prefillSaleLines } from "@/features/consultas/sale-prefill";

let db: Db;
const actor = { id: "owner", email: "owner@example.com" };
const now = Date.UTC(2026, 10, 29, 15);
let n = 0;
const key = () => `wholesale-addition-${String(++n).padStart(8, "0")}`;
const products = catalog.products.filter((p) => !p.retired && !p.addonOnly).slice(0, 2);
async function order(amount: number | null = 10_000) {
  return (await createManualWholesaleOrder(db, { contactName: "Cliente mayorista", contactPhone: null, amountUsdMinor: amount, rateMinor: 150_000, note: null, lines: [{ productId: products[0].id, quantity: 1 }], idempotencyKey: key() }, actor, now)).reference;
}
async function input(id: string) {
  const [t] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id));
  return { lines: [{ productId: products[0].id, quantity: 2, unitUsdMinor: 1000 }, { productId: products[1].id, quantity: 1, unitUsdMinor: 3000 }], reason: "Cliente suma productos · referencia interna", occurredAt: now - 86_400_000, expectedVersion: t.updatedAt, idempotencyKey: key() };
}
beforeEach(async () => { db = await openTestDb({ max: 6 }); n = 0; });

describe("ampliación de mayoristas antes del despacho", () => {
  it("precarga una venta sin repetir productos y conserva el total neto de precios diferentes", () => {
    const lines = [{ productId: "repetido", quantity: 2, unitPriceMinor: 1001, comboDiscountMinor: 20, transferDiscountMinor: 0, promotionDiscountMinor: 10 }, { productId: "repetido", quantity: 1, unitPriceMinor: 1100, comboDiscountMinor: 0, transferDiscountMinor: 0, promotionDiscountMinor: 0 }];
    const grouped = prefillSaleLines(lines);
    expect(grouped).toHaveLength(1);
    expect(grouped[0].quantity).toBe(3);
    expect(grouped[0].unitPriceMinor * grouped[0].quantity - grouped[0].discountMinor).toBe(3072);
  });
  it("conserva seña y cotización inicial, suma varias líneas y publica solo el detalle público", async () => {
    const id = await order();
    await confirmPayment(db, id, { currency: "USD", amountMinor: 1000, kind: "sena", method: "transferencia", paidAt: now, idempotencyKey: key() }, actor, now);
    const [original] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id));
    const [quote] = await db.select().from(inquiries).where(eq(inquiries.id, id));
    const body = await input(id);
    await expect(addWholesaleProducts(db, id, body, actor, now)).resolves.toMatchObject({ replayed: false, addedUsdMinor: 5000 });
    const detail = (await adminOrderDetail(db, id))!;
    expect(detail.track).toMatchObject({ agreedUsdMinor: 15000, agreedMinor: 22_500_000 });
    expect(detail.totals.confirmedMinor).toBe(1_500_000);
    expect(detail.items).toHaveLength(3);
    expect(detail.items.filter((l) => l.additionId)).toHaveLength(2);
    expect((await db.select().from(inquiryLines).where(eq(inquiryLines.id, original.id)))[0]).toEqual(original);
    expect((await db.select().from(inquiries).where(eq(inquiries.id, id)))[0]).toEqual(quote);
    const view = (await customerOrderView(db, id))!;
    expect(view.timeline.some((e) => e.kind === "products_added" && e.at === body.occurredAt)).toBe(true);
    expect(JSON.stringify(view)).not.toContain("referencia interna");
    expect(await db.select().from(orderPayments)).toHaveLength(1);
    await confirmPayment(db, id, { currency: "USD", amountMinor: 14000, kind: "saldo", method: "transferencia", paidAt: now, idempotencyKey: key() }, actor, now);
    expect((await adminOrderDetail(db, id))!.totals.confirmedMinor).toBe(22_500_000);
  });
  it("serializa reintentos, rechaza claves cambiadas y versiones desactualizadas", async () => {
    const id = await order(); const body = await input(id);
    const results = await Promise.all([addWholesaleProducts(db, id, body, actor, now), addWholesaleProducts(db, id, body, actor, now)]);
    expect(results.filter((r) => r.replayed)).toHaveLength(1);
    expect(await db.select().from(wholesaleAdditions)).toHaveLength(1);
    await expect(addWholesaleProducts(db, id, { ...body, reason: "Otro contenido" }, actor, now)).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(addWholesaleProducts(db, id, { ...body, idempotencyKey: key() }, actor, now)).rejects.toMatchObject({ code: "stale" });
    await db.update(orderTracks).set({ stage: "en_transito" }).where(eq(orderTracks.inquiryId, id));
    await expect(addWholesaleProducts(db, id, body, actor, now)).resolves.toMatchObject({ replayed: true });
  });
  it("permite ampliar en el depósito de origen, bloquea salida real aunque la etapa esté atrasada y conserva el historial", async () => {
    const id = await order();
    await db.update(orderTracks).set({ stage: "recibido_origen" }).where(eq(orderTracks.inquiryId, id));
    expect(await wholesaleAdditionBlock(db, id)).toBeNull();
    const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id));
    await db.insert(shipments).values({ id: "partial", label: "Paquete parcial", status: "en_transito", transitAt: now, createdAt: now, updatedAt: now, createdByEmail: actor.email });
    await db.insert(shipmentItems).values({ shipmentId: "partial", lineId: line.id, quantity: 1 });
    await expect(addWholesaleProducts(db, id, await input(id), actor, now)).rejects.toMatchObject({ code: "order_rule" });
    expect(await db.select().from(wholesaleAdditions)).toHaveLength(0);
    await db.delete(shipmentItems); await db.delete(shipments);
    await db.insert(orderEvents).values({ inquiryId: id, kind: "stage", stage: "en_transito", occurredAt: now, createdAt: now });
    expect(await wholesaleAdditionBlock(db, id)).toContain("historial");
  });
  it("mantiene el total pendiente si aún no se acordó y rechaza productos o cantidades inválidos", async () => {
    const id = await order(null); const body = await input(id);
    await expect(addWholesaleProducts(db, id, { ...body, lines: [{ ...body.lines[0], quantity: 0 }] }, actor, now)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(addWholesaleProducts(db, id, { ...body, lines: [{ ...body.lines[0], productId: "no-existe" }] }, actor, now)).rejects.toMatchObject({ code: "invalid_input" });
    await addWholesaleProducts(db, id, body, actor, now);
    expect((await adminOrderDetail(db, id))!.track).toMatchObject({ agreedMinor: null, agreedUsdMinor: null });
  });
  it("bloquea pedidos archivados, cancelados y paquetes enviados mediante importaciones", async () => {
    const id = await order(); const body = await input(id);
    await db.insert(adminRecordArchives).values({ kind: "wholesale", recordId: id, archivedAt: now, updatedAt: now, updatedByEmail: actor.email });
    await expect(addWholesaleProducts(db, id, body, actor, now)).rejects.toMatchObject({ code: "order_rule" });
    await db.delete(adminRecordArchives);
    await db.update(orderTracks).set({ cancelledAt: now }).where(eq(orderTracks.inquiryId, id));
    await expect(addWholesaleProducts(db, id, body, actor, now)).rejects.toMatchObject({ code: "order_rule" });
    await db.update(orderTracks).set({ cancelledAt: null }).where(eq(orderTracks.inquiryId, id));
    const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, id));
    await db.insert(costPurchases).values({ id: "purchase", supplier: "Proveedor", purchasedAt: now, currency: "USD", createdAt: now, createdByEmail: actor.email });
    const [item] = await db.insert(costPurchaseItems).values({ purchaseId: "purchase", productId: products[0].id, quantity: 1, unitPriceOriginalMinor: 1000 }).returning();
    const [allocation] = await db.insert(importAllocations).values({ itemId: item.id, destination: "mayorista", orderLineId: line.id, quantity: 1 }).returning();
    await db.insert(shipments).values({ id: "imported", label: "Paquete de importación", status: "en_transito", transitAt: now, createdAt: now, updatedAt: now, createdByEmail: actor.email });
    await db.insert(importParcels).values({ allocationId: allocation.id, shipmentId: "imported", quantity: 1 });
    await expect(addWholesaleProducts(db, id, body, actor, now)).rejects.toMatchObject({ code: "order_rule" });
    expect(await db.select().from(wholesaleAdditions)).toHaveLength(0);
  });
  it("suma pagos parciales por producto, envío y aduana, guarda fechas y referencias y conserva anulaciones", async () => {
    const id = await order();
    const rows = [
      { category: "mercaderia", amountMinor: 2000 }, { category: "mercaderia", amountMinor: 1000 },
      { category: "envio", amountMinor: 500 }, { category: "envio", amountMinor: 300 },
      { category: "aduana", amountMinor: 400 }, { category: "aduana", amountMinor: 200 },
    ].map((r, i) => ({ ...r, currency: "USD", paidAt: now - i * 86_400_000, note: `Paquete ${i + 1}`, idempotencyKey: key() }));
    for (const row of rows) await addWholesaleCost(db, id, row, actor, now);
    await expect(addWholesaleCost(db, id, rows[0], actor, now)).resolves.toEqual({ replayed: true });
    await expect(addWholesaleCost(db, id, { ...rows[0], amountMinor: 999 }, actor, now)).rejects.toMatchObject({ code: "idempotency_conflict" });
    const costs = await listWholesaleOrderCosts(db, id);
    expect(costs).toHaveLength(6);
    expect(costs[0]).toMatchObject({ paidAt: now, note: "Paquete 1" });
    expect(wholesaleResult({ costs, agreed: 15_000_000, agreedUsd: 10_000, received: 0, refunded: 0, rate: 15_000_000, cancelled: false }).total).toBe(4400);
    await voidWholesaleCost(db, id, { costId: costs[0].id, reason: "Importe duplicado" }, actor, now);
    const corrected = await listWholesaleOrderCosts(db, id);
    expect(corrected).toHaveLength(6);
    expect(wholesaleResult({ costs: corrected, agreed: 15_000_000, agreedUsd: 10_000, received: 0, refunded: 0, rate: 15_000_000, cancelled: false }).total).toBe(2400);
  });
});
