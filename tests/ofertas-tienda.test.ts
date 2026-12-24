import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { demoCatalog } from "@/content/catalog";
import { adminSettings, inquiryLines, orderPayments, productAudit } from "@/db/schema";
import { listAllProducts, listProducts } from "@/features/catalog/data";
import { applyStoreOffers, STORE_OFFERS_KEY, storeToday, type StoreOffers } from "@/features/catalog/ofertas-tienda";
import { loadOverrides, saveProductChange } from "@/features/catalog/overrides";
import { loadPageData } from "@/features/catalog/page-data";
import { setManualRate, setMode } from "@/features/fx/service";
import { evaluateCart } from "@/features/inquiries/pricing";
import { createInquiry, hashToken } from "@/features/inquiries/service";
import { catalogSource } from "@/features/marketing/fuentes";
import { activeStoreOffers, applyOffersToStore, removeStoreOffer } from "@/features/marketing/ofertas-tienda";
import { publishTiers, saveTier, wholesaleCatalog } from "@/features/mayorista/precios";
import { settleWalletPayment } from "@/features/pedidos/pago-mercadopago";
import { openStockTransfer } from "@/features/pedidos/service";
import { buildAddonCatalog } from "@/features/promos/adicionales";
import { saveCampaign } from "@/features/promos/campaign-service";
import { currentRate } from "@/features/fx/service";
import type { ComboConfig } from "@/features/promos/combo";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Ofertas que se cobran en la tienda: precio, vencimiento, sin acumulación, mayorista intacto y cobro exacto con Mercado Pago (API ficticia, sin pagos reales). */
const actor = { id: "admin-1", email: "dueno@example.com" };
const COMBO: ComboConfig = { enabled: true, boxIds: ["storm-caja"], boosterIds: ["storm-sobre"] };
const DAY = 86_400_000;
const inDays = (n: number) => storeToday(Date.now() + n * DAY);
let db: TestDb;
let n = 0;
const find = async (id: string) => (await listAllProducts(undefined, db)).find((p) => p.id === id)!;
const offer = (productId: string, mode: "pct" | "usd" | "ars", value: number, until = inDays(3)) => applyOffersToStore(db, { until, offers: [{ productId, mode, value }] }, actor);
const buy = (items: Array<{ productId: string; quantity: number; expectedPriceMinor?: number }>, over: Record<string, unknown> = {}) =>
  createInquiry(db, { items, delivery: { method: "retiro" }, payment: "transferencia", contactName: "Inés Muñoz", idempotencyKey: `oferta-tienda-${String(++n).padStart(8, "0")}`, ...over }, { sessionTokenHash: hashToken("sesion-oferta"), combo: COMBO });
const expire = async () => {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, STORE_OFFERS_KEY));
  const all = JSON.parse(row.value) as StoreOffers;
  for (const o of Object.values(all)) o.until = inDays(-1);
  await db.update(adminSettings).set({ value: JSON.stringify(all) }).where(eq(adminSettings.key, STORE_OFFERS_KEY));
};

beforeEach(async () => {
  db = await openTestDb({ max: 6 });
  await setManualRate(db, 1500, actor, "prueba");
  await setMode(db, "manual", actor);
  await saveProductChange(db, demoCatalog.products, "storm-caja", { priceUsdMinor: 15500, stock: 5, expectedVersion: 0 }, actor);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("precio y vencimiento", () => {
  it("cobra el precio de oferta, guarda el del catálogo para tachar y no cambia el producto", async () => {
    await offer("storm-caja", "pct", 15);
    const p = await find("storm-caja");
    expect(p).toMatchObject({ priceUsdMinor: 13100, priceMinor: 19_650_000, offer: { previousUsdMinor: 15500, previousMinor: 23_250_000, pct: 15, until: inDays(3) } });
    expect((await listProducts(db)).find((x) => x.id === "storm-caja")?.priceMinor).toBe(19_650_000);
    expect((await loadPageData(db)).storeOffers["storm-caja"]).toMatchObject({ currency: "usd", priceMinor: 13100 });
    expect((await loadOverrides(db)).get("storm-caja")!.priceUsdMinor).toBe(15500);
    expect(await db.select().from(productAudit).where(eq(productAudit.field, "store_offer"))).toMatchObject([{ productId: "storm-caja", oldValue: "null", userEmail: actor.email }]);
    // Las historias siguen partiendo del catálogo: si no, el descuento se aplicaría dos veces.
    expect((await catalogSource.list(db, await currentRate(db), ["storm-caja"]))[0]).toMatchObject({ priceUsdMinor: 15500, priceArsMinor: 23_250_000 });
  });

  it("rige todo el último día en Buenos Aires y a la medianoche vuelve sola", async () => {
    await offer("storm-caja", "usd", 13100, "2099-12-31");
    const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, STORE_OFFERS_KEY));
    const offers = JSON.parse(row.value) as StoreOffers;
    const base = { ...(await find("storm-caja")), offer: undefined, priceUsdMinor: 15500, priceMinor: 23_250_000 };
    const at = (iso: string) => applyStoreOffers([base], offers, 15_000_000, Date.parse(iso))[0].priceMinor;
    expect(at("2099-12-31T23:59:59-03:00")).toBe(19_650_000);
    expect(at("2100-01-01T00:00:00-03:00")).toBe(23_250_000);
  });

  it("vencida: se cobra el normal, sale de la lista y un carrito viejo tiene que aceptar el cambio; el pedido hecho conserva su importe", async () => {
    await offer("storm-caja", "usd", 13100);
    const { inquiry } = await buy([{ productId: "storm-caja", quantity: 1, expectedPriceMinor: 19_650_000 }]);
    await expire();
    expect((await find("storm-caja")).offer).toBeUndefined();
    expect(await activeStoreOffers(db)).toEqual([]);
    await expect(buy([{ productId: "storm-caja", quantity: 1, expectedPriceMinor: 19_650_000 }])).rejects.toMatchObject({ info: { code: "price_changed" } });
    const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiry.reference));
    expect(line).toMatchObject({ unitPriceMinor: 19_650_000, unitPriceUsdMinor: 13100 });
  });

  it("no aplica si el catálogo baja al mismo precio o menos, y quitarla devuelve el normal", async () => {
    await offer("storm-caja", "usd", 13100);
    const v = (await loadOverrides(db)).get("storm-caja")!.updatedAt;
    await saveProductChange(db, demoCatalog.products, "storm-caja", { priceUsdMinor: 12000, expectedVersion: v }, actor);
    expect(await find("storm-caja")).toMatchObject({ priceUsdMinor: 12000 });
    expect(await activeStoreOffers(db)).toMatchObject([{ productId: "storm-caja", applies: false }]);
    expect(await removeStoreOffer(db, { productId: "storm-caja" }, actor)).toEqual([]);
    expect((await find("storm-caja")).priceMinor).toBe(18_000_000);
  });

  it("en pesos queda fija y sin centavos; en dólares sigue a la cotización", async () => {
    await offer("storm-caja", "ars", 20_000_050);
    expect((await find("storm-caja")).priceMinor).toBe(20_000_000);
    await setManualRate(db, 1600, actor, "prueba");
    expect((await find("storm-caja")).priceMinor).toBe(20_000_000);
    await offer("storm-caja", "usd", 13100);
    expect((await find("storm-caja")).priceMinor).toBe(20_960_000);
  });

  it("rechaza fecha pasada o faltante, precio que no baja y productos desconocidos, sin guardar ninguno", async () => {
    await expect(offer("storm-caja", "pct", 10, inDays(-1))).rejects.toMatchObject({ status: 400 });
    await expect(applyOffersToStore(db, { until: null, offers: [{ productId: "storm-caja", mode: "pct", value: 10 }] }, actor)).rejects.toMatchObject({ status: 400 });
    await expect(applyOffersToStore(db, { until: inDays(2), offers: [{ productId: "storm-caja", mode: "pct", value: 10 }, { productId: "storm-sobre", mode: "ars", value: 99_000_000 }] }, actor)).rejects.toMatchObject({ status: 400 });
    await expect(offer("no-existe", "pct", 10)).rejects.toMatchObject({ status: 400 });
    expect(await activeStoreOffers(db)).toEqual([]);
  });
});

describe("no se suma con otros descuentos", () => {
  it("una caja en oferta no habilita el combo y un sobre en oferta no lo recibe", async () => {
    const items = [{ productId: "storm-caja", quantity: 1 }, { productId: "storm-sobre", quantity: 2 }];
    expect(evaluateCart(items.map((i) => ({ ...i, mode: "buy" as const })), await listAllProducts(undefined, db), COMBO).pricing.comboDiscountMinor).toBeGreaterThan(0);
    for (const id of ["storm-caja", "storm-sobre"]) {
      await offer(id, "pct", 10);
      const { inquiry } = await buy(items);
      expect(inquiry.comboDiscountMinor).toBe(0);
      expect(inquiry.subtotalMinor).toBe((await find("storm-caja")).priceMinor! + 2 * (await find("storm-sobre")).priceMinor!);
      const products = await listAllProducts(undefined, db);
      expect(buildAddonCatalog(products, COMBO, products.find((p) => p.id === "storm-caja")!, () => ({ src: null, alt: "" }))!.boosters).toEqual([]);
      await removeStoreOffer(db, { productId: id }, actor);
    }
  });

  it("los cupones y descuentos automáticos solo alcanzan a lo que no está en oferta", async () => {
    await saveCampaign(db, { expectedVersion: 0, config: { name: "Automático", code: "", enabled: true, discountType: "percentage", value: 10 } }, actor);
    await saveCampaign(db, { expectedVersion: 0, config: { name: "Cupón", code: "TEST20", enabled: true, discountType: "percentage", value: 20 } }, actor);
    await offer("storm-caja", "usd", 13100);
    const solo = await buy([{ productId: "storm-caja", quantity: 1 }]);
    expect(solo.inquiry).toMatchObject({ subtotalMinor: 19_650_000, promotionDiscountMinor: 0 });
    await expect(buy([{ productId: "storm-caja", quantity: 1 }], { couponCode: "TEST20" })).rejects.toMatchObject({ info: { message: expect.stringContaining("en oferta") } });
    const mixed = await buy([{ productId: "storm-caja", quantity: 1 }, { productId: "storm-sobre", quantity: 1 }], { couponCode: "TEST20" });
    expect(mixed.inquiry.promotionDiscountMinor).toBe((await find("storm-sobre")).priceMinor! * 0.2);
  });

  it("los precios mayoristas no cambian", async () => {
    await saveTier(db, { productId: "storm-caja", minQty: 3, unitPriceUsdMinor: 14000 }, actor);
    await publishTiers(db, "storm-caja", actor);
    const tiers = async () => (await wholesaleCatalog(db)).rows.find((r) => r.productId === "storm-caja")!.tiers;
    const before = await tiers();
    await offer("storm-caja", "pct", 30);
    expect(await tiers()).toEqual(before);
    expect(before).toMatchObject([{ unitUsdMinor: 14000 }]);
  });
});

it("Mercado Pago confirma por el importe de oferta y no por el del catálogo", async () => {
  vi.stubEnv("ADMIN_EMAIL", actor.email);
  await offer("storm-caja", "usd", 13100);
  const { inquiry } = await buy([{ productId: "storm-caja", quantity: 1 }]);
  const total = (await openStockTransfer(db, inquiry.reference, Date.now(), true))!;
  expect(total).toBe(19_650_000);
  await expire(); // la oferta vence antes de que llegue el aviso: vale el importe del pedido
  const id = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
  const body = (minor: number) => ({ id, type: "online", status: "processed", status_detail: "accredited", external_reference: inquiry.reference, currency: "ARS", total_amount: (minor / 100).toFixed(2), total_paid_amount: (minor / 100).toFixed(2),
    last_updated_date: "2026-12-22T13:00:00.123456789Z", transactions: { payments: [{ id: "PAY01", status: "processed", status_detail: "accredited", payment_method: { id: "account_money", type: "account_money" } }] } });
  const settle = (minor: number) => { vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json(body(minor)))); return settleWalletPayment(db, id, { token: "ficticio", origin: "https://example.org" }); };
  expect(await settle(total)).toBe("confirmado");
  expect(await db.select().from(orderPayments)).toMatchObject([{ amountMinor: total, method: "mercadopago", status: "confirmado" }]);
});
