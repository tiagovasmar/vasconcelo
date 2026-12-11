import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { inquiryLines, lineDeliveries, orderEvents, orderTracks } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived } from "@/features/admin/record-archives";
import { SaleError } from "@/features/sales/errors";
import { lineProgress, trackLock } from "./service";

/**
 * «Pedido entregado al cliente» de un pedido mayorista: una marca del dueño, independiente del pago y de la etapa logística.
 * - Marcar guarda la fecha y hora (por defecto, ahora; se puede corregir). Desmarcar la borra. Cada cambio queda en el historial del pedido (solo interno).
 * - No avisa al cliente, no cambia la etapa, no toca stock ni pagos.
 * - El pedido pasa a «Finalizados» solo con pago completo Y entrega (ver `wholesaleSection`).
 */
const Schema = z.object({
  delivered: z.boolean(),
  deliveredAt: z.number().int().positive().optional(),
  version: z.number().int().nonnegative(),
});

const DAY = 86_400_000;
const fmt = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" }).format(ms);

export async function setCustomerDelivery(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Schema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá la fecha de entrega.");
  const { delivered, version } = parsed.data;
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (track?.kind !== "mayorista") throw new SaleError(404, "not_found", "Pedido mayorista no encontrado.");
    if (track.cancelledAt !== null) throw new SaleError(409, "order_rule", "El pedido está cancelado: no se marca la entrega.");
    if (await isRecordArchived(tx, "wholesale", inquiryId)) throw new SaleError(409, "order_rule", "El pedido está en Eliminados. Restauralo antes de marcar la entrega.");
    const at = delivered ? parsed.data.deliveredAt ?? now : null;
    if (at !== null && (at > now + DAY || at < track.createdAt - DAY)) throw new SaleError(400, "invalid_input", "La fecha de entrega tiene que ser posterior al pedido y no puede ser futura.");
    if (at === track.customerDeliveredAt) return { delivered: at !== null, deliveredAt: at, changed: false, version: track.updatedAt };
    if (version !== track.updatedAt) throw new SaleError(409, "stale", "El pedido cambió en otra pestaña. Recargá la página antes de marcar la entrega.");
    const updatedAt = Math.max(now, track.updatedAt + 1);
    await tx.update(orderTracks).set({ customerDeliveredAt: at, customerDeliveredByEmail: at === null ? null : actor.email, updatedAt }).where(eq(orderTracks.inquiryId, inquiryId));
    const text = at === null ? "Entrega al cliente desmarcada (vuelve a «pendiente de entrega»)."
      : track.customerDeliveredAt === null ? `Pedido entregado al cliente el ${fmt(at)}.`
      : `Fecha de entrega corregida: ${fmt(track.customerDeliveredAt)} → ${fmt(at)}.`;
    await tx.insert(orderEvents).values({ inquiryId, kind: "delivery", internalText: text, occurredAt: at ?? now, createdAt: now, actorEmail: actor.email });
    return { delivered: at !== null, deliveredAt: at, changed: true, version: updatedAt };
  });
}

/* ---------- Entregas parciales por producto (11/12/2026) ---------- */

/**
 * «Registrar entrega parcial» de un pedido mayorista: qué productos, cuántas unidades de cada uno, fecha y nota opcional. Reutiliza `line_deliveries`
 * (la misma tabla de entregas por artículo de encargos y compras): lo entregado ahí ya lo respetan la corrección de productos y el seguimiento.
 * - Cantidades enteras y positivas, sin superar lo pendiente (pedido − entregado − perdido). Se valida acá, dentro de la transacción con el pedido bloqueado.
 * - Una clave por intento: un doble toque o un reintento con la misma clave devuelve «ya estaba registrado» y no suma unidades.
 * - No toca pagos, saldo ni cobros, ni stock (la venta mayorista es por encargo: no sale del stock minorista), no avisa al cliente y no cambia la etapa.
 * - Cuando ya no queda nada pendiente, marca «Pedido entregado al cliente» con la fecha de la última entrega (si ya estaba marcado, se conserva).
 */
const PartialSchema = z.object({
  lines: z.array(z.object({
    lineId: z.number().int().positive(),
    quantity: z.number({ error: "Escribí la cantidad." }).int("La cantidad tiene que ser un número entero.").positive("La cantidad tiene que ser mayor que cero."),
  })).min(1, "Elegí al menos un producto y cuántas unidades entregaste.").max(60),
  deliveredAt: z.number({ error: "Elegí la fecha de la entrega." }).int().positive(),
  note: z.string().trim().max(300, "La nota admite hasta 300 caracteres.").nullish().transform((v) => v || null),
  idempotencyKey: z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/),
});

export async function recordWholesalePartialDelivery(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = PartialSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la entrega.");
  const input = parsed.data;
  const prefix = `wdl:${input.idempotencyKey}:`;
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [again] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, `${prefix}evento`)).limit(1);
    if (again) return { replayed: true, complete: false };
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (track?.kind !== "mayorista") throw new SaleError(404, "not_found", "Pedido mayorista no encontrado.");
    if (track.cancelledAt !== null) throw new SaleError(409, "order_rule", "El pedido está cancelado: no se registran entregas.");
    if (await isRecordArchived(tx, "wholesale", inquiryId)) throw new SaleError(409, "order_rule", "El pedido está en Eliminados. Restauralo antes de registrar una entrega.");
    if (input.deliveredAt > now + DAY || input.deliveredAt < track.createdAt - DAY) throw new SaleError(400, "invalid_input", "La fecha de entrega tiene que ser posterior al pedido y no puede ser futura.");
    if (new Set(input.lines.map((l) => l.lineId)).size !== input.lines.length) throw new SaleError(400, "invalid_input", "Un producto no puede repetirse en la misma entrega.");
    const progress = await lineProgress(tx, inquiryId);
    for (const l of input.lines) {
      const p = progress.find((x) => x.lineId === l.lineId);
      if (!p) throw new SaleError(404, "not_found", "Ese producto no pertenece al pedido.");
      const pending = Math.max(0, p.quantity - (p.lost ?? 0) - p.delivered);
      if (l.quantity > pending) throw new SaleError(409, "order_rule", pending === 0
        ? `«${p.title}» ya está entregado por completo.`
        : `De «${p.title}» quedan ${pending} ${pending === 1 ? "unidad pendiente" : "unidades pendientes"}; querés entregar ${l.quantity}.`);
    }
    for (const l of input.lines) await tx.insert(lineDeliveries).values({ inquiryId, lineId: l.lineId, quantity: l.quantity, method: "retiro", deliveredAt: input.deliveredAt,
      publicNote: input.note, opKey: `${prefix}${l.lineId}`, createdByEmail: actor.email, createdAt: now });
    const detail = input.lines.map((l) => `${l.quantity} × ${progress.find((x) => x.lineId === l.lineId)!.title}`).join(", ");
    const after = await lineProgress(tx, inquiryId);
    const complete = after.length > 0 && after.every((l) => l.delivered >= l.quantity - (l.lost ?? 0));
    await tx.insert(orderEvents).values({ inquiryId, kind: "delivery", occurredAt: input.deliveredAt, createdAt: now, actorEmail: actor.email, opKey: `${prefix}evento`,
      internalText: `${complete ? "Entrega final" : "Entrega parcial"}: ${detail}.${input.note ? ` Nota: ${input.note}` : ""}` });
    let markedDelivered = false;
    if (complete && track.customerDeliveredAt === null) {
      const [last] = await tx.select({ at: lineDeliveries.deliveredAt }).from(lineDeliveries).where(eq(lineDeliveries.inquiryId, inquiryId)).orderBy(desc(lineDeliveries.deliveredAt)).limit(1);
      const at = last?.at ?? input.deliveredAt;
      await tx.update(orderTracks).set({ customerDeliveredAt: at, customerDeliveredByEmail: actor.email, updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
      await tx.insert(orderEvents).values({ inquiryId, kind: "delivery", internalText: `Pedido entregado al cliente el ${fmt(at)} (se entregaron todas las unidades).`, occurredAt: at, createdAt: now, actorEmail: actor.email });
      markedDelivered = true;
    } else {
      await tx.update(orderTracks).set({ updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
    }
    return { replayed: false, complete, markedDelivered };
  });
}

export type WholesaleDeliveryBatch = { key: string; deliveredAt: number; createdAt: number; createdByEmail: string; note: string | null; items: Array<{ title: string; quantity: number }> };

/** Historial de entregas del pedido, agrupadas por operación (una entrega puede llevar varios productos). La más reciente primero. */
export async function wholesaleDeliveryHistory(db: Db, inquiryId: string): Promise<WholesaleDeliveryBatch[]> {
  const rows = await db.select({ d: lineDeliveries, title: inquiryLines.title }).from(lineDeliveries).innerJoin(inquiryLines, eq(inquiryLines.id, lineDeliveries.lineId))
    .where(eq(lineDeliveries.inquiryId, inquiryId)).orderBy(desc(lineDeliveries.deliveredAt), desc(lineDeliveries.id));
  const batches = new Map<string, WholesaleDeliveryBatch>();
  for (const { d, title } of rows) {
    const key = d.opKey.slice(0, d.opKey.lastIndexOf(":"));
    const batch = batches.get(key) ?? { key, deliveredAt: d.deliveredAt, createdAt: d.createdAt, createdByEmail: d.createdByEmail, note: d.publicNote, items: [] };
    batch.items.push({ title, quantity: d.quantity });
    batches.set(key, batch);
  }
  return [...batches.values()];
}
