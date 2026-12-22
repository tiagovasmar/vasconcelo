import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { orderTracks } from "@/db/schema";
import { profitReport } from "@/features/costos/service";
import { provinces } from "@/features/inquiries/delivery";
import { DEFAULT_SHIPPING_RATES, quoteShipping, zoneOf } from "@/features/inquiries/envio";
import { getShippingRates, saveShippingRates } from "@/features/inquiries/envio-tarifas";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { applyWalletPayment } from "@/features/pedidos/pago-mercadopago";
import { openStockTransfer } from "@/features/pedidos/service";
import { openTestDb, type TestDb } from "./helpers/pg";

let db: TestDb;
let n = 0;
const owner = { sessionTokenHash: hashToken("sesion-correo") };
const body = (over: Record<string, unknown> = {}) => ({
  items: [{ productId: "storm-caja", quantity: 1 }], payment: "transferencia", contactName: "Ana Pérez", contactPhone: "11 2345 6789", idempotencyKey: `clave-correo-${String(++n).padStart(8, "0")}`,
  delivery: { method: "correo", province: "Córdoba", dni: "30111222", street: "Colón", number: "50", locality: "Córdoba", postalCode: "5000" }, ...over,
});
beforeEach(async () => { db = await openTestDb({ max: 5 }); });

describe("envío por correo: el cliente paga la mitad", () => {
  it("cada provincia tiene zona y la mitad va redondeada a $100", () => {
    expect(provinces.map(zoneOf).filter((z) => z === 1)).toHaveLength(6);
    expect(provinces.map(zoneOf).filter((z) => z === 3)).toHaveLength(5);
    expect(quoteShipping("Córdoba", DEFAULT_SHIPPING_RATES)).toEqual({ costMinor: 1_084_100, customerMinor: 540_000 });
    expect(quoteShipping("Córdoba", { ...DEFAULT_SHIPPING_RATES, zone1Minor: 1_000_000 }).customerMinor).toBe(500_000);
  });

  it("exige teléfono y domicilio, y avisa si el total que vio no coincide", async () => {
    await expect(createInquiry(db, body({ contactPhone: undefined }), owner)).rejects.toMatchObject({ info: { code: "invalid_input", details: [{ path: "contactPhone" }] } });
    await expect(createInquiry(db, body({ delivery: { method: "correo", province: "Córdoba", locality: "Córdoba", postalCode: "5000" } }), owner)).rejects.toMatchObject({ info: { code: "invalid_input" } });
    const { inquiry } = await createInquiry(db, body(), owner);
    await expect(createInquiry(db, body({ expectedTotalMinor: inquiry.subtotalMinor }), owner)).rejects.toMatchObject({ info: { code: "price_changed" } });
    await expect(createInquiry(db, body({ expectedTotalMinor: inquiry.subtotalMinor + 540_000 }), owner)).resolves.toBeTruthy();
  });

  it("el importe a cobrar incluye el envío, Mercado Pago lo confirma exacto y no se reescribe si cambia la tarifa", async () => {
    const { inquiry } = await createInquiry(db, body(), owner);
    const agreed = await openStockTransfer(db, inquiry.reference, Date.now(), true);
    expect(agreed).toBe(inquiry.subtotalMinor + 540_000);
    await saveShippingRates(db, { zone1Minor: 2_000_000, zone2Minor: 2_000_000, zone3Minor: 2_000_000 }, "admin@example.test");
    expect((await getShippingRates(db)).rates.zone1Minor).toBe(2_000_000);
    expect(await openStockTransfer(db, inquiry.reference)).toBe(agreed);
    const pay = (id: string, amountMinor: number) => applyWalletPayment(db, { id, status: "processed", detail: "accredited", reference: inquiry.reference, type: "account_money", currency: "ARS", live: true, amountMinor, refunded: false, approvedAt: Date.now() });
    expect(await pay("ORDSINENVIO", inquiry.subtotalMinor)).toBe("revisar");
    expect(await pay("ORDCONENVIO", agreed!)).toBe("confirmado");
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiry.reference));
    expect(track).toMatchObject({ agreedMinor: agreed, shippingCostMinor: 540_000 });
    const { rows } = await profitReport(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ revenueMinor: agreed, collectedMinor: agreed, outstandingMinor: 0 });
  });
});
