import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { orderEvents, orderTracks } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived } from "@/features/admin/record-archives";
import { SaleError } from "@/features/sales/errors";
import { trackLock } from "./service";

/**
 * «Pedido preparado»: el dueño marca que el pedido ya está armado (para entregar o despachar al cliente).
 * - Vale para cualquier pedido y es independiente del pago, de la entrega y de la etapa: un pedido puede estar preparado y sin pagar.
 * - Marcar guarda fecha, hora y quién; desmarcar lo borra. Cada cambio queda en el historial interno (sin texto para el cliente).
 * - No avisa al cliente, no cambia la etapa, no toca stock, pagos ni costos.
 * - El destino es explícito (marcar o desmarcar): repetir la misma acción no cambia nada, así que la casilla de la lista no necesita versión.
 */
const Schema = z.object({ prepared: z.boolean() });
const fmt = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short", timeStyle: "short" }).format(ms);

export async function setOrderPrepared(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Schema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Indicá si el pedido está preparado.");
  const { prepared } = parsed.data;
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (!track) throw new SaleError(404, "not_found", "Pedido no encontrado.");
    if ((track.preparedAt !== null) === prepared) return { prepared, preparedAt: track.preparedAt, changed: false };
    if (prepared && track.cancelledAt !== null) throw new SaleError(409, "order_rule", "El pedido está cancelado: no se marca como preparado.");
    if (track.kind === "mayorista" && await isRecordArchived(tx, "wholesale", inquiryId)) throw new SaleError(409, "order_rule", "El pedido está en Eliminados. Restauralo antes de cambiarlo.");
    const at = prepared ? now : null;
    await tx.update(orderTracks).set({ preparedAt: at, preparedByEmail: prepared ? actor.email : null, updatedAt: Math.max(now, track.updatedAt + 1) }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "prepared", occurredAt: now, createdAt: now, actorEmail: actor.email,
      internalText: prepared ? `Pedido marcado como preparado el ${fmt(now)}.` : `Se quitó la marca «Pedido preparado» (estaba desde el ${fmt(track.preparedAt!)}).` });
    return { prepared, preparedAt: at, changed: true };
  });
}
