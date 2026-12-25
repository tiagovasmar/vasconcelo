import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings, importDispatchOperations, importTransitParcels, shipments } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { updateShipmentCosts } from "@/features/pedidos/envios";
import { SaleError } from "@/features/sales/errors";
import { weightRate, type WeightRate } from "@/lib/miami-weight";
import { createDispatchFromLines, itemStates } from "./dispatch-lines";

/**
 * Tramo Miami → Argentina cargado desde el mismo envío a Miami (decisión del dueño, 23/12/2026): se paga por kilo, todo incluido.
 * Antes de que llegue a Miami, el peso y la tarifa quedan anotados y no suman a ningún costo. Con la mercadería en Miami se crea el despacho a Argentina
 * con las unidades de ESTE envío que siguen esperando (todas, o las que el dueño elija: el resto queda para otro despacho) y el flete por kilo ya cargado, todo en una transacción.
 */
export type NextLeg = WeightRate & { rateText: string | null; dispatchIds: string[] };
const nextKey = (id: string) => `miami_next:${id}`;

export async function nextLegs(db: Db, ids: string[]): Promise<Map<string, NextLeg>> {
  const rows = ids.length ? await db.select().from(adminSettings).where(inArray(adminSettings.key, ids.map(nextKey))) : [];
  return new Map(rows.map((r) => [r.key.slice(nextKey("").length), JSON.parse(r.value) as NextLeg]));
}

const Body = z.object({
  shipmentId: z.string().trim().min(1).max(80), kg: z.string().trim(), price: z.string().trim(), freightRateText: z.string().trim().max(30).nullish(),
  dispatch: z.boolean().default(false),
  lines: z.array(z.object({ itemId: z.number().int().positive(), quantity: z.number().int("Usá cantidades enteras.").min(0).max(1_000_000) })).max(300).optional(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Falta la clave de la operación."),
});

export async function saveNextLeg(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const input = Body.safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", input.error.issues[0].message);
  const v = input.data, weight = weightRate(v.kg, v.price);
  if (!weight) throw new SaleError(400, "invalid_input", "Revisá el peso en kg y la tarifa por kilo.");
  return db.transaction(async (tx) => {
    const inner = tx as unknown as Db;
    await lockKey(tx, `shipment:${v.shipmentId}`);
    const [leg] = await tx.select().from(shipments).where(eq(shipments.id, v.shipmentId));
    if (!leg || leg.leg !== "miami") throw new SaleError(404, "not_found", "El envío a Miami no existe.");
    const [replay] = v.dispatch ? await tx.select({ id: importDispatchOperations.shipmentId }).from(importDispatchOperations).where(eq(importDispatchOperations.operationKey, v.idempotencyKey)) : [];
    if (replay) return { id: replay.id, replayed: true };
    const dispatchIds = (await nextLegs(inner, [leg.id])).get(leg.id)?.dispatchIds ?? [];
    let created: string | null = null;
    if (v.dispatch) {
      if (leg.status !== "recibido_origen") throw new SaleError(409, "order_rule", "Registrá primero la llegada a Miami.");
      const waiting = (await tx.select().from(importTransitParcels).where(eq(importTransitParcels.shipmentId, leg.id))).filter((t) => t.quantity > t.forwarded);
      if (!waiting.length) throw new SaleError(409, "order_rule", "Este envío ya no tiene unidades esperando en Miami.");
      const chosen = v.lines
        ? v.lines.filter((l) => l.quantity > 0)
        : waiting.map((t) => ({ itemId: t.itemId, quantity: t.quantity - t.forwarded }));
      if (!chosen.length) throw new SaleError(400, "invalid_input", "Elegí al menos una unidad para despachar.");
      if (new Set(chosen.map((l) => l.itemId)).size !== chosen.length) throw new SaleError(400, "invalid_input", "Hay un producto repetido.");
      for (const l of chosen) {
        const t = waiting.find((x) => x.itemId === l.itemId);
        if (!t || l.quantity > t.quantity - t.forwarded) throw new SaleError(409, "order_rule", "Hay más unidades de las que esperan en Miami. Recargá la página.");
      }
      const states = await itemStates(tx, chosen.map((l) => l.itemId));
      const label = `Miami → Argentina · ${leg.label}`.slice(0, 74) + (dispatchIds.length ? ` (${dispatchIds.length + 1})` : "");
      const out = await createDispatchFromLines(inner, { label, idempotencyKey: v.idempotencyKey, fromLeg: leg.id,
        lines: chosen.map((l) => ({ ...l, expectedPending: states.find((s) => s.item.id === l.itemId)!.pending })) }, actor, now);
      await updateShipmentCosts(inner, out.id, { method: "miami_kg", kg: v.kg, price: v.price, freightRateText: v.freightRateText ?? null }, now, actor.email);
      created = out.id;
    }
    const value = JSON.stringify({ ...weight, rateText: v.freightRateText ?? null, dispatchIds: created ? [...dispatchIds, created] : dispatchIds } satisfies NextLeg);
    const values = { value, updatedAt: now, updatedByEmail: actor.email };
    await tx.insert(adminSettings).values({ key: nextKey(leg.id), ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return { id: created, replayed: false };
  });
}
