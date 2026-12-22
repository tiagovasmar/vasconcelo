import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { inquirySales, metaConversionEvents, orderTracks, paymentReceipts, stockMovements } from "@/db/schema";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { customerOrderView, openStockTransfer, stockTransferPhase } from "@/features/pedidos/service";
import { confirmPayment, uploadReceipt, voidPayment } from "@/features/pedidos/pagos";
import type { ComboConfig } from "@/features/promos/combo";
import type { EffectiveRate } from "@/features/fx/convert";
import { LocalReceiptStore } from "@/server/receipt-store";
import { demoCatalog } from "@/content/catalog";
import { loadOverrides } from "@/features/catalog/overrides";
import { profitReport } from "@/features/costos/service";
import { saveMetaConfig } from "@/features/meta/config";
import { captureMetaAttribution, flushMetaConversions } from "@/features/meta/server";
import { voidSale } from "@/features/sales/service";
import { stockStateFor, takeStockOnReceipt } from "@/features/pedidos/stock-comprobante";
import { openTestDb, type TestDb } from "./helpers/pg";

/**
 * Compra MINORISTA de stock propio pagada por transferencia: al guardar el pedido se abre el seguimiento con el total del servidor, la persona sube el comprobante
 * (queda en revisión) y el dueño confirma el pago con ese comprobante. Otros medios de pago, encargos y mayoristas no cambian.
 */
const actor = { id: "admin-1", email: "dueno@example.com" };
const owner = { sessionTokenHash: hashToken("sesion-transferencia") };
const FX: EffectiveRate = { status: "manual", mode: "manual", rate10k: 12_340_000, asOf: 1, providerUpdatedAt: null, source: "prueba", warn: false };
const CFG: ComboConfig = { enabled: false, boxIds: [], boosterIds: [] };
let n = 0;
const key = () => `transferencia-prueba-${String(++n).padStart(8, "0")}`;
let db: TestDb;
beforeEach(async () => {
  db = await openTestDb({ max: 6 });
  n = 0;
});
const inq = (items: Array<{ productId: string; quantity: number; mode?: "buy" | "encargo" }>, payment: string) =>
  createInquiry(db, { items, delivery: { method: "retiro" }, payment, contactName: "Inés Muñoz", contactPhone: "11 2345 6789", idempotencyKey: key() }, { sessionTokenHash: owner.sessionTokenHash, fx: FX, combo: CFG });
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

const stockOf = async (id: string) => (await loadOverrides(db)).get(id)?.stockQuantity ?? demoCatalog.products.find((p) => p.id === id)!.stockQuantity;

describe("compra de stock propio por transferencia", () => {
  it("al guardar el pedido queda el total del servidor para transferir; el comprobante queda en revisión hasta que el dueño confirma", async () => {
    const { inquiry } = await inq([{ productId: "storm-caja", quantity: 1 }], "transferencia");
    await saveMetaConfig(db, { config: { enabled: true, pixelId: "123456789012345" }, expectedVersion: 0 }, actor.email);
    await captureMetaAttribution(db, inquiry.reference, new Request("https://example.com/api/inquiries", {
      headers: { cookie: "vas-meta-consent=granted; vas-meta-browser=6b6bb038-fb95-4d3c-9acc-97ae777ec9df" },
    }));
    const total = inquiry.subtotalMinor - inquiry.discountMinor - inquiry.comboDiscountMinor - (inquiry.promotionDiscountMinor ?? 0);
    expect(await openStockTransfer(db, inquiry.reference)).toBe(total);
    expect(await openStockTransfer(db, inquiry.reference)).toBe(total); // idempotente
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiry.reference));
    expect(track).toMatchObject({ kind: "stock", agreedMinor: total });
    let view = (await customerOrderView(db, inquiry.reference))!;
    expect(view).toMatchObject({ paymentPreference: "transferencia", agreedMinor: total, canUploadReceipt: true, paymentStatus: "sin_pago" });
    expect(stockTransferPhase(view)).toBe("falta");

    const up = await uploadReceipt(db, new LocalReceiptStore(), { inquiryId: inquiry.reference, viewer: { kind: "invitado" }, file: pdf, originalName: "comprobante.pdf" });
    const stock = await takeStockOnReceipt(db, inquiry.reference, up.id);
    expect(stock.status).toBe("descontado");
    if (stock.status !== "descontado") throw new Error("La venta de stock no se registró");
    expect(await db.select().from(metaConversionEvents)).toHaveLength(0);
    const billing = async () => (await profitReport(db)).rows.find((r) => r.ref === stock.saleId);
    expect(await billing()).toMatchObject({ collectedMinor: 0, outstandingMinor: total });
    view = (await customerOrderView(db, inquiry.reference))!;
    expect(view.paymentStatus).toBe("comprobante_en_revision");
    expect(view.payments).toHaveLength(0); // subirlo no confirma nada
    expect(stockTransferPhase(view)).toBe("revision");

    const { payment } = await confirmPayment(db, inquiry.reference, { kind: "pago_total", amountMinor: total, method: "transferencia", paidAt: Date.now(), receiptId: up.id, idempotencyKey: key() }, actor);
    expect(await db.select().from(metaConversionEvents)).toMatchObject([{ eventId: `purchase:${inquiry.reference}`, valueMinor: total, status: "pending" }]);
    expect(await billing()).toMatchObject({ collectedMinor: total, outstandingMinor: 0 });
    const [rc] = await db.select().from(paymentReceipts).where(eq(paymentReceipts.id, up.id));
    expect(rc.status).toBe("aceptado");
    view = (await customerOrderView(db, inquiry.reference))!;
    expect(view.paymentStatus).toBe("completo");
    expect(stockTransferPhase(view)).toBe("pagado");

    await voidPayment(db, payment.id, { reason: "Transferencia confirmada por error" }, actor);
    expect(await billing()).toMatchObject({ collectedMinor: 0, outstandingMinor: total });
    const send = vi.fn<typeof fetch>();
    vi.stubEnv("META_CONVERSIONS_ACCESS_TOKEN", "token-ficticio");
    try {
      expect(await flushMetaConversions(db, { send })).toEqual({ sent: 0 });
      expect(send).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("efectivo, encargos y pedidos con productos por encargo no abren el pago por transferencia", async () => {
    const efectivo = await inq([{ productId: "storm-caja", quantity: 1 }], "efectivo");
    expect(await openStockTransfer(db, efectivo.inquiry.reference)).toBeNull();
    expect(await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, efectivo.inquiry.reference))).toHaveLength(0);
  });

  it("subir el comprobante descuenta el stock una sola vez (venta vinculada) y anular la venta lo devuelve", async () => {
    const before = (await stockOf("storm-caja"))!;
    const { inquiry } = await inq([{ productId: "storm-caja", quantity: 2 }], "transferencia");
    await openStockTransfer(db, inquiry.reference);
    const store = new LocalReceiptStore();
    const up = await uploadReceipt(db, store, { inquiryId: inquiry.reference, viewer: { kind: "invitado" }, file: pdf, originalName: "c.pdf" });
    const retry = await uploadReceipt(db, store, { inquiryId: inquiry.reference, viewer: { kind: "invitado" }, file: pdf, originalName: "c.pdf" });
    expect(retry).toEqual({ id: up.id, duplicate: true });
    const first = await takeStockOnReceipt(db, inquiry.reference, retry.id);
    expect(first.status).toBe("descontado");
    expect(await stockOf("storm-caja")).toBe(before - 2);
    const up2 = await uploadReceipt(db, store, { inquiryId: inquiry.reference, viewer: { kind: "invitado" }, file: Buffer.concat([pdf, Buffer.from("%otra")]), originalName: "c2.pdf" });
    expect((await takeStockOnReceipt(db, inquiry.reference, up2.id)).status).toBe("ya_descontado");
    expect(await stockOf("storm-caja")).toBe(before - 2);
    const saleId = (first as { saleId: string }).saleId;
    expect(await stockStateFor(db, inquiry.reference)).toEqual({ saleId, auto: true, wallet: false });
    expect((await db.select().from(stockMovements).where(eq(stockMovements.saleId, saleId))).map((m) => m.delta)).toEqual([-2]);
    // El pago sigue sin confirmarse: el comprobante está en revisión.
    expect((await customerOrderView(db, inquiry.reference))!.paymentStatus).toBe("comprobante_en_revision");
    await voidSale(db, saleId, "Transferencia no recibida", actor);
    expect((await takeStockOnReceipt(db, inquiry.reference, retry.id)).status).toBe("no_aplica");
    expect(await stockOf("storm-caja")).toBe(before);
    expect(await db.select().from(inquirySales).where(eq(inquirySales.active, true))).toHaveLength(0);
  });

  it("sin stock suficiente el comprobante queda guardado y el panel ve «stock sin descontar»; efectivo no descuenta nada", async () => {
    const { inquiry } = await inq([{ productId: "storm-caja", quantity: 1 }], "transferencia");
    await openStockTransfer(db, inquiry.reference);
    const efectivo = await inq([{ productId: "storm-caja", quantity: 1 }], "efectivo");
    const stock = (await stockOf("storm-caja"))!;
    // Otra venta se lleva todo el stock antes de que llegue el comprobante.
    const { registerSale } = await import("@/features/sales/service");
    await registerSale(db, { items: [{ productId: "storm-caja", quantity: stock, unitPriceMinor: 100 }], paymentMethod: "efectivo", idempotencyKey: key() }, actor);
    const up = await uploadReceipt(db, new LocalReceiptStore(), { inquiryId: inquiry.reference, viewer: { kind: "invitado" }, file: pdf, originalName: "c.pdf" });
    expect((await takeStockOnReceipt(db, inquiry.reference, up.id)).status).toBe("sin_stock");
    expect(await stockOf("storm-caja")).toBe(0);
    expect(await stockStateFor(db, inquiry.reference)).toMatchObject({ failed: expect.stringContaining("Stock insuficiente") });

    expect((await takeStockOnReceipt(db, efectivo.inquiry.reference, "CP-NOAPLICA1")).status).toBe("no_aplica");
  });
});
