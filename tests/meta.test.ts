import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { metaConversionEvents, metaOrderAttributions, orderTracks } from "@/db/schema";
import { openTestDb } from "./helpers/pg";
import { readMetaConfig, saveMetaConfig } from "@/features/meta/config";
import { captureMetaAttribution, flushMetaConversions, metaCookies, revokeMetaAttribution } from "@/features/meta/server";
import { publicMetaLocation, publicMetaPath, safeMetaSearch } from "@/features/meta/model";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { confirmPayment, voidPayment } from "@/features/pedidos/pagos";
import { catalog } from "@/content/catalog";

const now = Date.UTC(2026, 10, 29, 15);
const actor = { id: "owner", email: "owner@example.com" };
const pixel = "123456789012345";
const browser = "6b6bb038-fb95-4d3c-9acc-97ae777ec9df";
let db: Db; let n = 0;
const key = () => `meta-test-${String(++n).padStart(20, "0")}`;
const request = (consent = true, extra: Record<string, string> = {}) => new Request("https://example.com/api/inquiries", { headers: { cookie: `vas-meta-consent=${consent ? "granted" : "denied"}; vas-meta-browser=${browser}; _fbp=fb.1.1795964400000.12345; _fbc=fb.1.1795964400000.AdClick123`, "user-agent": "Test browser", ...extra } });
async function setup() {
  await saveMetaConfig(db, { config: { enabled: true, pixelId: pixel }, expectedVersion: 0 }, actor.email, now);
  const product = catalog.products.find((p) => !p.retired && !p.addonOnly)!;
  return (await createManualWholesaleOrder(db, { contactName: "Cliente privado", contactPhone: "+541112345678", amountUsdMinor: 10000, rateMinor: 150000, lines: [{ productId: product.id, quantity: 1 }], note: null, idempotencyKey: key() }, actor, now)).reference;
}
const pay = (id: string, amount: number, kind = "saldo", idempotencyKey = key()) => confirmPayment(db, id, { currency: "USD", amountMinor: amount, kind, method: "transferencia", paidAt: now, idempotencyKey }, actor, now);
const success = () => vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ events_received: 1 }), { status: 200 }));
beforeEach(async () => { db = await openTestDb({ max: 4 }); n = 0; });
afterEach(() => vi.unstubAllEnvs());

describe("Meta Ads y conversiones confirmadas", () => {
  it("arranca apagado, valida el ID y protege cambios concurrentes", async () => {
    expect((await readMetaConfig(db)).config).toEqual({ enabled: false, pixelId: "" });
    await expect(saveMetaConfig(db, { config: { enabled: true, pixelId: "" }, expectedVersion: 0 }, actor.email)).rejects.toMatchObject({ code: "invalid_input" });
    await saveMetaConfig(db, { config: { enabled: true, pixelId: pixel }, expectedVersion: 0 }, actor.email, now);
    await expect(saveMetaConfig(db, { config: { enabled: false, pixelId: pixel }, expectedVersion: 0 }, actor.email)).rejects.toMatchObject({ code: "stale" });
  });
  it("requiere consentimiento y respeta GPC/DNT sin guardar datos personales del cliente", async () => {
    const id = await setup();
    await captureMetaAttribution(db, id, request(false), now);
    await captureMetaAttribution(db, id, request(true, { "sec-gpc": "1" }), now);
    await captureMetaAttribution(db, id, request(true, { dnt: "1" }), now);
    expect(await db.select().from(metaOrderAttributions)).toHaveLength(0);
    await captureMetaAttribution(db, id, request(), now);
    const rows = await db.select().from(metaOrderAttributions);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/Cliente privado|541112345678|owner@example/);
    expect(metaCookies(new Request("https://example.com", { headers: { cookie: "vas-meta-browser=%E0%A4%A" } })).browserId).toBeNull();
  });
  it("no registra señas como Purchase y completa una sola conversión con importe USD, sin contar excedentes", async () => {
    const id = await setup(); await captureMetaAttribution(db, id, request(), now);
    await pay(id, 1000, "sena");
    expect(await db.select().from(metaConversionEvents)).toHaveLength(0);
    const op = key();
    await pay(id, 9000, "saldo", op); await pay(id, 9000, "saldo", op); await pay(id, 500, "otro");
    const rows = await db.select().from(metaConversionEvents);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ currency: "USD", valueMinor: 10000, status: "pending", eventId: `purchase:${id}` });
    vi.stubEnv("META_CONVERSIONS_ACCESS_TOKEN", "server-secret");
    const send = success();
    expect(await flushMetaConversions(db, { now, send })).toEqual({ sent: 1 });
    const [url, init] = send.mock.calls[0];
    expect(String(url)).not.toContain("server-secret");
    const payload = JSON.parse(String(init!.body));
    expect(payload.data[0]).toMatchObject({ event_name: "Purchase", event_id: `purchase:${id}`, action_source: "system_generated", custom_data: { value: 100, currency: "USD" } });
    expect(payload.data[0].user_data.external_id[0]).toMatch(/^[a-f0-9]{64}$/);
    expect(String(init!.body)).not.toMatch(/Cliente privado|541112345678|owner@example/);
    await flushMetaConversions(db, { now, send }); expect(send).toHaveBeenCalledTimes(1);
  });
  it("una caída de Meta conserva la compra, no expone el token y reintenta con el mismo ID", async () => {
    const id = await setup(); await captureMetaAttribution(db, id, request(), now); await pay(id, 10000);
    const noToken = success();
    expect(await flushMetaConversions(db, { now, send: noToken })).toMatchObject({ pendingToken: true }); expect(noToken).not.toHaveBeenCalled();
    vi.stubEnv("META_CONVERSIONS_ACCESS_TOKEN", "server-secret");
    const failed = vi.fn<typeof fetch>().mockRejectedValue(new Error("server-secret"));
    await flushMetaConversions(db, { now, send: failed });
    const [row] = await db.select().from(metaConversionEvents);
    expect(row.status).toBe("failed"); expect(row.lastError).not.toContain("server-secret");
    const send = success();
    await flushMetaConversions(db, { now: now + 60_000, send });
    expect(JSON.parse(String(send.mock.calls[0][1]!.body)).data[0].event_id).toBe(row.eventId);
    expect((await db.select().from(metaConversionEvents))[0].attempts).toBe(2);
  });
  it("retirar permiso bloquea pendientes y borra identificadores publicitarios almacenados", async () => {
    const id = await setup(); await captureMetaAttribution(db, id, request(), now); await pay(id, 10000);
    await revokeMetaAttribution(db, request(false), now);
    expect((await db.select().from(metaOrderAttributions))[0]).toMatchObject({ revokedAt: now, fbp: null, fbc: null, userAgent: "" });
    vi.stubEnv("META_CONVERSIONS_ACCESS_TOKEN", "server-secret"); const send = success();
    await flushMetaConversions(db, { now, send }); expect(send).not.toHaveBeenCalled();
    expect((await db.select().from(metaConversionEvents))[0].status).toBe("skipped");
  });
  it("no envía compras canceladas, pagos anulados ni eventos demasiado antiguos", async () => {
    const id = await setup(); await captureMetaAttribution(db, id, request(), now);
    const payment = await pay(id, 10000);
    await voidPayment(db, payment.payment.id, { reason: "Pago ingresado por error" }, actor, now);
    vi.stubEnv("META_CONVERSIONS_ACCESS_TOKEN", "server-secret"); const send = success();
    await flushMetaConversions(db, { now, send }); expect(send).not.toHaveBeenCalled();
    await db.update(metaConversionEvents).set({ status: "pending", occurredAt: now - 8 * 86_400_000 }).where(eq(metaConversionEvents.inquiryId, id));
    await flushMetaConversions(db, { now, send }); expect(send).not.toHaveBeenCalled();
    await db.update(metaConversionEvents).set({ status: "pending", occurredAt: now }).where(eq(metaConversionEvents.inquiryId, id));
    await db.update(orderTracks).set({ cancelledAt: now }).where(eq(orderTracks.inquiryId, id));
    await flushMetaConversions(db, { now, send }); expect(send).not.toHaveBeenCalled();
  });
  it("excluye panel, cuentas y referencias privadas; filtra búsquedas con contacto", () => {
    expect(publicMetaPath("/productos/caja")).toBe(true); expect(publicMetaPath("/carrito")).toBe(true);
    for (const path of ["/admin", "/admin/productos", "/cuenta", "/carrito/consulta/TT-PRIVATE", "/pedidos/TT-PRIVATE"]) expect(publicMetaPath(path)).toBe(false);
    expect(safeMetaSearch("151 Hope")).toBe("151 Hope"); expect(safeMetaSearch("ana@example.com")).toBeNull(); expect(safeMetaSearch("1155555555")).toBeNull();
    expect(publicMetaLocation("/sellados", "q=ana%40example.com")).toBe(false);
    expect(publicMetaLocation("/", "access_token=private")).toBe(false);
    expect(publicMetaLocation("/", "fbclid=AdClick123&utm_source=facebook")).toBe(true);
  });
});
