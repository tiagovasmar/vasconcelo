import type { SavedShipping } from "@/features/inquiries/envio";
import { awaitingWholesaleWhatsapp, WHATSAPP_ORDER_STATUS } from "@/features/mayorista/whatsapp-order-status";
import { resolveWholesaleWhatsappCustomer } from "@/features/customers/service";
import { holdState } from "@/features/importaciones/hold-state";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { importShipmentItems, transitRowsForLines } from "@/features/importaciones/tracking";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import {
  costPurchaseItems, importAllocations, importParcels, inquiryAttributions, wholesaleOrderCosts,
  customerCreditEntries, orderLosses, orderLossLines, inquiries, inquiryLines, lineDeliveries, notificationOutbox, orderEvents, orderIncidents, orderPayments, orderRefunds, orderTracks, paymentReceipts, shipmentItems, shipments,
} from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { noticeForOrder, type NoticeEvent } from "@/features/avisos/outbox";
import { SaleError, type SaleErrorCode } from "@/features/sales/errors";
import { formatARS } from "@/lib/format";
import { returnOrderStock } from "./stock-lines";
import { NO_LOGISTICS, type LogisticsFacts } from "./estado-mayorista";
import { formatUSD, toRate10k, usdToArsMinor } from "@/features/fx/convert";
import {
  amountWithQuotedShipping, firstStage, isShippingStage, nextAction, rank, senaFor, shipmentRank, STAGE_LABEL, stagesFor, summarizePayments, type Stage, type TrackKind,
} from "./etapas";

/**
 * Seguimiento de pedidos sobre las consultas y ventas existentes (no hay un sistema paralelo). Reglas:
 *  - TODA mutación toma el candado `track:<consulta>` y es idempotente (clave de operación o cambio nulo);
 *  - las etapas las carga el dueño con fechas reales: nada avanza por el paso del tiempo;
 *  - un envío agrupado marca como llegados solo los artículos que viajaron en él; el pedido figura «entregado» únicamente con todas sus unidades entregadas;
 *  - las notas internas, los costos y los datos bancarios JAMÁS salen en la vista de la cliente (`CustomerOrderView` no tiene esos campos).
 */
export const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const newId = (prefix: string): string => `${prefix}-${Array.from(randomBytes(8), (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("")}`;
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");

const fail = (status: number, code: SaleErrorCode, message: string, details?: unknown): never => { throw new SaleError(status, code, message, details); };

export const trackLock = (tx: Tx, inquiryId: string) => lockKey(tx, `track:${inquiryId}`);

/* ---------- Apertura del seguimiento ---------- */

type TrackRow = typeof orderTracks.$inferSelect;

const directQuestion = sql<boolean>`exists (select 1 from ${inquiryAttributions} where ${inquiryAttributions.inquiryId} = ${inquiries.id} and ${inquiryAttributions.intent} = 'consulta')`;

export function isWholesaleOrderRequest(inquiry: { source: string; status: string }, track: Pick<TrackRow, "kind" | "stage" | "agreedMinor"> | null, question: boolean) {
  return inquiry.source === "web" && (inquiry.status === "consulta_mayorista" || awaitingWholesaleWhatsapp(inquiry.status)) && !question
    && track?.kind === "mayorista" && track.stage === "solicitud_recibida" && track.agreedMinor === null;
}

async function isWholesaleRequestForTrack(tx: Tx, track: TrackRow) {
  const [inquiry] = await tx.select({ source: inquiries.source, status: inquiries.status, question: directQuestion }).from(inquiries).where(eq(inquiries.id, track.inquiryId));
  return Boolean(inquiry && isWholesaleOrderRequest(inquiry, track, inquiry.question));
}

export async function confirmWholesaleWhatsapp(db: Db, id: string, actor: Actor, now = Date.now()) {
  return db.transaction(async tx => {
    await trackLock(tx, id);
    const [inquiry] = await tx.select().from(inquiries).where(eq(inquiries.id, id));
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, id));
    if (!inquiry || !track) return fail(404, "not_found", "La solicitud no existe.");
    if (track.cancelledAt) return fail(409, "order_rule", "La solicitud fue rechazada.");
    if (inquiry.status === "consulta_mayorista" && isWholesaleOrderRequest(inquiry, track, false)) return { changed: false };
    if (!awaitingWholesaleWhatsapp(inquiry.status) || !isWholesaleOrderRequest(inquiry, track, false)) {
      return fail(409, "order_rule", "La solicitud no está esperando WhatsApp.");
    }
    const customer = inquiry.contactName && inquiry.contactPhone ? await resolveWholesaleWhatsappCustomer(
      tx, inquiry.contactName, inquiry.contactPhone, inquiry.status === WHATSAPP_ORDER_STATUS.primero, actor.email, now,
    ) : null;
    await tx.update(inquiries).set({ status: "consulta_mayorista", customerId: customer?.id ?? inquiry.customerId }).where(eq(inquiries.id, id));
    await tx.update(orderTracks).set({ updatedAt: now }).where(eq(orderTracks.inquiryId, id));
    await tx.insert(orderEvents).values({ inquiryId: id, kind: "system", publicText: "Recibimos tu pedido por WhatsApp. Ahora revisamos disponibilidad e importe.",
      internalText: customer ? "Perfil de cliente vinculado." : "Sin coincidencia de cliente para vincular.", occurredAt: now, createdAt: now, actorEmail: actor.email });
    return { changed: true };
  });
}

export function kindOf(inq: { orderKind: string }, lines: Array<{ fulfillment: string }>): TrackKind {
  if (inq.orderKind === "mayorista") return "mayorista";
  return lines.some((l) => l.fulfillment === "encargo") ? "encargo" : "stock";
}

/** Abre el seguimiento si no existe (idempotente). Hay que haber tomado `trackLock` si se llama dentro de una transacción de escritura concurrente. */
export async function ensureTrack(tx: Tx, inquiryId: string, now: number, opts: { agreedMinor?: number | null; stage?: Stage; text?: string } = {}): Promise<TrackRow> {
  const [existing] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (existing) return existing;
  const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  if (!inq) return fail(404, "not_found", "La consulta no existe.");
  const lines = await tx.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId));
  const kind = kindOf(inq, lines);
  const stage = opts.stage ?? firstStage(kind);
  const [row] = await tx.insert(orderTracks).values({ inquiryId, kind, stage, agreedMinor: opts.agreedMinor ?? null, createdAt: now, updatedAt: now }).onConflictDoNothing().returning();
  if (!row) return (await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId)))[0];
  await tx.insert(orderEvents).values({ inquiryId, kind: "stage", stage, publicText: opts.text ?? STAGE_LABEL[stage], occurredAt: now, createdAt: now, actorEmail: null });
  return row;
}

/** Abre el seguimiento de una consulta desde el panel. */
export async function openTracking(db: Db, inquiryId: string, now = Date.now()): Promise<{ track: TrackRow }> {
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    return { track: await ensureTrack(tx, inquiryId, now) };
  });
}

/**
 * Compra MINORISTA de stock propio pagada por transferencia: al guardar el pedido se abre su seguimiento con el importe que calculó el SERVIDOR
 * (productos con descuentos; el envío se coordina aparte y no entra). Así la persona ve cuánto transferir y sube el comprobante en ese momento o después.
 * No aplica a encargos, mayoristas ni otros medios de pago. No reserva ni descuenta stock y no confirma ningún pago: el comprobante queda en revisión.
 * Idempotente: si el seguimiento ya existe, no lo toca. Devuelve el importe o null si no corresponde.
 */
export async function openStockTransfer(db: Db, inquiryId: string, now = Date.now(), wallet = false): Promise<number | null> {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  if (!inq || inq.orderKind === "mayorista" || inq.paymentPreference !== "transferencia") return null;
  const lines = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId));
  if (lines.length === 0 || lines.some((l) => l.fulfillment !== "stock")) return null;
  const products = inq.subtotalMinor - inq.discountMinor - inq.comboDiscountMinor - (inq.promotionDiscountMinor ?? 0);
  if (!Number.isInteger(products) || products <= 0) return null;
  const { customerShippingMinor: shipping = 0, estimatedShippingMinor: cost = 0 } = JSON.parse(inq.deliveryJson) as SavedShipping;
  const total = products + shipping;
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [existing] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (existing) return existing.agreedMinor;
    await ensureTrack(tx, inquiryId, now, { agreedMinor: total, text: wallet ? "Recibimos tu pedido. Si pagaste con Mercado Pago, el pago se confirma solo cuando se acredita." : "Recibimos tu pedido. Transferí el total y subí el comprobante: revisamos el pago y te confirmamos por WhatsApp." });
    // En una compra de stock el envío ya está DENTRO del importe acordado: acá queda solo para mostrarlo y contarlo como ingreso.
    if (shipping) await tx.update(orderTracks).set({ shippingCostMinor: shipping }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "system", publicText: null, internalText: `Importe tomado de la consulta al crear el pedido (${wallet ? "eligió Mercado Pago · el cobro se confirma solo al acreditarse" : "transferencia"}): ${formatARS(total)}. ${shipping ? `Incluye ${formatARS(shipping)} de envío por correo: la mitad de un costo aproximado de ${formatARS(cost)}.` : "El envío se coordina aparte."}`, occurredAt: now, createdAt: now, actorEmail: null });
    return total;
  });
}

/** Si el cliente ya subió un comprobante que no fue rechazado. */
export async function hasReceipts(db: Db, inquiryId: string): Promise<boolean> {
  const rows = await db.select({ status: paymentReceipts.status }).from(paymentReceipts).where(eq(paymentReceipts.inquiryId, inquiryId));
  return rows.some((r) => r.status !== "rechazado");
}

/* ---------- Progreso por artículo (entregas parciales) ---------- */

export type LineProgress = {
  lost?: number;
  additionId?: string | null;
  lineId: number; productId: string; sku: string; title: string; language: string; quantity: number; fulfillment: string;
  /** Unidades en envíos que todavía no llegaron a Argentina. */
  inTransit: number;
  /** Unidades ya recibidas en Argentina (en artículos de stock: todas). */
  arrived: number;
  delivered: number;
  /** Unidades que todavía no viajaron en ningún envío (solo encargos y mayoristas). */
  notShipped: number;
  /** Unidades listas para entregar ahora (llegadas y todavía no entregadas). */
  deliverable: number;
  shipments: Array<{ id: string; label: string; status: string; quantity: number }>;
};

const SHIPPABLE = (f: string) => f === "encargo" || f === "mayorista";

export async function lineProgress(q: Db | Tx, inquiryId: string): Promise<LineProgress[]> {
  const lines = await q.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId)).orderBy(inquiryLines.id);
  if (!lines.length) return [];
  const ids = lines.map((l) => l.id);
  const [legacy, dl, imports, lostRows, miami] = await Promise.all([
    q.select({ lineId: shipmentItems.lineId, qty: shipmentItems.quantity, id: shipments.id, label: shipments.label, status: shipments.status }).from(shipmentItems).innerJoin(shipments, eq(shipments.id, shipmentItems.shipmentId)).where(inArray(shipmentItems.lineId, ids)),
    q.select({ lineId: lineDeliveries.lineId, qty: sql<number>`sum(${lineDeliveries.quantity})::int` }).from(lineDeliveries).where(inArray(lineDeliveries.lineId, ids)).groupBy(lineDeliveries.lineId),
    importShipmentItems(q, { lineIds: ids }),
    q.select({ lineId: orderLossLines.lineId, quantity: orderLossLines.quantity, arrived: orderLossLines.arrivedQuantity }).from(orderLossLines).innerJoin(orderLosses, eq(orderLosses.id, orderLossLines.lossId)).where(and(inArray(orderLossLines.lineId, ids), sql`${orderLosses.voidedAt} is null`)),
    transitRowsForLines(q, ids),
  ]);
  // Unidades que viajan Japón → Miami (o esperan en Miami) cuentan como en camino hasta que salen en un despacho a Argentina.
  const sh = [...legacy, ...miami, ...imports.flatMap((r) => {
    if (r.status !== "recibido_argentina") return [r];
    return [
      { ...r, qty: r.accepted },
      { ...r, qty: r.pending, status: "pendiente_revision" },
    ].filter((row) => row.qty > 0);
  })];
  return lines.map((l) => {
    const mine = sh.filter((s) => s.lineId === l.id);
    const delivered = dl.find((d) => d.lineId === l.id)?.qty ?? 0;
    const lost = lostRows.filter((r) => r.lineId === l.id).reduce((n, r) => n + r.quantity, 0);
    const lostArrived = lostRows.filter((r) => r.lineId === l.id).reduce((n, r) => n + r.arrived, 0);
    if (!SHIPPABLE(l.fulfillment)) return { lineId: l.id, additionId: l.additionId, productId: l.productId, sku: l.sku, title: l.title, language: l.language, quantity: l.quantity, fulfillment: l.fulfillment, inTransit: 0, arrived: l.quantity, delivered, notShipped: 0, deliverable: l.quantity - delivered, shipments: [] };
    const arrived = Math.min(l.quantity - lost, Math.max(delivered, mine.filter((s) => s.status === "recibido_argentina").reduce((n, s) => n + s.qty, 0) - lostArrived));
    const inTransit = Math.min(Math.max(0, l.quantity - lost - arrived), Math.max(0, mine.filter((s) => s.status !== "recibido_argentina").reduce((n, s) => n + s.qty, 0) - (lost - lostArrived)));
    const shipped = arrived + inTransit;
    return { lineId: l.id, additionId: l.additionId, productId: l.productId, sku: l.sku, title: l.title, language: l.language, quantity: l.quantity, fulfillment: l.fulfillment, lost, inTransit, arrived, delivered, notShipped: Math.max(l.quantity - lost - shipped, 0), deliverable: Math.max(arrived - delivered, 0), shipments: mine.map((s) => ({ id: s.id, label: s.label, status: s.status, quantity: s.qty })) };
  });
}

/* ---------- Pagos del pedido ---------- */

export async function paymentTotals(q: Db | Tx, inquiryId: string): Promise<{ confirmedMinor: number; pendingReceipts: number }> {
  const [p] = await q.select({ n: sql<number>`coalesce(sum(${orderPayments.amountMinor}), 0)::bigint` }).from(orderPayments).where(and(eq(orderPayments.inquiryId, inquiryId), eq(orderPayments.status, "confirmado")));
  const [r] = await q.select({ n: sql<number>`count(*)::int` }).from(paymentReceipts).where(and(eq(paymentReceipts.inquiryId, inquiryId), eq(paymentReceipts.status, "pendiente_revision")));
  const [released] = await q.select({ n: sql<string>`coalesce(sum(${customerCreditEntries.arsMinor}),0)` }).from(customerCreditEntries).where(eq(customerCreditEntries.sourceInquiryId, inquiryId));
  return { confirmedMinor: Number(p.n) - Number(released.n), pendingReceipts: r.n };
}

/* ---------- Cambios de etapa ---------- */

const KEY = z.string().min(16, "Falta la clave de la operación.").max(64).regex(/^[A-Za-z0-9_-]+$/, "La clave de la operación no es válida.");
const DATE = z.number({ error: "Elegí la fecha real del hecho." }).int().positive().max(4_102_444_800_000);
const TEXT = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`).nullish().transform((v) => (v ? v : null));

export const StageInputSchema = z.object({
  stage: z.string().min(1).max(40),
  occurredAt: DATE,
  publicNote: TEXT(300),
  internalNote: TEXT(500),
  /** Permite retroceder una etapa cargada por error (queda registrado como corrección). */
  correction: z.boolean().optional().default(false),
  idempotencyKey: KEY,
});

const NOTICE_FOR_STAGE: Partial<Record<Stage, NoticeEvent>> = { enviado_proveedor: "enviado_proveedor", recibido_argentina: "llegada_argentina", listo_retiro: "listo_retirar", enviado: "despachado", entregado: "entregado" };

function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) return fail(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

/** Verifica las reglas de negocio que impiden contradecir los hechos registrados (pagos, envíos, entregas). */
async function assertStageAllowed(tx: Tx, track: TrackRow, stage: Stage): Promise<void> {
  const kind = track.kind as TrackKind;
  const { confirmedMinor } = await paymentTotals(tx, track.inquiryId);
  const progress = await lineProgress(tx, track.inquiryId);
  const shippable = progress.filter((l) => SHIPPABLE(l.fulfillment));
  if (kind !== "stock" && rank(kind, stage) >= rank(kind, "confirmado_tienda") && track.agreedMinor === null) {
    fail(409, "order_rule", "Primero confirmá el importe acordado del pedido.");
  }
  if (kind !== "stock" && stage === "sena_confirmada") {
    const sena = senaFor(track.agreedMinor, kind, track.agreedUsdMinor);
    if (sena === null || confirmedMinor < sena) fail(409, "order_rule", `La seña (${sena === null ? "sin importe acordado" : formatARS(sena)}) todavía no está confirmada: registrá antes el pago recibido.`);
  }
  if (kind !== "stock" && rank(kind, stage) >= rank(kind, "comprado_proveedor") && rank(kind, track.stage) < rank(kind, "sena_confirmada")) {
    const sena = senaFor(track.agreedMinor, kind, track.agreedUsdMinor);
    if (sena === null || confirmedMinor < sena) fail(409, "order_rule", "No se puede comprar al proveedor sin la seña confirmada.");
  }
  if (isShippingStage(stage) && kind !== "stock") {
    const need = shipmentRank(stage);
    const short = shippable.filter((l) => l.quantity - delivered0(l) > 0).reduce((n, l) => n + Math.max(unitsBelow(l, progress, need), 0), 0);
    if (short > 0) fail(409, "order_rule", `Todavía hay ${short} ${short === 1 ? "unidad" : "unidades"} que no ${short === 1 ? "alcanzó" : "alcanzaron"} esa etapa en un envío. Actualizá el envío agrupado (el pedido avanza solo cuando todas las unidades llegaron a esa etapa) o dejá el pedido en su etapa actual.`);
  }
  if ((stage === "enviado" || stage === "listo_retiro") && kind !== "stock") {
    const allArrived = shippable.every((l) => l.arrived >= l.quantity || l.delivered >= l.quantity);
    if (!allArrived) fail(409, "order_rule", "Hay artículos que todavía no llegaron a Argentina: usá «Entrega parcial» para entregar lo que ya llegó.");
    if (track.agreedMinor !== null && confirmedMinor < track.agreedMinor) fail(409, "order_rule", `Antes del despacho o del retiro tiene que estar confirmado el pago completo (${formatARS(track.agreedMinor)}). Hay confirmado ${formatARS(confirmedMinor)}.`);
  }
  if (stage === "entregado") {
    const open = progress.filter((l) => l.delivered < l.quantity);
    if (open.length) fail(409, "order_rule", `No se puede marcar entregado: faltan entregar ${open.reduce((n, l) => n + (l.quantity - l.delivered), 0)} unidades. Registrá cada entrega (parcial o total) y el pedido figura entregado cuando estén todas.`);
  }
}
const delivered0 = (l: LineProgress) => l.delivered;
/** Unidades del artículo que NO llegaron al menos a la etapa `need` (las ya entregadas cuentan como cumplidas). */
function unitsBelow(l: LineProgress, all: LineProgress[], need: number): number {
  void all;
  const reached = l.shipments.filter((s) => shipmentRank(s.status) >= need).reduce((n, s) => n + s.quantity, 0);
  return l.quantity - Math.max(reached, l.delivered);
}

export async function setStage(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now(), opts: { skipChecks?: boolean } = {}): Promise<{ stage: string; changed: boolean; replayed: boolean }> {
  const input = parseOr400(StageInputSchema, body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const done = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, `stage:${input.idempotencyKey}`));
    if (done.length) { const t = await ensureTrack(tx, inquiryId, now); return { stage: t.stage, changed: false, replayed: true }; }
    const track = await ensureTrack(tx, inquiryId, now);
    const kind = track.kind as TrackKind;
    if (track.cancelledAt) return fail(409, "order_rule", "El pedido está cancelado: no se puede cambiar su etapa.");
    if (!stagesFor(kind).includes(input.stage as Stage)) return fail(400, "invalid_input", "Esa etapa no existe para este tipo de pedido.");
    const stage = input.stage as Stage;
    if (stage === track.stage) return { stage, changed: false, replayed: false };
    const backwards = rank(kind, stage) < rank(kind, track.stage);
    if (backwards && !input.correction) return fail(409, "order_rule", "La etapa es anterior a la actual. Si cargaste una etapa por error, marcá «Corregir».");
    if (!backwards && !opts.skipChecks) await assertStageAllowed(tx, track, stage);
    if (track.stage === "entregado" && !input.correction) return fail(409, "order_rule", "El pedido ya figura entregado.");
    // Llegar a «entregado» también marca la entrega al cliente (si no estaba marcada); retroceder la etapa no la desmarca: eso lo decide el dueño.
    await tx.update(orderTracks).set({ stage, updatedAt: now, ...deliveredMark(track, stage, input.occurredAt, actor) }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "stage", stage, publicText: backwards ? `Corrección: ${STAGE_LABEL[stage]}` : (input.publicNote ? `${STAGE_LABEL[stage]}. ${input.publicNote}` : STAGE_LABEL[stage]), internalText: input.internalNote, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: `stage:${input.idempotencyKey}` });
    const ev = NOTICE_FOR_STAGE[stage];
    if (ev && !backwards) await noticeForOrder(tx, inquiryId, ev, stage, now);
    return { stage, changed: true, replayed: false };
  });
}

const deliveredMark = (track: TrackRow, stage: Stage, at: number, actor: Actor) =>
  stage === "entregado" && track.customerDeliveredAt === null ? { customerDeliveredAt: at, customerDeliveredByEmail: actor.email } : {};

/** Cambia la etapa como consecuencia de un hecho ya registrado por el dueño (llegada de un envío, entrega final): reutiliza las mismas reglas, sin clave propia. */
export async function advanceFromFacts(tx: Tx, inquiryId: string, stage: Stage, occurredAt: number, actor: Actor, now: number, once: string, publicNote?: string): Promise<boolean> {
  const track = await ensureTrack(tx, inquiryId, now);
  const kind = track.kind as TrackKind;
  if (track.cancelledAt || !stagesFor(kind).includes(stage) || rank(kind, stage) <= rank(kind, track.stage)) return false;
  await assertStageAllowed(tx, track, stage);
  await tx.update(orderTracks).set({ stage, updatedAt: now, ...deliveredMark(track, stage, occurredAt, actor) }).where(eq(orderTracks.inquiryId, inquiryId));
  await tx.insert(orderEvents).values({ inquiryId, kind: "stage", stage, publicText: publicNote ? `${STAGE_LABEL[stage]}. ${publicNote}` : STAGE_LABEL[stage], occurredAt, createdAt: now, actorEmail: actor.email, opKey: `stage-auto:${inquiryId}:${stage}:${once}` });
  const ev = NOTICE_FOR_STAGE[stage];
  if (ev) await noticeForOrder(tx, inquiryId, ev, stage, now);
  return true;
}

/* ---------- Importe acordado, notas y cancelación ---------- */

export const AgreedSchema = z.object({
  agreedMinor: z.number({ error: "Escribí el importe acordado." }).int().min(10_000, "El importe acordado debe ser de al menos $100.").max(1_000_000_000_00, "El importe es demasiado alto.").multipleOf(100, "El importe debe estar en pesos enteros."),
  adjustmentReason: z.string().trim().max(300).optional(),
});
const AgreedUsdSchema = z.object({
  agreedUsdMinor: z.number().int().min(1).max(100_000_000),
  rateMinor: z.number().int().positive().max(100_000_000).optional(),
  adjustmentReason: z.string().trim().max(300).optional(),
});

/** Mayorista permite corregir el total con motivo, conservando los pagos y la cotización histórica. */
export async function setAgreedAmount(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now(), approveWholesaleRequest = false): Promise<{ agreedMinor: number; changed: boolean }> {
  const input = parseOr400(z.union([AgreedSchema, AgreedUsdSchema]), body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const track = await ensureTrack(tx, inquiryId, now);
    let agreedMinor: number;
    let agreedUsdMinor: number | null = null;
    let replacementRate: number | null = null;
    if ("agreedUsdMinor" in input) {
      if (track.kind !== "mayorista") return fail(409, "order_rule", "Este pedido se acuerda en pesos.");
      const [order] = await tx.select({ rate: inquiries.fxRate10k, source: inquiries.source }).from(inquiries).where(eq(inquiries.id, inquiryId));
      if (input.rateMinor !== undefined && order?.source !== "manual") return fail(409, "order_rule", "El pedido del catálogo conserva su cotización original.");
      const rate = input.rateMinor === undefined ? order?.rate : toRate10k(input.rateMinor / 100);
      if (rate && rate !== order?.rate) replacementRate = rate;
      const converted = rate ? usdToArsMinor(input.agreedUsdMinor, rate) : null;
      if (converted === null) return fail(409, "order_rule", "El pedido no tiene una cotización guardada. Cargá el importe acordado en pesos.");
      ({ agreedMinor } = parseOr400(AgreedSchema, { agreedMinor: converted }));
      agreedUsdMinor = input.agreedUsdMinor;
    } else {
      agreedMinor = input.agreedMinor;
    }
    if (track.kind === "mayorista" && track.stage === "solicitud_recibida") {
      const [order] = await tx.select({ status: inquiries.status }).from(inquiries).where(eq(inquiries.id, inquiryId));
      if (order && awaitingWholesaleWhatsapp(order.status)) return fail(409, "order_rule", "Primero confirmá que recibiste el pedido por WhatsApp.");
    }
    const unchanged = replacementRate === null && track.agreedMinor === agreedMinor && track.agreedUsdMinor === agreedUsdMinor;
    if (await holdState(tx, inquiryId, now) && !unchanged) return fail(409, "order_rule", "El importe de la preventa quedó acordado al solicitar la reserva.");
    if (track.cancelledAt) return fail(409, "order_rule", "El pedido está cancelado.");
    if (approveWholesaleRequest && !await isWholesaleRequestForTrack(tx, track)) {
      if (unchanged && track.kind === "mayorista" && track.stage === "confirmado_tienda") return { agreedMinor, changed: false };
      return fail(409, "order_rule", "La solicitud ya fue revisada. Recargá la ficha.");
    }
    if (unchanged) return { agreedMinor, changed: false };
    const { confirmedMinor } = await paymentTotals(tx, inquiryId);
    if (confirmedMinor > 0) {
      if (track.kind !== "mayorista") return fail(409, "order_rule", "Ya hay pagos confirmados: el importe acordado no se puede cambiar. Registrá la diferencia como una nota o un ajuste explícito.");
      if (replacementRate !== null) return fail(409, "order_rule", "La cotización de los pagos registrados se conserva. Ajustá el total sin cambiar esa cotización.");
      if (track.stage === "entregado") return fail(409, "order_rule", "El pedido ya fue entregado. Revisá el ajuste desde la venta vinculada.");
      if (!input.adjustmentReason || input.adjustmentReason.length < 5) return fail(400, "invalid_input", "Explicá el motivo de la corrección del total (mínimo 5 caracteres).");
    }
    if (replacementRate !== null) await tx.update(inquiries).set({ fxRate10k: replacementRate, fxMode: "manual", fxAsOf: now, fxSource: null }).where(eq(inquiries.id, inquiryId));
    await tx.update(orderTracks).set({ agreedMinor, agreedUsdMinor, updatedAt: now }).where(eq(orderTracks.inquiryId, inquiryId));
    const label = agreedUsdMinor === null ? formatARS(agreedMinor) : `${formatUSD(agreedUsdMinor)} (equivalente de ${formatARS(agreedMinor)})`;
    await tx.insert(orderEvents).values({ inquiryId, kind: "system", publicText: `Importe acordado: ${label}.`, internalText: track.agreedMinor === null ? null : `Antes: ${formatARS(track.agreedMinor)}${input.adjustmentReason ? ` · Motivo: ${input.adjustmentReason}` : ""}`, occurredAt: now, createdAt: now, actorEmail: actor.email });
    if (approveWholesaleRequest) await advanceFromFacts(tx, inquiryId, "confirmado_tienda", now, actor, now, "aprobacion-mayorista");
    return { agreedMinor, changed: true };
  });
}

export const NoteSchema = z.object({
  publicText: TEXT(400),
  internalText: TEXT(1000),
  occurredAt: DATE.optional(),
  idempotencyKey: KEY,
}).refine((v) => v.publicText || v.internalText, "Escribí una nota pública o interna.");

export async function addNote(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()): Promise<{ replayed: boolean }> {
  const input = parseOr400(NoteSchema, body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const done = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, `note:${input.idempotencyKey}`));
    if (done.length) return { replayed: true };
    await ensureTrack(tx, inquiryId, now);
    await tx.insert(orderEvents).values({ inquiryId, kind: "note", publicText: input.publicText, internalText: input.internalText, occurredAt: input.occurredAt ?? now, createdAt: now, actorEmail: actor.email, opKey: `note:${input.idempotencyKey}` });
    return { replayed: false };
  });
}

export const CancelSchema = z.object({ reason: z.string().trim().min(3, "Escribí el motivo.").max(300), publicText: TEXT(300), idempotencyKey: KEY });

/** Cancela el pedido. NO reintegra dinero: los reintegros se registran aparte. El stock de una venta vuelve al anularla; lo que un pedido mayorista tomó del stock propio y no se entregó vuelve acá. */
export async function cancelOrder(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now(), rejectWholesaleRequest = false): Promise<{ changed: boolean }> {
  const input = parseOr400(CancelSchema, body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const track = await ensureTrack(tx, inquiryId, now);
    if (track.cancelledAt) return { changed: false };
    if (rejectWholesaleRequest && !await isWholesaleRequestForTrack(tx, track)) return fail(409, "order_rule", "La solicitud ya fue revisada. Recargá la ficha.");
    if (track.stage === "entregado") return fail(409, "order_rule", "Un pedido entregado no se puede cancelar.");
    const returned = track.kind === "mayorista" ? await returnOrderStock(tx, inquiryId, actor, now) : 0;
    await tx.update(orderTracks).set({ cancelledAt: now, updatedAt: now }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "system", publicText: input.publicText ?? (rejectWholesaleRequest ? "La tienda no pudo aprobar esta solicitud mayorista." : "El pedido fue cancelado. Si corresponde un reintegro, su estado se informa acá."), internalText: `Cancelado: ${input.reason}${returned ? `. Volvieron al stock ${returned} ${returned === 1 ? "unidad" : "unidades"}` : ""}`, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey: `cancel:${input.idempotencyKey}` });
    return { changed: true };
  });
}

/* ---------- Enlace privado de seguimiento para invitados ---------- */

/** Genera (o reemplaza) el enlace privado. Solo se conserva el hash; un enlace nuevo invalida el anterior. */
export async function issueAccessLink(db: Db, inquiryId: string, now = Date.now()): Promise<{ token: string }> {
  const token = randomBytes(24).toString("base64url");
  await db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    await ensureTrack(tx, inquiryId, now);
    await tx.update(orderTracks).set({ accessTokenHash: sha(token), updatedAt: now }).where(eq(orderTracks.inquiryId, inquiryId));
  });
  return { token };
}

export type Viewer = { userId?: string | null; sessionTokenHash?: string | null; accessToken?: string | null };

/**
 * ¿Puede esta persona ver este pedido? Cuenta: solo su dueña. Invitado: la sesión que lo creó (cookie) o quien tiene el enlace privado.
 * Conocer la referencia (TT-…) nunca alcanza. Un pedido de una cuenta no se abre con enlace ni con cookie de invitado.
 */
export function canView(inq: { userId: string | null; sessionTokenHash: string; source?: string }, track: { accessTokenHash: string | null; kind?: string } | undefined, v: Viewer): boolean {
  if (inq.userId) return Boolean(v.userId && v.userId === inq.userId);
  if (v.sessionTokenHash && v.sessionTokenHash === inq.sessionTokenHash) return true;
  // Mayorista: el enlace completo vale solo para el pedido INVITADO de la landing directa (sin cuenta, creado desde la web). Los mayoristas cargados a mano siguen con el enlace de solo etapas.
  const linkAllowed = track?.kind !== "mayorista" || inq.source === "web";
  return Boolean(linkAllowed && v.accessToken && track?.accessTokenHash && sha(v.accessToken) === track.accessTokenHash);
}

/** El enlace de una cuenta mayorista solo permite seguir etapas y guía. No se usa para autorizar APIs ni comprobantes. */
export async function sharedWholesaleStatus(db: Db, inquiryId: string, token: string | null | undefined) {
  if (!token) return null;
  const [track] = await db.select({
    stage: orderTracks.stage,
    cancelledAt: orderTracks.cancelledAt,
    carrier: orderTracks.customerCarrier,
    trackingNumber: orderTracks.customerTrackingNumber,
  }).from(orderTracks).where(and(
    eq(orderTracks.inquiryId, inquiryId),
    eq(orderTracks.kind, "mayorista"),
    eq(orderTracks.accessTokenHash, sha(token)),
  ));
  if (!track) return null;
  const history = await db.select({ stage: orderEvents.stage, at: orderEvents.occurredAt })
    .from(orderEvents).where(and(eq(orderEvents.inquiryId, inquiryId), eq(orderEvents.kind, "stage")))
    .orderBy(desc(orderEvents.occurredAt), desc(orderEvents.id));
  return { ...track, history };
}

/* ---------- Vistas ---------- */

/** Compra minorista de stock propio pagada por transferencia: en qué punto del pago está, para encabezar la página de la consulta. null = no aplica. */
export type StockTransferPhase = "falta" | "revision" | "pagado";
export function stockTransferPhase(view: CustomerOrderView | null): StockTransferPhase | null {
  if (!view || view.kind !== "stock" || view.paymentPreference !== "transferencia" || view.agreedMinor === null || view.cancelled) return null;
  if (view.paymentStatus === "completo") return "pagado";
  return view.pendingReceipts > 0 ? "revision" : "falta";
}

export type CustomerOrderView = {
  preorder?: { expiresAt: number; status: "retenida" | "confirmada" | "liberada" | "cancelada" };
  reference: string; kind: TrackKind; stage: string; stageLabel: string; cancelled: boolean; createdAt: number; agreedMinor: number | null; agreedUsdMinor?: number | null;
  shippingCostMinor?: number | null;
  /** Compra de stock con correo: la mitad del envío que ya está DENTRO del importe acordado. */
  shippingIncludedMinor?: number | null;
  steps: Array<{ stage: string; label: string; reachedAt: number | null; current: boolean }>;
  timeline: Array<{ at: number; text: string; kind: string }>;
  payments: Array<{ id: string; kind: string; amountMinor: number; currency?: string; amountUsdMinor?: number | null; method: string; paidAt: number }>;
  paymentStatus: string; paymentStatusLabel: string; pendingReceipts: number;
  receipts: Array<{ id: string; status: string; createdAt: number; declaredAmountMinor: number | null; rejectReason: string | null }>;
  action: string | null;
  items: Array<Omit<LineProgress, "productId" | "fulfillment"> & { fulfillment: string }>;
  incidents: Array<{ id: string; kind: string; publicText: string | null; status: string; openedAt: number }>;
  refunds: Array<{ id: string; amountMinor: number; status: string; refundedAt: number | null }>;
  /** Una nota de vez en cuando: ¿el pedido admite comprobantes? (no si está cancelado o entregado). */
  canUploadReceipt: boolean;
  /** Preferencia de pago elegida al pedir (p. ej. «transferencia»): define si se muestran los datos para transferir en una compra de stock. */
  paymentPreference: string | null;
};

export const REFUND_STATUS_LABEL: Record<string, string> = { pendiente: "Reintegro pendiente", reintegrado: "Reintegrado" };
export const INCIDENT_KIND_LABEL: Record<string, string> = { paquete_perdido: "Paquete perdido", problema_proveedor: "Problema con el proveedor", danio: "Mercadería dañada", otro: "Novedad" };

/** Vista PARA LA CLIENTE: sin notas internas, sin costos, sin datos bancarios ni de otras personas. `null` si no hay seguimiento abierto. */
export async function customerOrderView(db: Db, inquiryId: string): Promise<CustomerOrderView | null> {
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (!track) return null;
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, inquiryId));
  const kind = track.kind as TrackKind;
  const [events, pays, receipts, incidents, refunds, items, totals, hold] = await Promise.all([
    db.select().from(orderEvents).where(eq(orderEvents.inquiryId, inquiryId)).orderBy(orderEvents.occurredAt, orderEvents.id),
    db.select().from(orderPayments).where(and(eq(orderPayments.inquiryId, inquiryId), eq(orderPayments.status, "confirmado"))).orderBy(orderPayments.paidAt),
    db.select().from(paymentReceipts).where(eq(paymentReceipts.inquiryId, inquiryId)).orderBy(desc(paymentReceipts.createdAt)),
    db.select().from(orderIncidents).where(eq(orderIncidents.inquiryId, inquiryId)).orderBy(orderIncidents.openedAt),
    db.select().from(orderRefunds).where(eq(orderRefunds.inquiryId, inquiryId)).orderBy(orderRefunds.createdAt),
    lineProgress(db, inquiryId),
    paymentTotals(db, inquiryId),
    holdState(db, inquiryId),
  ]);
  const reachedAt = new Map<string, number>();
  for (const e of events) if (e.kind === "stage" && e.stage && !reachedAt.has(e.stage)) reachedAt.set(e.stage, e.occurredAt);
  const stages = stagesFor(kind).filter((s) => !(kind !== "stock" && s === "listo_retiro" && track.stage !== "listo_retiro" && !reachedAt.has("listo_retiro") && reachedAt.has("enviado")));
  const shippingCostMinor = kind === "mayorista" ? track.shippingCostMinor : null;
  const shippingIncludedMinor = kind === "stock" ? track.shippingCostMinor : null;
  const shippingPending = kind === "mayorista" && inq?.deliveryMethod === "envio" && shippingCostMinor === null;
  const pay = summarizePayments({ agreedMinor: shippingPending ? null : amountWithQuotedShipping(track.agreedMinor, shippingCostMinor), ...totals });
  const cancelled = track.cancelledAt !== null || Boolean(hold?.expired);
  return {
    preorder: hold ? { expiresAt: hold.expiresAt, status: hold.expired ? "liberada" : track.cancelledAt ? "cancelada" : totals.confirmedMinor >= (senaFor(track.agreedMinor, kind) ?? Infinity) ? "confirmada" : "retenida" } : undefined,
    reference: inquiryId, kind, stage: track.stage, stageLabel: STAGE_LABEL[track.stage as Stage] ?? track.stage, cancelled: cancelled, createdAt: inq?.createdAt ?? track.createdAt, agreedMinor: track.agreedMinor, agreedUsdMinor: track.agreedUsdMinor, shippingCostMinor,
    steps: stages.map((s) => ({ stage: s, label: STAGE_LABEL[s], reachedAt: reachedAt.get(s) ?? null, current: s === track.stage })),
    // Solo texto PÚBLICO: `internalText` no se selecciona hacia afuera.
    timeline: events.filter((e) => e.publicText).map((e) => ({ at: e.occurredAt, text: e.publicText as string, kind: e.kind })),
    payments: pays.map((p) => ({ id: p.id, kind: p.kind, amountMinor: p.amountMinor, currency: p.currency, amountUsdMinor: p.amountUsdMinor, method: p.method, paidAt: p.paidAt })),
    paymentStatus: pay.status, paymentStatusLabel: ({ sin_pago: "Sin pagos confirmados", comprobante_en_revision: "Comprobante en revisión", parcial: "Pago parcial confirmado", completo: "Pago completo confirmado" } as const)[pay.status], pendingReceipts: totals.pendingReceipts,
    receipts: receipts.map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, declaredAmountMinor: r.declaredAmountMinor, rejectReason: r.status === "rechazado" ? r.rejectReason : null })),
    action: nextAction({ kind, stage: track.stage, agreedMinor: track.agreedMinor, agreedUsdMinor: track.agreedUsdMinor, shippingCostMinor, shippingPending, confirmedMinor: totals.confirmedMinor, pendingReceipts: totals.pendingReceipts, cancelled }, formatARS),
    shippingIncludedMinor,
    items: items.map(({ productId, ...l }) => { void productId; return l; }),
    incidents: incidents.map((i) => ({ id: i.id, kind: i.kind, publicText: i.publicText, status: i.status, openedAt: i.openedAt })),
    refunds: refunds.map((r) => ({ id: r.id, amountMinor: r.amountMinor, status: r.status, refundedAt: r.refundedAt })),
    canUploadReceipt: !cancelled && track.stage !== "entregado", paymentPreference: inq?.paymentPreference ?? null,
  };
}

export type AdminOrderRow = {
  reference: string; kind: TrackKind; stage: string; cancelled: boolean; createdAt: number; name: string | null; agreedMinor: number | null; confirmedMinor: number; pendingReceipts: number; openIncidents: number; failedNotices: number;
  phone: string | null; carrier: string | null; tracking: string | null; agreedUsdMinor: number | null; rate10k: number | null;
  /** Costo de envío al cliente cotizado por la tienda y si el pedido lo necesita (landing directa con envío a domicilio). */
  shippingCostMinor: number | null; shippingRequired: boolean;
  /** Entrega al cliente marcada por el dueño (null = pendiente de entrega). */
  deliveredAt: number | null;
  /** «Pedido preparado» marcado por el dueño (null = sin preparar). Independiente del pago. */
  preparedAt: number | null;
  /** Pedido de la landing del que todavía no se confirmó la recepción por WhatsApp. */
  awaitingWhatsapp: boolean;
  /** Hechos logísticos internos (solo pedidos mayoristas; el resto queda en falso). */
  logistics: LogisticsFacts;
};

/**
 * Hechos logísticos de pedidos mayoristas reutilizando los registros existentes:
 * - costos del pedido (`wholesale_order_costs` vigentes): Producto, Envío, Aduana;
 * - compras a proveedor con artículos del pedido asignados (`import_allocations.order_line_id`);
 * - despachos que incluyen artículos del pedido (directos o por compra): costo de envío cargado y FECHA de pago de aduana.
 *   El importe de aduana del despacho es una estimación de costo y no cuenta como pago.
 */
/** La etapa «Comprado al proveedor» (o posterior) también registra la compra del producto. */
function withStage(f: LogisticsFacts, kind: string, stage: string): LogisticsFacts {
  if (kind !== "mayorista") return f;
  return { ...f, productPaid: f.productPaid || rank("mayorista", stage) >= rank("mayorista", "comprado_proveedor") };
}

/** Hechos logísticos de UN pedido mayorista (ficha del panel). */
export async function wholesaleOrderLogistics(db: Db, inquiryId: string, stage: string): Promise<LogisticsFacts> {
  const facts = (await wholesaleLogisticsFacts(db, [inquiryId])).get(inquiryId) ?? { ...NO_LOGISTICS };
  return withStage(facts, "mayorista", stage);
}

export async function wholesaleLogisticsFacts(db: Db, inquiryIds: string[]): Promise<Map<string, LogisticsFacts>> {
  const out = new Map<string, LogisticsFacts>(inquiryIds.map((id) => [id, { ...NO_LOGISTICS }]));
  if (!inquiryIds.length) return out;
  const shipmentFacts = { freight: sql<boolean>`bool_or(${shipments.freightMinor} is not null or ${shipments.freightUsdMinor} is not null)`, taxes: sql<boolean>`bool_or(${shipments.customsPaidAt} is not null)` };
  const [costs, purchased, direct, imported] = await Promise.all([
    db.select({ id: wholesaleOrderCosts.inquiryId, category: wholesaleOrderCosts.category }).from(wholesaleOrderCosts)
      .where(and(inArray(wholesaleOrderCosts.inquiryId, inquiryIds), sql`${wholesaleOrderCosts.voidedAt} is null`, inArray(wholesaleOrderCosts.category, ["mercaderia", "envio", "aduana"])))
      .groupBy(wholesaleOrderCosts.inquiryId, wholesaleOrderCosts.category),
    db.selectDistinct({ id: inquiryLines.inquiryId }).from(importAllocations)
      .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .innerJoin(inquiryLines, eq(inquiryLines.id, importAllocations.orderLineId))
      .where(and(inArray(inquiryLines.inquiryId, inquiryIds), sql`${importAllocations.quantity} > 0`)),
    db.select({ id: inquiryLines.inquiryId, ...shipmentFacts }).from(shipmentItems)
      .innerJoin(inquiryLines, eq(inquiryLines.id, shipmentItems.lineId)).innerJoin(shipments, eq(shipments.id, shipmentItems.shipmentId))
      .where(inArray(inquiryLines.inquiryId, inquiryIds)).groupBy(inquiryLines.inquiryId),
    db.select({ id: inquiryLines.inquiryId, ...shipmentFacts }).from(importParcels)
      .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
      .innerJoin(inquiryLines, eq(inquiryLines.id, importAllocations.orderLineId)).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(and(inArray(inquiryLines.inquiryId, inquiryIds), sql`${importParcels.quantity} > 0`)).groupBy(inquiryLines.inquiryId),
  ]);
  for (const c of costs) {
    const f = out.get(c.id);
    if (!f) continue;
    if (c.category === "mercaderia") f.productPaid = true;
    if (c.category === "envio") f.freightLoaded = true;
    if (c.category === "aduana") f.taxesPaid = true;
  }
  for (const p of purchased) { const f = out.get(p.id); if (f) f.productPaid = true; }
  for (const s of [...direct, ...imported]) {
    const f = out.get(s.id);
    if (!f) continue;
    if (s.freight) f.freightLoaded = true;
    if (s.taxes) f.taxesPaid = true;
  }
  return out;
}

/** Solicitudes de pedido mayorista que llegan del catálogo y todavía no tienen importe acordado (las mismas que «Solicitud de pedido»). */
function wholesaleRequestFilters() {
  const needsWhatsapp = inArray(inquiries.status, Object.values(WHATSAPP_ORDER_STATUS));
  const isRequest = sql`(${inquiries.source} = 'web' and (${inquiries.status} = 'consulta_mayorista' or ${needsWhatsapp}) and not ${directQuestion} and ${orderTracks.kind} = 'mayorista' and ${orderTracks.stage} = 'solicitud_recibida' and ${orderTracks.agreedMinor} is null)`;
  return {
    isRequest,
    review: {
      pending: sql`${isRequest} and not (${needsWhatsapp}) and ${orderTracks.cancelledAt} is null`,
      whatsapp: sql`${isRequest} and ${needsWhatsapp} and ${orderTracks.cancelledAt} is null`,
      rejected: sql`${isRequest} and ${orderTracks.cancelledAt} is not null`,
      /** Sin aprobar: las dos bandejas que cuenta el menú (por aprobar y esperando WhatsApp). */
      unapproved: sql`${isRequest} and ${orderTracks.cancelledAt} is null`,
    },
  };
}

/** Contador del menú «Mayorista»: solicitudes por aprobar y esperando WhatsApp (sin rechazadas ni archivadas). */
export async function countWholesaleRequests(db: Db) {
  const { review } = wholesaleRequestFilters();
  const count = async (filter: ReturnType<typeof sql>) => {
    const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId))
      .where(and(filter, recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`, false)));
    return Number(row?.n ?? 0);
  };
  const [pending, whatsapp] = await Promise.all([count(review.pending), count(review.whatsapp)]);
  return { pending, whatsapp, total: pending + whatsapp };
}

export async function listOrders(db: Db, opts: { kind?: string; stage?: string; search?: string; pending?: "comprobantes" | "retiro"; limit?: number; archived?: boolean; review?: "pending" | "rejected" | "whatsapp" | "unapproved" } = {}): Promise<AdminOrderRow[]> {
  const query = opts.search?.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  const pattern = query ? `%${query}%` : null;
  const { isRequest, review: reviewFilter } = wholesaleRequestFilters();
  const visibility = opts.review ? reviewFilter[opts.review] : sql`not ${isRequest}`;
  const rows = await db.select({ t: orderTracks, name: inquiries.contactName, phone: inquiries.contactPhone, status: inquiries.status, rate10k: inquiries.fxRate10k, createdAt: inquiries.createdAt, deliveryJson: inquiries.deliveryJson }).from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId))
    .where(and(
      visibility,
      recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`, opts.archived),
      opts.kind ? eq(orderTracks.kind, opts.kind) : undefined,
      opts.stage ? eq(orderTracks.stage, opts.stage) : undefined,
      opts.pending === "retiro" ? and(eq(orderTracks.stage, "listo_retiro"), sql`${orderTracks.cancelledAt} is null`) : undefined,
      opts.pending === "comprobantes" ? sql`exists (select 1 from ${paymentReceipts} where ${paymentReceipts.inquiryId} = ${orderTracks.inquiryId} and ${paymentReceipts.status} = 'pendiente_revision')` : undefined,
      pattern ? or(ilike(inquiries.id, pattern), ilike(inquiries.contactName, pattern), ilike(inquiries.contactPhone, pattern), ilike(orderTracks.customerTrackingNumber, pattern)) : undefined,
    )).orderBy(desc(orderTracks.updatedAt)).limit(Math.min(opts.limit ?? 200, 500));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.t.inquiryId);
  const wholesaleIds = rows.filter((r) => r.t.kind === "mayorista").map((r) => r.t.inquiryId);
  const [pays, recs, incs, notices, logistics, direct] = await Promise.all([
    db.select({ id: orderPayments.inquiryId, n: sql<number>`sum(${orderPayments.amountMinor})::bigint` }).from(orderPayments).where(and(inArray(orderPayments.inquiryId, ids), eq(orderPayments.status, "confirmado"))).groupBy(orderPayments.inquiryId),
    db.select({ id: paymentReceipts.inquiryId, n: sql<number>`count(*)::int` }).from(paymentReceipts).where(and(inArray(paymentReceipts.inquiryId, ids), eq(paymentReceipts.status, "pendiente_revision"))).groupBy(paymentReceipts.inquiryId),
    db.select({ id: orderIncidents.inquiryId, n: sql<number>`count(*)::int` }).from(orderIncidents).where(and(inArray(orderIncidents.inquiryId, ids), eq(orderIncidents.status, "abierto"))).groupBy(orderIncidents.inquiryId),
    db.select({ id: notificationOutbox.inquiryId, n: sql<number>`count(*)::int` }).from(notificationOutbox).where(and(inArray(notificationOutbox.inquiryId, ids), inArray(notificationOutbox.status, ["pendiente", "fallido"]))).groupBy(notificationOutbox.inquiryId),
    wholesaleLogisticsFacts(db, wholesaleIds),
    wholesaleIds.length ? db.select({ id: inquiryAttributions.inquiryId }).from(inquiryAttributions).where(and(inArray(inquiryAttributions.inquiryId, wholesaleIds), eq(inquiryAttributions.channel, "mayorista-directo"))) : Promise.resolve([]),
  ]);
  const directIds = new Set(direct.map((d) => d.id));
  const by = <T extends { id: string | null; n: unknown }>(a: T[], id: string) => Number(a.find((x) => x.id === id)?.n ?? 0);
  const homeDelivery = (json: string) => { try { return (JSON.parse(json) as { method?: string }).method === "envio"; } catch { return false; } };
  return rows.map(({ t, name, phone, status, rate10k, createdAt, deliveryJson }) => ({
    reference: t.inquiryId, kind: t.kind as TrackKind, stage: t.stage, cancelled: t.cancelledAt !== null, createdAt, name,
    phone, awaitingWhatsapp: awaitingWholesaleWhatsapp(status), rate10k, carrier: t.customerCarrier, tracking: t.customerTrackingNumber, agreedMinor: t.agreedMinor, agreedUsdMinor: t.agreedUsdMinor,
    confirmedMinor: by(pays, t.inquiryId), pendingReceipts: by(recs, t.inquiryId), openIncidents: by(incs, t.inquiryId), failedNotices: by(notices, t.inquiryId),
    shippingCostMinor: t.shippingCostMinor, shippingRequired: directIds.has(t.inquiryId) && homeDelivery(deliveryJson), deliveredAt: t.customerDeliveredAt, preparedAt: t.preparedAt,
    logistics: withStage(logistics.get(t.inquiryId) ?? { ...NO_LOGISTICS }, t.kind, t.stage),
  }));
}

/** Detalle completo para el panel (incluye notas internas). Nunca se usa para la cliente. */
export async function adminOrderDetail(db: Db, inquiryId: string) {
  const [[track], [inq]] = await Promise.all([
    db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId)), db.select().from(inquiries).where(eq(inquiries.id, inquiryId)),
  ]);
  if (!inq) return null;
  const [events, pays, receipts, incidents, refunds, items, totals, notices, deliveries] = await Promise.all([
    db.select().from(orderEvents).where(eq(orderEvents.inquiryId, inquiryId)).orderBy(desc(orderEvents.occurredAt), desc(orderEvents.id)),
    db.select().from(orderPayments).where(eq(orderPayments.inquiryId, inquiryId)).orderBy(orderPayments.paidAt),
    db.select().from(paymentReceipts).where(eq(paymentReceipts.inquiryId, inquiryId)).orderBy(desc(paymentReceipts.createdAt)),
    db.select().from(orderIncidents).where(eq(orderIncidents.inquiryId, inquiryId)).orderBy(orderIncidents.openedAt),
    db.select().from(orderRefunds).where(eq(orderRefunds.inquiryId, inquiryId)).orderBy(orderRefunds.createdAt),
    lineProgress(db, inquiryId),
    paymentTotals(db, inquiryId),
    db.select().from(notificationOutbox).where(eq(notificationOutbox.inquiryId, inquiryId)).orderBy(desc(notificationOutbox.createdAt)),
    db.select().from(lineDeliveries).where(eq(lineDeliveries.inquiryId, inquiryId)).orderBy(desc(lineDeliveries.deliveredAt)),
  ]);
  return { inquiry: inq, track: track ?? null, events, payments: pays, receipts, incidents, refunds, items, totals, notices, deliveries, senaMinor: senaFor(track?.agreedMinor ?? null, (track?.kind ?? "stock") as TrackKind, track?.agreedUsdMinor) };
}
