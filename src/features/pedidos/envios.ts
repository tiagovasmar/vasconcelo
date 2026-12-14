import { weightKey, weightRates } from "@/features/importaciones/weight-rates";
import { freightCents, weightRate, type WeightRate } from "@/lib/miami-weight";
import { adminSettings } from "@/db/schema";
import { pesosPerUnit10k } from "@/lib/rate-text";
import { importShipmentItems, MIAMI_LABEL, transitShares } from "@/features/importaciones/tracking";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { costPurchases, costPurchaseItems, importAllocations, importParcels, importTransitParcels, inquiries, inquiryLines, lineDeliveries, orderEvents, orderTracks, shipmentItems, shipments } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { noticeForOrder } from "@/features/avisos/outbox";
import { SaleError, type SaleErrorCode } from "@/features/sales/errors";
import { parseRateInput, toRate10k } from "@/features/fx/convert";
import { getEffectiveRate } from "@/features/fx/service";
import { formatARS } from "@/lib/format";
import { advanceFromFacts, ensureTrack, lineProgress, newId, paymentTotals, sha, trackLock } from "./service";
import { hasWholesaleDeposit, listWholesaleLineChecks, mayPackOrderLine, recordedSupplierPurchase } from "./wholesale-line-checks";
import { SHIPMENT_LABEL, shipmentRank, SHIPMENT_STATUSES, senaFor, type ShipmentStatus, type Stage, type TrackKind } from "./etapas";

/**
 * Envíos internacionales agrupados y entregas parciales. El avance de un envío se refleja SOLO en los artículos (y cantidades) que viajaron en él:
 * lo que quedó fuera sigue como «todavía no viajó». Un pedido puede llegar en varios envíos y entregarse en partes; solo figura «entregado» cuando
 * todas sus unidades fueron entregadas. Nada cambia por el paso del tiempo: cada etapa la carga el dueño con su fecha real.
 *
 * Orden de candados (evita interbloqueos): envío (`shipment:<id>`) → pedidos afectados (`track:<consulta>`, en orden alfabético).
 */
const fail = (status: number, code: SaleErrorCode, message: string, details?: unknown): never => { throw new SaleError(status, code, message, details); };
function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) return fail(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}
const KEY = z.string().min(16, "Falta la clave de la operación.").max(64).regex(/^[A-Za-z0-9_-]+$/, "La clave de la operación no es válida.");
const DATE = z.number({ error: "Elegí la fecha real." }).int().positive().max(4_102_444_800_000);
const TEXT = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`).nullish().transform((v) => (v ? v : null));

const DATE_COLUMN: Record<Exclude<ShipmentStatus, "preparando">, "sentAt" | "originReceivedAt" | "transitAt" | "arrivedAt"> = {
  enviado_proveedor: "sentAt", recibido_origen: "originReceivedAt", en_transito: "transitAt", recibido_argentina: "arrivedAt",
};

const shipmentIdFor = (key: string) => `EN-${sha(key).slice(0, 10).toUpperCase()}`;

export const NewShipmentSchema = z.object({ label: z.string().trim().min(2, "Poné un nombre al envío.").max(80), supplier: TEXT(80), internalNote: TEXT(500), carrier: TEXT(80), trackingNumber: TEXT(100), idempotencyKey: KEY, leg: z.enum(["argentina", "miami"]).default("argentina") });

export async function createShipment(db: Db | Tx, body: unknown, actor: Actor, now = Date.now()): Promise<{ id: string; replayed: boolean }> {
  const input = parseOr400(NewShipmentSchema, body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment-new:${input.idempotencyKey}`);
    const [again] = await tx.select().from(shipments).where(eq(shipments.id, shipmentIdFor(input.idempotencyKey)));
    if (again) return { id: again.id, replayed: true };
    const id = shipmentIdFor(input.idempotencyKey);
    await tx.insert(shipments).values({ id, label: input.label, supplier: input.supplier, internalNote: input.internalNote, carrier: input.carrier, trackingNumber: input.trackingNumber, leg: input.leg, status: "preparando", createdAt: now, createdByEmail: actor.email, updatedAt: now });
    return { id, replayed: false };
  });
}

export async function updateShipmentMetadata(db: Db, shipmentId: string, body: unknown, now = Date.now()) {
  const fields = parseOr400(z.object({ carrier: TEXT(80), trackingNumber: TEXT(100), internalNote: TEXT(500) }), body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    if ((fields.carrier || fields.trackingNumber) && (await weightRates(tx, [shipmentId])).has(shipmentId)) return fail(409, "order_rule", "El envío por kilo no lleva guía.");
    const [row] = await tx.update(shipments).set({ ...fields, updatedAt: now }).where(eq(shipments.id, shipmentId)).returning({ id: shipments.id });
    if (!row) return fail(404, "not_found", "El envío no existe.");
    return { changed: true };
  });
}

export async function updateShipmentCustomsPayment(db: Db, shipmentId: string, body: unknown, now = Date.now()) {
  const { customsPaidAt } = parseOr400(z.object({ customsPaidAt: DATE.nullable() }), body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    if (customsPaidAt && (await weightRates(tx, [shipmentId])).has(shipmentId)) return fail(409, "order_rule", "El envío por kilo ya incluye impuestos.");
    const [row] = await tx.update(shipments).set({ customsPaidAt, updatedAt: now }).where(eq(shipments.id, shipmentId)).returning({ id: shipments.id });
    if (!row) return fail(404, "not_found", "El envío no existe.");
    return { changed: true };
  });
}

export async function scheduleShipmentStock(db: Db, shipmentId: string, body: unknown, now = Date.now()) {
  const { availableAt } = parseOr400(z.object({ availableAt: DATE.nullable() }), body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    const [sh] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId));
    if (!sh) return fail(404, "not_found", "El despacho no existe.");
    const startOfDay = availableAt === null ? null : availableAt - 12 * 60 * 60 * 1000;
    if (sh.availableAt === startOfDay) return { changed: false };
    const [released] = await tx.select({ id: importParcels.id }).from(importParcels)
      .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
      .where(and(eq(importParcels.shipmentId, shipmentId), eq(importAllocations.destination, "reventa"), sql`${importParcels.releasedStock} > 0`)).limit(1);
    if (released) return fail(409, "order_rule", "Este despacho ya incorporó unidades al stock.");
    await tx.update(shipments).set({ availableAt: startOfDay, updatedAt: now }).where(eq(shipments.id, shipmentId));
    return { changed: true };
  });
}

/** Pesos por unidad de moneda escritos por el dueño («8,95» por yen, «1.425» por dólar) → × 10.000. */

const LegCost = z.object({
  currency: z.enum(["USD", "JPY", "ARS"], { error: "Elegí la moneda." }),
  amountMinor: z.number().int().min(0).max(100_000_000_000),
  rateText: z.string().trim().max(30).nullish(),
}).nullable();

/**
 * Costos de un tramo en la moneda en que se pagaron (envío Japón → Miami en yenes o dólares, Miami → Argentina en dólares, impuestos donde correspondan).
 * Se guarda el importe original, la moneda y la cotización usada; lo que se reparte por unidad son siempre los pesos.
 */
async function legCostInPesos(db: Db, cost: z.infer<typeof LegCost>, label: string, now: number) {
  if (!cost) return { currency: null, original: null, rate10k: null, pesos: null };
  if (cost.currency === "ARS") return { currency: "ARS", original: cost.amountMinor, rate10k: 10_000, pesos: cost.amountMinor };
  const typed = cost.rateText ? pesosPerUnit10k(cost.rateText) : null;
  if (cost.rateText && !typed) return fail(400, "invalid_input", `Revisá la cotización ${label}.`);
  const rate10k = typed ?? (cost.currency === "USD" ? (await getEffectiveRate(db, now)).rate10k : null);
  if (!rate10k) return fail(400, "invalid_input", cost.currency === "JPY" ? `Escribí cuántos pesos pagaste por yen ${label}.` : `Cargá la cotización en pesos por dólar ${label}.`);
  const pesos = Number((BigInt(cost.amountMinor) * BigInt(rate10k) + 5_000n) / 10_000n);
  if (!Number.isSafeInteger(pesos)) return fail(400, "invalid_input", `El importe ${label} convertido es demasiado alto.`);
  return { currency: cost.currency, original: cost.amountMinor, rate10k, pesos };
}

export async function updateShipmentCosts(db: Db, shipmentId: string, body: unknown, now = Date.now(), email = "system") {
  if (body && typeof body === "object" && "method" in body && body.method === "miami_kg") {
    const input = parseOr400(z.object({ kg: z.string(), price: z.string(), freightRateText: z.string().nullish() }), body);
    const weight = weightRate(input.kg, input.price);
    if (!weight) return fail(400, "invalid_input", "Revisá el peso en kg y la tarifa por kilo.");
    const f = await legCostInPesos(db, { currency: "USD", amountMinor: freightCents(weight), rateText: input.freightRateText }, "del envío", now);
    return saveShipmentCosts(db, shipmentId, {
      freightMinor: f.pesos, freightCurrency: "USD", freightOriginalMinor: f.original, freightUsdMinor: f.original, freightRate10k: f.rate10k,
      customsMinor: 0, customsOriginalMinor: 0, customsCurrency: "ARS", customsRate10k: 10000,
    }, now, { weight, email });
  }
  const amount = z.number().int().min(0).max(100_000_000_000).nullable();
  // El formulario del panel manda los campos planos (moneda, importe y cotización de cada gasto); importe vacío = pendiente.
  const flat = (body ?? {}) as Record<string, unknown>;
  const nested = typeof flat === "object" && "freightCurrency" in flat ? {
    freight: flat.freightAmountMinor == null ? null : { currency: flat.freightCurrency, amountMinor: flat.freightAmountMinor, rateText: flat.freightRateText ?? null },
    customs: flat.customsAmountMinor == null ? null : { currency: flat.customsCurrency ?? "ARS", amountMinor: flat.customsAmountMinor, rateText: flat.customsRateText ?? null },
  } : body;
  const byCurrency = z.object({ freight: LegCost, customs: LegCost }).safeParse(nested);
  if (!byCurrency.success && nested !== body) return fail(400, "invalid_input", byCurrency.error.issues[0]?.message ?? "Revisá los costos.");
  if (byCurrency.success) {
    const f = await legCostInPesos(db, byCurrency.data.freight, "del envío", now);
    const c = await legCostInPesos(db, byCurrency.data.customs, "de los impuestos", now);
    return saveShipmentCosts(db, shipmentId, {
      freightMinor: f.pesos, freightCurrency: f.currency, freightOriginalMinor: f.original, freightRate10k: f.rate10k,
      freightUsdMinor: f.currency === "USD" ? f.original : null,
      customsMinor: c.pesos, customsCurrency: c.currency, customsOriginalMinor: c.original, customsRate10k: c.rate10k,
    }, now);
  }
  const input = parseOr400(z.union([
    z.object({ freightUsdMinor: amount, freightRateText: z.string().trim().max(30).nullish(), keepLegacyFreight: z.boolean().optional(), customsMinor: amount }),
    z.object({ freightMinor: amount, customsMinor: amount }),
  ]), body);
  const freightUsdMinor = "freightUsdMinor" in input ? input.freightUsdMinor : null;
  const rateText = "freightRateText" in input ? input.freightRateText : null;
  const manualRate = rateText ? toRate10k(parseRateInput(rateText)) : null;
  if (freightUsdMinor !== null && rateText && !manualRate) return fail(400, "invalid_input", "Revisá la cotización del envío.");
  const freightRate10k = freightUsdMinor !== null
    ? manualRate ?? (await getEffectiveRate(db, now)).rate10k
    : null;
  if (freightUsdMinor && !freightRate10k) return fail(400, "invalid_input", "Cargá la cotización en pesos por dólar para convertir el envío.");
  const freightMinor = "freightMinor" in input ? input.freightMinor
    : freightUsdMinor === null ? null : Number((BigInt(freightUsdMinor) * BigInt(freightRate10k ?? 0) + 5_000n) / 10_000n);
  if (freightMinor !== null && !Number.isSafeInteger(freightMinor)) return fail(400, "invalid_input", "El importe de envío convertido es demasiado alto.");
  const useLegacy = "keepLegacyFreight" in input && input.keepLegacyFreight && freightUsdMinor === null;
  const costs = {
    ...(useLegacy ? {} : { freightMinor, freightUsdMinor, freightRate10k, freightCurrency: freightUsdMinor !== null ? "USD" : freightMinor !== null ? "ARS" : null, freightOriginalMinor: freightUsdMinor ?? freightMinor }),
    customsMinor: input.customsMinor, customsCurrency: input.customsMinor !== null ? "ARS" : null, customsOriginalMinor: input.customsMinor, customsRate10k: input.customsMinor !== null ? 10_000 : null,
  };
  return saveShipmentCosts(db, shipmentId, costs, now);
}

async function saveShipmentCosts(db: Db, shipmentId: string, costs: Partial<typeof shipments.$inferInsert>, now: number, method?: { weight: WeightRate; email: string }) {
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    const viaParcels = await tx.selectDistinct({ id: costPurchaseItems.purchaseId }).from(importParcels)
      .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
      .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .where(eq(importParcels.shipmentId, shipmentId));
    const viaTransit = await tx.selectDistinct({ id: costPurchaseItems.purchaseId }).from(importTransitParcels)
      .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importTransitParcels.itemId)).where(eq(importTransitParcels.shipmentId, shipmentId));
    const purchases = [...new Set([...viaParcels, ...viaTransit].map((p) => p.id))].sort().map((id) => ({ id }));
    for (const { id } of purchases) await lockKey(tx, `cost-purchase:${id}`);
    if (purchases.length) {
      const [closed] = await tx.select({ id: costPurchases.id }).from(costPurchases)
        .where(and(inArray(costPurchases.id, purchases.map((p) => p.id)), eq(costPurchases.status, "confirmada"))).limit(1);
      if (closed) return fail(409, "order_rule", "El despacho tiene compras con costos cerrados.");
    }
    const key = weightKey(shipmentId);
    if (method) {
      const [s] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId));
      if (!s || s.leg !== "argentina") return fail(400, "invalid_input", "Este método es solo para el tramo a Argentina.");
      if (s.trackingNumber || s.carrier || s.customsMinor || s.customsPaidAt) return fail(409, "order_rule", "Revisá y quitá la empresa, la guía o los impuestos cargados antes de usar el envío por kilo.");
      const values = { value: JSON.stringify(method.weight), updatedAt: now, updatedByEmail: method.email };
      await tx.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    } else {
      await tx.delete(adminSettings).where(eq(adminSettings.key, key));
    }
    const [row] = await tx.update(shipments).set({ ...costs, updatedAt: now }).where(eq(shipments.id, shipmentId)).returning({ id: shipments.id });
    if (!row) return fail(404, "not_found", "El despacho no existe.");
    return { changed: true };
  });
}

export const ShipmentItemSchema = z.object({ lineId: z.number().int().positive(), quantity: z.number({ error: "Escribí la cantidad." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(100_000) });

/** Suma (o ajusta) un artículo de un pedido al envío, mientras el envío se está armando. No se puede enviar más de lo pedido en total entre todos los envíos. */
export async function setShipmentItem(db: Db | Tx, shipmentId: string, body: unknown, now = Date.now()): Promise<{ changed: boolean }> {
  const { lineId, quantity } = parseOr400(ShipmentItemSchema, body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    const [sh] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId));
    if (!sh) return fail(404, "not_found", "El envío no existe.");
    if (sh.leg === "miami") return fail(409, "order_rule", "Ese es un envío a Miami: sus unidades se cargan desde la compra.");
    if (sh.status !== "preparando") return fail(409, "order_rule", "El envío ya salió: no se pueden cambiar sus artículos.");
    const [line] = await tx.select().from(inquiryLines).where(eq(inquiryLines.id, lineId));
    if (!line) return fail(404, "not_found", "El artículo no existe.");
    if (line.fulfillment !== "encargo" && line.fulfillment !== "mayorista") return fail(409, "order_rule", "Solo los artículos por encargo o mayoristas viajan en un envío internacional (el stock propio ya está en Argentina).");
    await trackLock(tx, line.inquiryId);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, line.inquiryId));
    if (!track || track.cancelledAt) return fail(409, "order_rule", "El pedido no tiene seguimiento activo.");
    if (!await mayPackOrderLine(tx, track, lineId)) return fail(409, "order_rule", track.kind === "mayorista"
      ? "Marcá el producto como pedido al proveedor y confirmá la seña antes de incluirlo en un despacho."
      : "El pedido todavía no figura como comprado al proveedor.");
    const [others] = await tx.select({ n: sql<number>`coalesce(sum(${shipmentItems.quantity}), 0)::int` }).from(shipmentItems).where(and(eq(shipmentItems.lineId, lineId), sql`${shipmentItems.shipmentId} <> ${shipmentId}`));
    const [assigned] = await tx.select({ n: sql<number>`coalesce(sum(${importAllocations.quantity}), 0)::int` }).from(importAllocations).where(eq(importAllocations.orderLineId, lineId));
    others.n += assigned.n;
    if (others.n + quantity > line.quantity) return fail(409, "order_rule", `Se pidieron ${line.quantity} unidades y ya hay ${others.n} en otros envíos: en este solo caben ${line.quantity - others.n}.`);
    const [mine] = await tx.select().from(shipmentItems).where(and(eq(shipmentItems.shipmentId, shipmentId), eq(shipmentItems.lineId, lineId)));
    if (mine && mine.quantity === quantity) return { changed: false };
    if (mine) await tx.update(shipmentItems).set({ quantity }).where(eq(shipmentItems.id, mine.id));
    else await tx.insert(shipmentItems).values({ shipmentId, lineId, quantity });
    await tx.update(shipments).set({ updatedAt: now }).where(eq(shipments.id, shipmentId));
    return { changed: true };
  });
}

export async function removeShipmentItem(db: Db, shipmentId: string, lineId: number, now = Date.now()): Promise<{ changed: boolean }> {
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    const [sh] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId));
    if (!sh) return fail(404, "not_found", "El envío no existe.");
    if (sh.leg === "miami") return fail(409, "order_rule", "Ese es un envío a Miami: sus unidades se cargan desde la compra.");
    if (sh.status !== "preparando") return fail(409, "order_rule", "El envío ya salió: no se pueden cambiar sus artículos.");
    const gone = await tx.delete(shipmentItems).where(and(eq(shipmentItems.shipmentId, shipmentId), eq(shipmentItems.lineId, lineId))).returning({ id: shipmentItems.id });
    if (gone.length) await tx.update(shipments).set({ updatedAt: now }).where(eq(shipments.id, shipmentId));
    return { changed: gone.length > 0 };
  });
}

export const ShipmentStatusSchema = z.object({
  status: z.enum(["enviado_proveedor", "recibido_origen", "en_transito", "recibido_argentina"], { error: "Elegí el estado del envío." }),
  occurredAt: DATE,
  publicNote: TEXT(300),
  idempotencyKey: KEY,
});

const ARRIVAL_STAGE: Record<string, Stage> = { enviado_proveedor: "enviado_proveedor", recibido_origen: "recibido_origen", en_transito: "en_transito", recibido_argentina: "recibido_argentina" };

/**
 * Avanza un envío agrupado (siempre hacia adelante, con la fecha real). Para cada pedido con artículos en el envío: deja un hecho en su línea de tiempo con QUÉ viajó, avisa
 * (una sola vez) y, solo si TODAS las unidades del pedido ya alcanzaron esa etapa, avanza también la etapa del pedido. Lo que no viajó no se marca como recibido.
 */
export async function updateShipmentStatus(db: Db | Tx, shipmentId: string, body: unknown, actor: Actor, now = Date.now()): Promise<{ status: string; changed: boolean; orders: number }> {
  const input = parseOr400(ShipmentStatusSchema, body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `shipment:${shipmentId}`);
    const [sh] = await tx.select().from(shipments).where(eq(shipments.id, shipmentId));
    if (!sh) return fail(404, "not_found", "El envío no existe.");
    if (sh.status === input.status) return { status: sh.status, changed: false, orders: 0 };
    if (shipmentRank(input.status) < shipmentRank(sh.status)) return fail(409, "order_rule", "El envío ya pasó por esa etapa: los estados solo avanzan.");
    if (sh.leg === "miami") return updateMiamiStatus(tx, sh, input, actor, now);
    const legacy = await tx.select({ si: shipmentItems, line: inquiryLines }).from(shipmentItems).innerJoin(inquiryLines, eq(inquiryLines.id, shipmentItems.lineId)).where(eq(shipmentItems.shipmentId, shipmentId));
    const linked = await importShipmentItems(tx, { shipmentId });
    const parcels = await tx.selectDistinct({ purchaseId: costPurchaseItems.purchaseId }).from(importParcels)
      .innerJoin(importAllocations, eq(importParcels.allocationId, importAllocations.id))
      .innerJoin(costPurchaseItems, eq(importAllocations.itemId, costPurchaseItems.id))
      .where(eq(importParcels.shipmentId, shipmentId)).orderBy(costPurchaseItems.purchaseId);
    if (!legacy.length && !parcels.length) return fail(409, "order_rule", "El envío no tiene artículos: agregá al menos uno antes de marcarlo como enviado.");
    for (const p of parcels) await lockKey(tx, `cost-purchase:${p.purchaseId}`);
    const dates = parcels.length ? await tx.select({ orderedAt: costPurchases.orderedAt }).from(costPurchases)
      .where(inArray(costPurchases.id, parcels.map((p) => p.purchaseId))) : [];
    if ([sh.sentAt, sh.originReceivedAt, sh.transitAt, ...dates.map((p) => p.orderedAt)].some((at) => at !== null && at > input.occurredAt)) {
      return fail(409, "order_rule", "La fecha no puede ser anterior a la compra o a una etapa ya registrada.");
    }
    const items = [...legacy.map(({ si, line }) => ({ inquiryId: line.inquiryId, title: line.title, qty: si.quantity })),
      ...(input.status === "recibido_argentina" ? [] : linked)];
    const inquiryIds = [...new Set(items.map((i) => i.inquiryId))].sort();
    for (const id of inquiryIds) await trackLock(tx, id);
    await tx.update(shipments).set({ status: input.status, [DATE_COLUMN[input.status]]: input.occurredAt, updatedAt: now }).where(eq(shipments.id, shipmentId));
    for (const inquiryId of inquiryIds) {
      const mine = items.filter((i) => i.inquiryId === inquiryId);
      const detail = mine.map((i) => `${i.qty} × ${i.title}`).join(", ");
      await tx.insert(orderEvents).values({ inquiryId, kind: "shipment", publicText: `${SHIPMENT_LABEL[input.status]}: ${detail}.${input.publicNote ? ` ${input.publicNote}` : ""}`, internalText: `Envío ${shipmentId} (${sh.label}) → ${input.status}`, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: `ship:${input.idempotencyKey}:${inquiryId}` });
      let advanced = false;
      try {
        advanced = await advanceFromFacts(tx, inquiryId, ARRIVAL_STAGE[input.status], input.occurredAt, actor, now, shipmentId);
      } catch (e) {
        if (!(e instanceof SaleError)) throw e; // todavía no llegaron todas las unidades: el pedido sigue en su etapa y los artículos muestran su avance
      }
      if (!advanced) {
        if (input.status === "recibido_argentina") await noticeForOrder(tx, inquiryId, "llegada_parcial", shipmentId, now, `Llegó: ${detail}.`);
        else if (input.status === "enviado_proveedor") await noticeForOrder(tx, inquiryId, "enviado_proveedor", shipmentId, now, `Salió: ${detail}.`);
      }
    }
    return { status: input.status, changed: true, orders: inquiryIds.length };
  });
}

/**
 * Tramo Japón → Miami: solo «Salió de Japón» y «Llegó a Miami». Los pedidos con unidades en el tramo reciben el hecho en su línea de tiempo («En camino»)
 * pero su etapa no pasa de «enviado por el proveedor»: el resto de la ruta la registra el despacho a Argentina.
 */
async function updateMiamiStatus(tx: Tx, sh: typeof shipments.$inferSelect, input: z.infer<typeof ShipmentStatusSchema>, actor: Actor, now: number) {
  if (input.status !== "enviado_proveedor" && input.status !== "recibido_origen") return fail(409, "order_rule", "Un envío a Miami solo registra la salida hacia Miami y la llegada a Miami; lo demás va en el despacho a Argentina.");
  const units = await tx.select({ t: importTransitParcels, purchaseId: costPurchaseItems.purchaseId }).from(importTransitParcels)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importTransitParcels.itemId)).where(eq(importTransitParcels.shipmentId, sh.id));
  if (!units.length) return fail(409, "order_rule", "El envío a Miami no tiene unidades: sumá al menos una antes de marcarlo.");
  const purchaseIds = [...new Set(units.map((u) => u.purchaseId))].sort();
  for (const id of purchaseIds) await lockKey(tx, `cost-purchase:${id}`);
  const dates = await tx.select({ orderedAt: costPurchases.orderedAt }).from(costPurchases).where(inArray(costPurchases.id, purchaseIds));
  if ([sh.sentAt, ...dates.map((p) => p.orderedAt)].some((at) => at !== null && at > input.occurredAt)) return fail(409, "order_rule", "La fecha no puede ser anterior a la compra o a una etapa ya registrada.");
  const shares = (await transitShares(tx, { shipmentIds: [sh.id] })).filter((r) => r.shipmentId === sh.id && r.orderLineId !== null && r.waiting > 0);
  const lines = shares.length ? await tx.select().from(inquiryLines).where(inArray(inquiryLines.id, shares.map((r) => r.orderLineId!))) : [];
  const inquiryIds = [...new Set(lines.map((l) => l.inquiryId))].sort();
  for (const id of inquiryIds) await trackLock(tx, id);
  await tx.update(shipments).set({ status: input.status, [DATE_COLUMN[input.status]]: input.occurredAt, ...(input.status === "recibido_origen" && !sh.sentAt ? { sentAt: input.occurredAt } : {}), updatedAt: now }).where(eq(shipments.id, sh.id));
  const label = MIAMI_LABEL[input.status];
  for (const inquiryId of inquiryIds) {
    const detail = shares.map((r) => ({ r, line: lines.find((l) => l.id === r.orderLineId)! })).filter((x) => x.line?.inquiryId === inquiryId).map((x) => `${x.r.waiting} × ${x.line.title}`).join(", ");
    await tx.insert(orderEvents).values({ inquiryId, kind: "shipment", publicText: `${label}: ${detail}.${input.publicNote ? ` ${input.publicNote}` : ""}`, internalText: `Envío a Miami ${sh.id} (${sh.label}) → ${input.status}`, occurredAt: input.occurredAt, createdAt: now, actorEmail: actor.email, opKey: `ship:${input.idempotencyKey}:${inquiryId}` });
    if (input.status === "enviado_proveedor") {
      let advanced = false;
      try { advanced = await advanceFromFacts(tx, inquiryId, "enviado_proveedor", input.occurredAt, actor, now, sh.id); } catch (e) { if (!(e instanceof SaleError)) throw e; }
      if (!advanced) await noticeForOrder(tx, inquiryId, "enviado_proveedor", sh.id, now, `Salió hacia Miami: ${detail}.`);
    }
  }
  return { status: input.status, changed: true, orders: inquiryIds.length };
}

/* ---------- Entregas parciales ---------- */

export const DeliverySchema = z.object({
  lines: z.array(z.object({ lineId: z.number().int().positive(), quantity: z.number({ error: "Escribí la cantidad." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.") })).min(1, "Elegí qué artículos se entregaron.").max(60),
  method: z.enum(["envio", "retiro"], { error: "Elegí si se envió o se retiró." }),
  deliveredAt: DATE,
  publicNote: TEXT(300),
  idempotencyKey: KEY,
});

/** Registra una entrega (parcial o total). Solo puede entregarse lo que ya está en Argentina y no fue entregado. El pedido pasa a «entregado» cuando no queda ninguna unidad por entregar. */
export async function recordDelivery(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()): Promise<{ replayed: boolean; complete: boolean }> {
  const input = parseOr400(DeliverySchema, body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const opKey = `${input.idempotencyKey}`;
    const [again] = await tx.select({ id: lineDeliveries.id }).from(lineDeliveries).where(eq(lineDeliveries.opKey, `${opKey}:${input.lines[0].lineId}`));
    if (again) return { replayed: true, complete: false };
    const track = await ensureTrack(tx, inquiryId, now);
    if (track.cancelledAt) return fail(409, "order_rule", "El pedido está cancelado.");
    const kind = track.kind as TrackKind;
    if (new Set(input.lines.map((l) => l.lineId)).size !== input.lines.length) return fail(400, "invalid_input", "Un artículo no puede repetirse en la misma entrega.");
    const progress = await lineProgress(tx, inquiryId);
    for (const l of input.lines) {
      const p = progress.find((x) => x.lineId === l.lineId);
      if (!p) return fail(404, "not_found", "Ese artículo no pertenece al pedido.");
      if (l.quantity > p.deliverable) return fail(409, "order_rule", `De «${p.title}» solo hay ${p.deliverable} ${p.deliverable === 1 ? "unidad lista" : "unidades listas"} para entregar (llegadas y sin entregar); querés entregar ${l.quantity}.`);
    }
    if (kind !== "stock") {
      const { confirmedMinor } = await paymentTotals(tx, inquiryId);
      const sena = senaFor(track.agreedMinor, kind, track.agreedUsdMinor);
      if (track.agreedMinor === null || sena === null) return fail(409, "order_rule", "Falta confirmar el importe acordado.");
      if (confirmedMinor < track.agreedMinor) return fail(409, "order_rule", `Antes de entregar tiene que estar confirmado el pago completo (${formatARS(track.agreedMinor)}); hay confirmado ${formatARS(confirmedMinor)}.`);
    }
    for (const l of input.lines) await tx.insert(lineDeliveries).values({ inquiryId, lineId: l.lineId, quantity: l.quantity, method: input.method, deliveredAt: input.deliveredAt, publicNote: input.publicNote, opKey: `${opKey}:${l.lineId}`, createdByEmail: actor.email, createdAt: now });
    const detail = input.lines.map((l) => `${l.quantity} × ${progress.find((x) => x.lineId === l.lineId)!.title}`).join(", ");
    await tx.insert(orderEvents).values({ inquiryId, kind: "delivery", publicText: `${input.method === "retiro" ? "Retiraste" : "Te enviamos"}: ${detail}.${input.publicNote ? ` ${input.publicNote}` : ""}`, internalText: null, occurredAt: input.deliveredAt, createdAt: now, actorEmail: actor.email });
    const after = await lineProgress(tx, inquiryId);
    const complete = after.every((l) => l.delivered >= l.quantity - (l.lost ?? 0));
    if (complete) {
      await advanceFromFacts(tx, inquiryId, "entregado", input.deliveredAt, actor, now, opKey);
    } else {
      await noticeForOrder(tx, inquiryId, "entrega_parcial", opKey, now, `Entrega registrada: ${detail}.`);
    }
    return { replayed: false, complete };
  });
}

/* ---------- Consultas para el panel ---------- */

export async function listShipments(db: Db) {
  const rows = await db.select().from(shipments).orderBy(desc(shipments.createdAt));
  if (!rows.length) return [];
  const items = await db.select({ si: shipmentItems, line: inquiryLines }).from(shipmentItems).innerJoin(inquiryLines, eq(inquiryLines.id, shipmentItems.lineId)).where(inArray(shipmentItems.shipmentId, rows.map((r) => r.id)));
  const imported = await txShipmentSummary(db, rows.map((r) => r.id));
  return rows.map((s) => {
    const purchases = imported.filter((i) => i.shipmentId === s.id);
    return { ...s, purchases, importedUnits: purchases.reduce((sum, p) => sum + p.quantity, 0),
      items: items.filter((i) => i.si.shipmentId === s.id).map((i) => ({ lineId: i.line.id, inquiryId: i.line.inquiryId, title: i.line.title, sku: i.line.sku, quantity: i.si.quantity })) };
  });
}

/** Cantidades de cada compra en su despacho, incluidas las excepciones al destino de reventa. */
export async function shipmentPurchaseContents(db: Db) {
  return db.select({
    shipmentId: importParcels.shipmentId, purchaseId: costPurchaseItems.purchaseId, itemId: costPurchaseItems.id, allocationId: importAllocations.id,
    quantity: importParcels.quantity, accepted: importParcels.accepted, destination: importAllocations.destination, missing: importParcels.missing, damaged: importParcels.damaged,
    parcelId: importParcels.id, revision: importParcels.revision, orderLineId: importAllocations.orderLineId, saleLineId: importAllocations.saleLineId, productId: costPurchaseItems.productId,
  }).from(importParcels).innerJoin(importAllocations, eq(importParcels.allocationId, importAllocations.id))
    .innerJoin(costPurchaseItems, eq(importAllocations.itemId, costPurchaseItems.id));
}

async function txShipmentSummary(db: Db, ids: string[]) {
  return db.select({ shipmentId: importParcels.shipmentId, purchaseId: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier, reference: costPurchases.reference,
    date: sql<number>`coalesce(${costPurchases.orderedAt}, ${costPurchases.purchasedAt})`.mapWith(Number), quantity: sql<number>`sum(${importParcels.quantity})::int` })
    .from(importParcels).innerJoin(importAllocations, eq(importParcels.allocationId, importAllocations.id))
    .innerJoin(costPurchaseItems, eq(importAllocations.itemId, costPurchaseItems.id)).innerJoin(costPurchases, eq(costPurchaseItems.purchaseId, costPurchases.id))
    .where(inArray(importParcels.shipmentId, ids)).groupBy(importParcels.shipmentId, costPurchases.id)
    .orderBy(costPurchases.purchasedAt, costPurchases.id);
}

/** Artículos comprados al proveedor con unidades sin enviar. */
export async function shippableLines(db: Db | Tx, wholesaleIds?: string[]) {
  const rows = await db.select({ line: inquiryLines, track: orderTracks, name: inquiries.contactName }).from(inquiryLines).innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiryLines.inquiryId)).innerJoin(inquiries, eq(inquiries.id, inquiryLines.inquiryId))
    .where(and(inArray(inquiryLines.fulfillment, ["encargo", "mayorista"]), sql`${orderTracks.cancelledAt} is null`,
      recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`),
      wholesaleIds ? and(eq(orderTracks.kind, "mayorista"), inArray(orderTracks.inquiryId, wholesaleIds)) : undefined));
  const out: Array<{ lineId: number; inquiryId: string; kind: TrackKind; name: string | null; title: string; sku: string; quantity: number; notShipped: number }> = [];
  const pendingChecks = rows.filter(row => row.track.kind === "mayorista" && !recordedSupplierPurchase(row.track));
  const checks = await listWholesaleLineChecks(db, pendingChecks.map(row => row.line.id));
  const deposits = new Map<string, boolean>();
  for (const r of rows) {
    const kind = r.track.kind as TrackKind;
    if (!recordedSupplierPurchase(r.track)) {
      if (!checks.get(r.line.id)?.ordered) continue;
      if (!deposits.has(r.track.inquiryId)) deposits.set(r.track.inquiryId, await hasWholesaleDeposit(db, r.track));
      if (!deposits.get(r.track.inquiryId)) continue;
    }
    const [used] = await db.select({ n: sql<number>`coalesce(sum(${shipmentItems.quantity}), 0)::int` }).from(shipmentItems).where(eq(shipmentItems.lineId, r.line.id));
    const [assigned] = await db.select({ n: sql<number>`coalesce(sum(${importAllocations.quantity}), 0)::int` }).from(importAllocations).where(eq(importAllocations.orderLineId, r.line.id));
    used.n += assigned.n;
    if (r.line.quantity - used.n > 0) out.push({ lineId: r.line.id, inquiryId: r.line.inquiryId, kind, name: r.name, title: r.line.title, sku: r.line.sku, quantity: r.line.quantity, notShipped: r.line.quantity - used.n });
  }
  return out;
}

const WholesaleDispatchSchema = NewShipmentSchema.extend({
  orderIds: z.array(z.string().min(1).max(80)).min(2, "Elegí al menos dos pedidos.").max(50),
});

export async function createWholesaleDispatch(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const input = parseOr400(WholesaleDispatchSchema, body);
  const orderIds = [...new Set(input.orderIds)].sort();
  if (orderIds.length !== input.orderIds.length) return fail(400, "invalid_input", "Seleccioná cada pedido una sola vez.");
  return db.transaction(async (tx) => {
    const dispatch = await createShipment(tx, input, actor, now);
    if (dispatch.replayed) return dispatch;
    await lockKey(tx, `shipment:${dispatch.id}`);
    for (const id of orderIds) await trackLock(tx, id);
    const lines = await shippableLines(tx, orderIds);
    const found = new Set(lines.map((line) => line.inquiryId));
    const missing = orderIds.find((id) => !found.has(id));
    if (missing) return fail(409, "order_rule", `El pedido ${missing} ya no tiene unidades disponibles para despachar.`);
    for (const line of lines) await setShipmentItem(tx, dispatch.id, { lineId: line.lineId, quantity: line.notShipped }, now);
    return dispatch;
  });
}

export { SHIPMENT_STATUSES, newId };
