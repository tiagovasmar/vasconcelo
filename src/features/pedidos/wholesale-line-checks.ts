import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings, importAllocations, inquiryLines, orderTracks } from "@/db/schema";
import { isRecordArchived } from "@/features/admin/record-archives";
import { SaleError } from "@/features/sales/errors";
import { rank, senaFor, type TrackKind } from "./etapas";
import { paymentTotals, trackLock } from "./service";

const prefix = "wholesale_line_check:";
const stateSchema = z.object({ ordered: z.boolean(), note: z.string().max(500) });
const inputSchema = z.object({
  lineId: z.number().int().positive(),
  version: z.number().int().nonnegative(),
  ordered: z.boolean().optional(),
  note: z.string().trim().max(500).optional(),
}).refine(({ ordered, note }) => ordered !== undefined || note !== undefined);

export type WholesaleLineCheck = z.infer<typeof stateSchema> & { version: number };
export const emptyWholesaleLineCheck: WholesaleLineCheck = { ordered: false, note: "", version: 0 };

function lineCheck(row?: { value: string; updatedAt: number }): WholesaleLineCheck {
  if (!row) return emptyWholesaleLineCheck;
  return { ...stateSchema.parse(JSON.parse(row.value)), version: row.updatedAt };
}

export async function listWholesaleLineChecks(db: Db | Tx, lineIds: number[]) {
  if (lineIds.length === 0) return new Map<number, WholesaleLineCheck>();
  const rows = await db.select().from(adminSettings).where(inArray(adminSettings.key, lineIds.map(id => prefix + id)));
  return new Map(rows.map(row => [Number(row.key.slice(prefix.length)), lineCheck(row)]));
}

/**
 * «Pedido al proveedor» de cada línea: se marca SOLO al asignarle unidades desde una compra (todas las unidades = pedida; algunas = parcial).
 * Las marcas manuales anteriores (cuando existía la casilla) se respetan como «marcado a mano antes» hasta que el dueño las quite.
 */
export type WholesaleLineOrderStatus = {
  assigned: number; quantity: number; ordered: boolean; legacy: boolean; fromStock: boolean; check: WholesaleLineCheck;
  /** Unidades compradas para el progreso: las asignadas desde compras (aunque vengan de varias), o la línea completa si quedó marcada a mano antes. Nunca se suman las dos. */
  bought: number;
  state: "comprado" | "parcial" | "sin_comprar";
};

/** Progreso de compra del pedido: «7 de 11 unidades compradas — 64%». */
export function boughtProgress(statuses: Iterable<WholesaleLineOrderStatus>) {
  let bought = 0;
  let total = 0;
  for (const s of statuses) { bought += s.bought; total += s.quantity; }
  return { bought, total, percent: total ? Math.floor((bought * 100) / total) : 0 };
}

export async function wholesaleLineOrderStatus(db: Db | Tx, lines: Array<{ id: number; quantity: number }>) {
  const out = new Map<number, WholesaleLineOrderStatus>();
  if (lines.length === 0) return out;
  const ids = lines.map(line => line.id);
  const [checks, own, allocated] = await Promise.all([
    listWholesaleLineChecks(db, ids),
    db.select({ id: inquiryLines.id }).from(inquiryLines).where(and(inArray(inquiryLines.id, ids), eq(inquiryLines.fulfillment, "stock"))),
    db.select({ lineId: importAllocations.orderLineId, n: sql<number>`coalesce(sum(${importAllocations.quantity}), 0)::int` }).from(importAllocations)
      .where(inArray(importAllocations.orderLineId, ids)).groupBy(importAllocations.orderLineId),
  ]);
  const byLine = new Map(allocated.map(row => [row.lineId, row.n]));
  // Lo que salió del stock propio no se compra: cuenta como cubierto.
  const fromStock = new Set(own.map(row => row.id));
  for (const line of lines) {
    const check = checks.get(line.id) ?? emptyWholesaleLineCheck;
    const assigned = fromStock.has(line.id) ? line.quantity : Math.min(line.quantity, byLine.get(line.id) ?? 0);
    const full = line.quantity > 0 && assigned >= line.quantity;
    const bought = full || check.ordered ? line.quantity : assigned;
    out.set(line.id, { assigned, quantity: line.quantity, ordered: full || check.ordered, legacy: check.ordered && !full, fromStock: fromStock.has(line.id), check, bought,
      state: line.quantity > 0 && bought >= line.quantity ? "comprado" : bought > 0 ? "parcial" : "sin_comprar" });
  }
  return out;
}

type OrderTrack = typeof orderTracks.$inferSelect;

export function recordedSupplierPurchase(track: OrderTrack) {
  const kind = track.kind as TrackKind;
  return rank(kind, track.stage) >= rank(kind, "comprado_proveedor");
}

export async function hasWholesaleDeposit(db: Db | Tx, track: OrderTrack) {
  const deposit = senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor);
  return deposit !== null && (await paymentTotals(db, track.inquiryId)).confirmedMinor >= deposit;
}

/** Los encargos y los pedidos con una compra ya registrada conservan su flujo anterior. */
export async function mayPackOrderLine(db: Db | Tx, track: OrderTrack, lineId: number) {
  if (recordedSupplierPurchase(track)) return true;
  if (track.kind !== "mayorista") return false;
  const checks = await listWholesaleLineChecks(db, [lineId]);
  // Una línea con unidades asignadas desde una compra ya está comprada al proveedor: no hace falta marcarla a mano.
  const ordered = checks.get(lineId)?.ordered === true
    || (await db.select({ id: importAllocations.id }).from(importAllocations).where(and(eq(importAllocations.orderLineId, lineId), sql`${importAllocations.quantity} > 0`)).limit(1)).length > 0;
  return ordered && await hasWholesaleDeposit(db, track);
}

export async function saveWholesaleLineCheck(db: Db, inquiryId: string, body: unknown, actorEmail: string, now = Date.now()) {
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el artículo y la nota interna (hasta 500 caracteres).");
  const { lineId, version, ordered, note } = parsed.data;
  // La marca ya no se pone a mano: sale de las unidades asignadas desde una compra. Solo se puede quitar una marca manual anterior.
  if (ordered === true) throw new SaleError(409, "order_rule", "«Pedido al proveedor» se marca solo al asignar las unidades desde una compra.");
  return db.transaction(async tx => {
    await trackLock(tx, inquiryId);
    const [track] = await tx.select({ kind: orderTracks.kind, cancelledAt: orderTracks.cancelledAt })
      .from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    const [line] = await tx.select({ id: inquiryLines.id }).from(inquiryLines)
      .where(and(eq(inquiryLines.id, lineId), eq(inquiryLines.inquiryId, inquiryId)));
    if (track?.kind !== "mayorista" || !line) throw new SaleError(404, "not_found", "El artículo no pertenece a este pedido mayorista.");
    if (track.cancelledAt !== null || await isRecordArchived(tx, "wholesale", inquiryId)) {
      throw new SaleError(409, "order_rule", "Este pedido está cancelado o eliminado.");
    }
    const key = prefix + lineId;
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, key));
    const current = lineCheck(row);
    const next = { ordered: ordered ?? current.ordered, note: note ?? current.note };
    if (next.ordered === current.ordered && next.note === current.note) return current;
    if (version !== current.version) throw new SaleError(409, "stale", "El producto cambió en otra pestaña. Recargá el pedido antes de editarlo.");
    const updatedAt = Math.max(now, current.version + 1);
    const values = { value: JSON.stringify(next), updatedAt, updatedByEmail: actorEmail };
    await tx.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return { ...next, version: updatedAt };
  });
}
