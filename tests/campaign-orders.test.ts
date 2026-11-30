import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openTestDb, type TestDb } from "./helpers/pg";
import { inquiries, inquiryLines, promotionUses, saleLines, user } from "@/db/schema";
import { createWholesaleRequest, reviewWholesaleRequest } from "@/features/wholesale/service";
import { createWholesaleOrder, quoteWholesalePromotions, publishTiers, saveRules, saveTier } from "@/features/mayorista/precios";
import { setManualRate, setMode } from "@/features/fx/service";
import { saveCampaign, listCampaigns, archiveCampaign } from "@/features/promos/campaign-service";
import { createInquiry, hashToken, InquiryError } from "@/features/inquiries/service";
import { registerSale } from "@/features/sales/service";
import { COMBO_OFF } from "@/features/promos/combo";
import type { EffectiveRate } from "@/features/fx/convert";

const actor = { id: "admin-1", email: "owner@example.com" };
const FX: EffectiveRate = { status: "manual", mode: "manual", rate10k: 15_000_000, asOf: 1, providerUpdatedAt: null, source: "prueba", warn: false };
const config = { name: "Cupón de prueba", code: "TEST10", enabled: true, discountType: "percentage", value: 10 };
const body = (key: string, extra: Record<string, unknown> = {}) => ({ items: [{ productId: "storm-sobre", quantity: 2 }], delivery: { method: "retiro" }, payment: "efectivo", contactName: "Ana Pérez", idempotencyKey: `campaign-test-${key.padStart(8, "0")}`, couponCode: "TEST10", ...extra });
const ctx = { sessionTokenHash: hashToken("campaign-owner"), fx: FX, combo: COMBO_OFF };
let db: TestDb;
beforeEach(async () => { db = await openTestDb({ max: 6 }); });

describe("cupones guardados con PostgreSQL real", () => {
  it("mayorista usa su canal, mantiene precio bruto y neto, y no pierde el descuento al reintentar", async () => {
    const now = new Date();
    await db.insert(user).values({ id: "buyer", name: "Ana Mayor", email: "ana@example.com", emailVerified: true, createdAt: now, updatedAt: now });
    await setManualRate(db, 1500, actor, "prueba"); await setMode(db, "manual", actor);
    await saveTier(db, { productId: "storm-sobre", minQty: 10, unitPriceUsdMinor: 1000 }, actor);
    await publishTiers(db, "storm-sobre", actor);
    await saveRules(db, { minUnits: 10, minAmountMinor: null, combine: "producto", delayText: "Prueba", delayFrom: "confirmación", refundPeriod: "Prueba", cancellationPolicy: "Prueba", open: true }, actor);
    const { request } = await createWholesaleRequest(db, "buyer", { businessName: "Negocio prueba", locality: "Haedo", province: "Buenos Aires" });
    await reviewWholesaleRequest(db, request.reference, "aprobada", actor.email);
    const promo = await saveCampaign(db, { expectedVersion: 0, config: { ...config, channel: "mayorista" } }, actor);
    const input = { lines: [{ productId: "storm-sobre", quantity: 10 }], contactName: "Ana Mayor", couponCode: "TEST10", idempotencyKey: "campaign-wholesale-001" };
    const preview = await quoteWholesalePromotions(db, "buyer", input);
    expect(preview).toMatchObject({ totalArsMinor: 13500000, subtotalArsMinor: 15000000, totalUsdMinor: 9000, couponError: null });
    const created = await createWholesaleOrder(db, "buyer", { ...input, expectedTotalMinor: preview.totalArsMinor });
    const [saved] = await db.select().from(inquiries).where(eq(inquiries.id, created.reference));
    expect(saved).toMatchObject({ subtotalMinor: 15000000, promotionDiscountMinor: 1500000 });
    expect((await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, saved.id)))[0].promotionDiscountMinor).toBe(1500000);
    await archiveCampaign(db, { id: promo.id, expectedVersion: promo.version }, actor);
    expect(await createWholesaleOrder(db, "buyer", input)).toMatchObject({ reference: saved.id, replayed: true, quote: { totalArsMinor: 13500000 } });
    expect(await db.select().from(promotionUses)).toHaveLength(1);
  });
  it("guarda el total y cada línea, conserva el mensaje y convierte en venta sin descontar dos veces", async () => {
    await saveCampaign(db, { expectedVersion: 0, config }, actor);
    const { inquiry } = await createInquiry(db, body("sale"), ctx);
    expect(inquiry.promotionDiscountMinor).toBe(190000);
    expect(inquiry.message).toContain("*Total: $ 17.100*");
    const lines = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiry.reference));
    expect(lines[0].promotionDiscountMinor).toBe(190000);
    const { sale } = await registerSale(db, { items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, discountMinor: l.promotionDiscountMinor })), paymentMethod: "efectivo", inquiryId: inquiry.reference, idempotencyKey: "campaign-sale-000001" }, actor, { fx: FX });
    expect(sale.totalMinor).toBe(1710000);
    const [line] = await db.select().from(saleLines).where(eq(saleLines.saleId, sale.id));
    expect(line.discountKind).toBe("promocion");
    expect(await db.select().from(promotionUses)).toHaveLength(1);
  });
  it("un reintento después de archivar devuelve el mismo snapshot y consume un solo uso", async () => {
    const saved = await saveCampaign(db, { expectedVersion: 0, config }, actor);
    const first = await createInquiry(db, body("replay"), ctx);
    await archiveCampaign(db, { id: saved.id, expectedVersion: saved.version }, actor);
    const replay = await createInquiry(db, body("replay"), ctx);
    expect(replay.replayed).toBe(true);
    expect(replay.inquiry).toEqual(first.inquiry);
    expect(await db.select().from(promotionUses)).toHaveLength(1);
    expect(await listCampaigns(db)).toHaveLength(0);
    await expect(createInquiry(db, body("other"), ctx)).rejects.toBeInstanceOf(InquiryError);
  });
  it("un único uso no puede consumirse dos veces entre pedidos concurrentes", async () => {
    await saveCampaign(db, { expectedVersion: 0, config: { ...config, maxUses: 1 } }, actor);
    const results = await Promise.allSettled([createInquiry(db, body("one"), ctx), createInquiry(db, body("two"), ctx)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.select().from(promotionUses)).toHaveLength(1);
    expect(await db.select().from(inquiries)).toHaveLength(1);
  });
  it("rechaza códigos duplicados, cambios simultáneos y el total esperado incorrecto", async () => {
    const saved = await saveCampaign(db, { expectedVersion: 0, config }, actor);
    await expect(saveCampaign(db, { expectedVersion: 0, config: { ...config, code: " test10 " } }, actor)).rejects.toMatchObject({ code: "duplicate" });
    await expect(saveCampaign(db, { id: saved.id, expectedVersion: 0, config }, actor)).rejects.toMatchObject({ code: "stale" });
    await expect(createInquiry(db, body("wrong", { expectedTotalMinor: 1, promotionDiscountMinor: 99999999 }), ctx)).rejects.toMatchObject({ info: { code: "price_changed" } });
    expect(await db.select().from(inquiries)).toHaveLength(0);
    expect(await db.select().from(promotionUses)).toHaveLength(0);
  });
});
