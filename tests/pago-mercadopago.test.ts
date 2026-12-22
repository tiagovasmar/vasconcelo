import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, like } from "drizzle-orm";
import { inquirySales, notificationOutbox, orderEvents, orderPayments, stockMovements } from "@/db/schema";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { validWalletSignature, walletConfig } from "@/features/inquiries/mercadopago";
import { cancelOrder, customerOrderView, openStockTransfer, stockTransferPhase } from "@/features/pedidos/service";
import { settleWalletOrder, settleWalletPayment, WALLET_REVIEW } from "@/features/pedidos/pago-mercadopago";
import { stockStateFor, takeStockOnReceipt } from "@/features/pedidos/stock-comprobante";
import { confirmPayment, uploadReceipt, voidPayment } from "@/features/pedidos/pagos";
import { registerSale, voidSale } from "@/features/sales/service";
import { loadOverrides } from "@/features/catalog/overrides";
import { demoCatalog } from "@/content/catalog";
import type { EffectiveRate } from "@/features/fx/convert";
import { LocalReceiptStore } from "@/server/receipt-store";
import { POST } from "@/app/api/mercadopago/aviso/route";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin-1", email: "dueno@example.com" };
const config = { token: "ficticio", secret: "secreto-ficticio", origin: "https://example.org" };
const FX: EffectiveRate = { status: "manual", mode: "manual", rate10k: 12_340_000, asOf: 1, providerUpdatedAt: null, source: "prueba", warn: false };
let db: TestDb;
let n = 0;
const key = () => `mercadopago-prueba-${String(++n).padStart(8, "0")}`;
const stockOf = async () => (await loadOverrides(db)).get("storm-caja")?.stockQuantity ?? demoCatalog.products.find((p) => p.id === "storm-caja")!.stockQuantity!;

async function order() {
  const { inquiry } = await createInquiry(db, { items: [{ productId: "storm-caja", quantity: 1 }], delivery: { method: "retiro" }, payment: "transferencia", contactName: "Inés Muñoz", idempotencyKey: key() },
    { sessionTokenHash: hashToken("sesion-mercadopago"), fx: FX, combo: { enabled: false, boxIds: [], boosterIds: [] } });
  return { ref: inquiry.reference, total: (await openStockTransfer(db, inquiry.reference, Date.now(), true))! };
}
type Api = Record<string, unknown>;
const ID = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
const payment = (ref: string, minor: number, over: Api = {}, method = "account_money"): Api => ({
  id: ID, type: "online", status: "processed", status_detail: "accredited", external_reference: ref, currency: "ARS", total_amount: (minor / 100).toFixed(2), total_paid_amount: (minor / 100).toFixed(2),
  last_updated_date: "2026-12-22T13:00:00.123456789Z", transactions: { payments: [{ id: "PAY01", status: "processed", status_detail: "accredited", payment_method: { id: method, type: method } }] }, ...over,
});
const api = (body: unknown, status = 200) => { const f = vi.fn().mockImplementation(async () => Response.json(body, { status })); vi.stubGlobal("fetch", f); return f; };
const pays = () => db.select().from(orderPayments);
const reviews = () => db.select().from(orderEvents).where(like(orderEvents.internalText, `${WALLET_REVIEW}%`));

beforeEach(async () => { db = await openTestDb({ max: 6 }); vi.stubEnv("ADMIN_EMAIL", "dueno@example.com"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("confirmación automática de Mercado Pago", () => {
  it("un pago acreditado confirma el pedido y descuenta el stock una sola vez, aun con avisos simultáneos y repetidos", async () => {
    const { ref, total } = await order();
    const before = await stockOf();
    api(payment(ref, total));
    const together = await Promise.all([1, 2, 3].map(() => settleWalletPayment(db, ID, config)));
    expect(together.filter((x) => x === "confirmado")).toHaveLength(1);
    expect(await settleWalletPayment(db, ID, config)).toBe("ya_confirmado");
    api(payment(ref, total, { last_updated_date: "2026-12-23T09:00:00Z" })); // Mercado Pago la actualizó después: sigue siendo el mismo pago
    expect(await settleWalletPayment(db, ID, config)).toBe("ya_confirmado");
    expect(await pays()).toMatchObject([{ inquiryId: ref, amountMinor: total, method: "mercadopago", status: "confirmado" }]);
    expect(await stockOf()).toBe(before - 1);
    expect(await db.select().from(inquirySales)).toHaveLength(1);
    expect(await stockStateFor(db, ref)).toMatchObject({ wallet: true });
    expect(stockTransferPhase(await customerOrderView(db, ref))).toBe("pagado");
    expect(await reviews()).toHaveLength(0);
  });

  it("al volver al pedido se confirma sin esperar el aviso; sin respuesta de Mercado Pago no cambia nada", async () => {
    const { ref, total } = await order();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    api({}, 500);
    await settleWalletOrder(db, ref, config);
    expect(await pays()).toHaveLength(0);
    api({ data: [payment(ref, total, { id: "ORD000001", status: "failed" }), payment(ref, total, { id: "ORD000002" })] });
    await settleWalletOrder(db, ref, config);
    expect(await pays()).toHaveLength(1);
  });

  it.each([
    ["importe menor", { total_paid_amount: "1.00" }], ["otra moneda", { currency: "USD" }], ["tarjeta", { transactions: { payments: [{ status: "processed", payment_method: { id: "visa", type: "credit_card" } }] } }],
    ["devuelto", { status: "refunded", status_detail: "refunded" }], ["contracargo", { status: "charged_back", status_detail: "in_process" }], ["devolución parcial", { status_detail: "partially_refunded" }],
  ])("%s: no confirma, no toca el stock y avisa al dueño una sola vez", async (_name, over) => {
    const { ref, total } = await order();
    const before = await stockOf();
    api(payment(ref, total, over));
    expect(await settleWalletPayment(db, ID, config)).toBe("revisar");
    expect(await settleWalletPayment(db, ID, config)).toBe("revisar");
    expect(await pays()).toHaveLength(0);
    expect(await stockOf()).toBe(before);
    expect(await reviews()).toHaveLength(1);
    expect(await db.select().from(notificationOutbox).where(eq(notificationOutbox.event, "mercadopago_revisar"))).toMatchObject([{ toEmail: "dueno@example.com" }]);
    expect((await customerOrderView(db, ref))!.timeline.some((t) => t.text.includes("revisar"))).toBe(false);
  });

  it("pendientes, pruebas y cobros ajenos a la tienda no hacen nada", async () => {
    const { ref, total } = await order();
    api(payment(ref, total, { status: "processing", status_detail: "in_process" }));
    expect(await settleWalletPayment(db, ID, config)).toBe("pendiente");
    for (const over of [{ id: "ORDTST01KS5AJ6" }, { external_reference: "OTRA-VENTA" }, { external_reference: null }]) {
      api(payment(ref, total, over));
      expect(await settleWalletPayment(db, ID, config)).toBe("ajeno");
    }
    api({}, 404);
    expect(await settleWalletPayment(db, ID, config)).toBe("ajeno");
    api({}, 503);
    await expect(settleWalletPayment(db, ID, config)).rejects.toThrow();
    expect(await pays()).toHaveLength(0);
    expect(await reviews()).toHaveLength(0);
  });

  it("si ya se había subido el comprobante no descuenta dos veces; un segundo pago queda para revisar", async () => {
    const { ref, total } = await order();
    const before = await stockOf();
    const up = await uploadReceipt(db, new LocalReceiptStore(), { inquiryId: ref, viewer: { kind: "invitado" }, file: Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"), originalName: "c.pdf" });
    expect((await takeStockOnReceipt(db, ref, up.id)).status).toBe("descontado");
    api(payment(ref, total));
    expect(await settleWalletPayment(db, ID, config)).toBe("confirmado");
    expect(await stockOf()).toBe(before - 1);
    api(payment(ref, total, { id: "ORD000555" }));
    expect(await settleWalletPayment(db, "ORD000555", config)).toBe("revisar");
    expect(await pays()).toHaveLength(1);
  });

  it("sin stock el pago queda confirmado y el dueño recibe el aviso", async () => {
    const { ref, total } = await order();
    const left = await stockOf();
    await registerSale(db, { items: [{ productId: "storm-caja", quantity: left, unitPriceMinor: 100_00, discountMinor: 0 }], paymentMethod: "efectivo", idempotencyKey: key() }, actor);
    api(payment(ref, total));
    expect(await settleWalletPayment(db, ID, config)).toBe("confirmado");
    expect(await settleWalletPayment(db, ID, config)).toBe("ya_confirmado");
    expect(await pays()).toHaveLength(1);
    expect(await stockOf()).toBe(0);
    expect(await reviews()).toHaveLength(1);
    expect(await stockStateFor(db, ref)).toHaveProperty("failed");
  });

  it("un pago o una venta que el dueño anuló no se reviven; un pedido cancelado queda para revisar", async () => {
    const a = await order();
    const b = await order();
    api(payment(a.ref, a.total));
    await settleWalletPayment(db, ID, config);
    const [link] = await db.select().from(inquirySales);
    await voidSale(db, link.saleId, "El cliente se arrepintió", actor);
    const [p] = await pays();
    await voidPayment(db, p.id, { reason: "Pago devuelto al cliente" }, actor);
    const moves = (await db.select().from(stockMovements)).length;
    expect(await settleWalletPayment(db, ID, config)).toBe("ya_confirmado");
    expect((await db.select().from(stockMovements)).length).toBe(moves);

    await cancelOrder(db, b.ref, { reason: "Pedido cancelado por el cliente", publicNote: null, idempotencyKey: key() }, actor);
    api(payment(b.ref, b.total, { id: "ORD000077" }));
    expect(await settleWalletPayment(db, "ORD000077", config)).toBe("revisar");
  });

  it("la carga manual del dueño sigue igual y no se duplica con el aviso", async () => {
    const { ref, total } = await order();
    await confirmPayment(db, ref, { kind: "pago_total", amountMinor: total, method: "transferencia", paidAt: Date.now(), idempotencyKey: key() }, actor);
    api(payment(ref, total));
    expect(await settleWalletPayment(db, ID, config)).toBe("revisar");
    expect(await pays()).toHaveLength(1);
  });
});

describe("firma del aviso", () => {
  const sign = (id: string, request: string, ts: string, secret = config.secret) => `ts=${ts},v1=${createHmac("sha256", secret).update(`id:${id.toLowerCase()};request-id:${request};ts:${ts};`).digest("hex")}`;
  it("acepta la firma correcta y rechaza secreto, número o formato distintos", () => {
    const ok = { signature: sign(ID, "r-1", "1742505638683"), requestId: "r-1", dataId: ID };
    expect(validWalletSignature(ok, config.secret)).toBe(true);
    expect(validWalletSignature({ ...ok, dataId: ID + "X" }, config.secret)).toBe(false);
    expect(validWalletSignature({ ...ok, requestId: "r-2" }, config.secret)).toBe(false);
    expect(validWalletSignature(ok, "otro")).toBe(false);
    expect(validWalletSignature(ok, "")).toBe(false);
    for (const signature of [null, "", "ts=1", "v1=zz,ts=1", "ts=1,v1=" + "a".repeat(63)]) expect(validWalletSignature({ ...ok, signature }, config.secret)).toBe(false);
  });
  it("la ruta rechaza avisos sin firma sin consultar nada, e ignora otros temas", async () => {
    const call = (q: string, headers: Record<string, string> = {}) => POST(new Request(`https://example.org/api/mercadopago/aviso?${q}`, { method: "POST", headers }));
    const f = api({});
    expect(walletConfig()).toBeNull();
    expect((await call(`data.id=${ID}&type=order`)).status).toBe(404);
    vi.stubEnv("MP_ACCESS_TOKEN", "ficticio"); vi.stubEnv("MP_SITE_URL", "https://example.org"); vi.stubEnv("MP_WALLET_ENABLED", "true");
    expect(walletConfig()).toBeNull(); // sin la clave de los avisos el botón no se ofrece
    vi.stubEnv("MP_WEBHOOK_SECRET", config.secret);
    expect((await call(`data.id=${ID}&type=order`)).status).toBe(401);
    const headers = { "x-signature": sign(ID, "r-1", "17"), "x-request-id": "r-1" };
    expect((await call("data.id=ORD000999&type=order", headers)).status).toBe(401);
    expect((await call(`data.id=${ID}&type=payment`, headers)).status).toBe(200);
    expect(f).not.toHaveBeenCalled();
  });
});
