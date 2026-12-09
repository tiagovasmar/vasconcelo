import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { orderEvents, orderTracks } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived } from "@/features/admin/record-archives";
import { SaleError } from "@/features/sales/errors";
import { trackLock } from "./service";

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
