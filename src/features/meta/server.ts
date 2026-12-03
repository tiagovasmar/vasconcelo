import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, lte, notLike, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { inquiryLines, inquirySales, metaConversionEvents, metaOrderAttributions, orderPayments, orderTracks, sales } from "@/db/schema";
import { readMetaConfig } from "./config";
import { META_BROWSER_COOKIE, META_BROWSER_PATTERN, META_CONSENT_COOKIE } from "./model";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export function metaCookies(req: Request) {
  const map = new Map((req.headers.get("cookie") ?? "").split(";").flatMap((v) => { const i = v.indexOf("="); if (i < 0) return []; try { return [[v.slice(0, i).trim(), decodeURIComponent(v.slice(i + 1))]]; } catch { return []; } }));
  const browserId = map.get(META_BROWSER_COOKIE);
  return { consent: map.get(META_CONSENT_COOKIE) === "granted" && req.headers.get("sec-gpc") !== "1" && req.headers.get("dnt") !== "1", browserId: browserId && META_BROWSER_PATTERN.test(browserId) ? browserId : null,
    fbp: /^fb\.\d\.\d{10,13}\.\d{1,30}$/.test(map.get("_fbp") ?? "") ? map.get("_fbp")! : null,
    fbc: /^fb\.\d\.\d{10,13}\.[A-Za-z0-9_-]{1,1000}$/.test(map.get("_fbc") ?? "") ? map.get("_fbc")! : null };
}

export async function captureMetaAttribution(db: Db, inquiryId: string, req: Request, now = Date.now()) {
  const cookies = metaCookies(req);
  if (!cookies.consent || !cookies.browserId) return;
  const { config } = await readMetaConfig(db);
  if (!config.enabled) return;
  await db.insert(metaOrderAttributions).values({ inquiryId, browserId: cookies.browserId, pixelId: config.pixelId, fbp: cookies.fbp, fbc: cookies.fbc, userAgent: (req.headers.get("user-agent") ?? "").slice(0, 500), consentedAt: now }).onConflictDoNothing();
}

export async function revokeMetaAttribution(db: Db, req: Request, now = Date.now()) {
  const { browserId } = metaCookies(req);
  if (!browserId) return;
  await db.update(metaOrderAttributions).set({ revokedAt: now, fbp: null, fbc: null, userAgent: "" }).where(and(eq(metaOrderAttributions.browserId, browserId), isNull(metaOrderAttributions.revokedAt)));
}

/** Dentro de la misma transacción del cobro/venta. El importe es acordado/vendido, sin señas ni excedentes. */
export async function queueMetaPurchase(tx: Tx, inquiryId: string, amountMinor: number, currency: "ARS" | "USD", occurredAt: number, now: number) {
  if (amountMinor <= 0) return;
  const [attribution] = await tx.select().from(metaOrderAttributions).where(eq(metaOrderAttributions.inquiryId, inquiryId));
  if (!attribution || attribution.revokedAt !== null) return;
  const { config } = await readMetaConfig(tx);
  if (!config.enabled || config.pixelId !== attribution.pixelId) return;
  const lines = await tx.select({ id: inquiryLines.productId }).from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId));
  const values = { pixelId: config.pixelId, currency, valueMinor: amountMinor, productIdsJson: JSON.stringify([...new Set(lines.map((l) => l.id))]), occurredAt };
  await tx.insert(metaConversionEvents).values({ eventId: `purchase:${inquiryId}`, inquiryId, ...values, createdAt: now }).onConflictDoUpdate({ target: metaConversionEvents.eventId, set: { ...values, status: "pending", nextAttemptAt: 0, lastError: null }, setWhere: sql`${metaConversionEvents.status} <> 'sent'` });
}

export function listMetaConversions(db: Db) { return db.select().from(metaConversionEvents).orderBy(desc(metaConversionEvents.createdAt)).limit(30); }

/** Un bloqueo por evento serializa envíos; event_id estable permite reintentar una respuesta de red perdida sin duplicar en Meta. */
export async function flushMetaConversions(db: Db, options: { limit?: number; now?: number; send?: typeof fetch } = {}) {
  const token = process.env.META_CONVERSIONS_ACCESS_TOKEN?.trim();
  if (!token) return { sent: 0, pendingToken: true };
  const { config } = await readMetaConfig(db);
  if (!config.enabled) return { sent: 0, disabled: true };
  const now = options.now ?? Date.now();
  const rows = await db.select({ id: metaConversionEvents.eventId }).from(metaConversionEvents).where(and(inArray(metaConversionEvents.status, ["pending", "failed"]), lte(metaConversionEvents.nextAttemptAt, now))).orderBy(metaConversionEvents.createdAt).limit(Math.min(options.limit ?? 3, 10));
  let sent = 0;
  for (const row of rows) {
    const didSend = await db.transaction(async (tx) => {
      await lockKey(tx, `meta-event:${row.id}`);
      const [event] = await tx.select().from(metaConversionEvents).where(eq(metaConversionEvents.eventId, row.id));
      if (!event || !["pending", "failed"].includes(event.status) || event.nextAttemptAt > now) return false;
      const [attribution] = await tx.select().from(metaOrderAttributions).where(eq(metaOrderAttributions.inquiryId, event.inquiryId));
      const { config: current } = await readMetaConfig(tx);
      if (!current.enabled || current.pixelId !== event.pixelId) return false;
      if (!attribution || attribution.revokedAt !== null || now - event.occurredAt > 7 * 86_400_000 || event.occurredAt > now + 60_000) {
        await tx.update(metaConversionEvents).set({ status: "skipped", lastError: "Consentimiento retirado o fecha fuera de la ventana de Meta." }).where(eq(metaConversionEvents.eventId, row.id)); return false;
      }
      const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, event.inquiryId));
      const [sale] = await tx.select({ id: sales.id }).from(inquirySales).innerJoin(sales, eq(sales.id, inquirySales.saleId))
        .where(and(eq(inquirySales.inquiryId, event.inquiryId), eq(inquirySales.active, true), eq(sales.status, "registrada"), notLike(sales.idempotencyKey, "comprobante-%"))).limit(1);
      const [paid] = await tx.select({ total: sql<string>`coalesce(sum(${orderPayments.amountMinor}), 0)` }).from(orderPayments).where(and(eq(orderPayments.inquiryId, event.inquiryId), eq(orderPayments.status, "confirmado")));
      if (track?.cancelledAt || (!sale && (!track?.agreedMinor || Number(paid.total) < track.agreedMinor))) {
        await tx.update(metaConversionEvents).set({ status: "skipped", lastError: "El pedido se canceló o ya no tiene el cobro completo confirmado." }).where(eq(metaConversionEvents.eventId, row.id)); return false;
      }
      const payload = { data: [{ event_name: "Purchase", event_time: Math.floor(event.occurredAt / 1000), event_id: event.eventId, action_source: "system_generated", user_data: { external_id: [hash(attribution.browserId)], ...(attribution.fbp ? { fbp: attribution.fbp } : {}), ...(attribution.fbc ? { fbc: attribution.fbc } : {}), ...(attribution.userAgent ? { client_user_agent: attribution.userAgent } : {}) }, custom_data: { currency: event.currency, value: event.valueMinor / 100, content_ids: JSON.parse(event.productIdsJson), content_type: "product", order_id: hash(event.inquiryId) } }], ...(process.env.META_TEST_EVENT_CODE?.trim() ? { test_event_code: process.env.META_TEST_EVENT_CODE.trim() } : {}) };
      let error = "No se pudo confirmar la recepción. Se reintentará con el mismo ID.";
      try {
        const response = await (options.send ?? fetch)(`https://graph.facebook.com/v25.0/${event.pixelId}/events`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(5000) });
        const body = await response.json().catch(() => ({})) as { events_received?: number; error?: { code?: number } };
        if (response.ok && body.events_received === 1) {
          await tx.update(metaConversionEvents).set({ status: "sent", sentAt: now, attempts: event.attempts + 1, lastError: null }).where(eq(metaConversionEvents.eventId, row.id)); return true;
        }
        error = `Meta rechazó el evento: HTTP ${response.status}${typeof body.error?.code === "number" ? ` · código ${body.error.code}` : ""}. Revisá el ID y el token.`;
      } catch { /* No guardar la respuesta completa ni credenciales en logs. */ }
      await tx.update(metaConversionEvents).set({ status: "failed", attempts: event.attempts + 1, nextAttemptAt: now + Math.min(60 * 60_000, 60_000 * 2 ** Math.min(event.attempts, 6)), lastError: error }).where(eq(metaConversionEvents.eventId, row.id));
      return false;
    });
    if (didSend) sent++;
  }
  return { sent };
}

export async function flushMetaQuietly(db: Db) { try { return await flushMetaConversions(db, { limit: 1 }); } catch { return { sent: 0 }; } }
