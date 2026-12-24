import { eq, like } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings, costPurchases } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

/**
 * Desde qué fecha de compra se cuenta el stock en camino (pedido del dueño, 24/12/2026). Las compras anteriores se cargaron cuando todavía no se
 * separaba el stock propio de lo de los pedidos: muchas ya se entregaron y siguen figurando libres. No se borran ni se tocan: solo no suman.
 */
export const INCOMING_SINCE_KEY = "stock_en_camino.desde";
export const INCOMING_SINCE_DEFAULT = "2026-12-12";

const day = z.string().regex(/^20\d{2}-\d{2}-\d{2}$/, "Elegí una fecha.")
  .refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, "Esa fecha no existe.");

export async function getIncomingSince(db: Db): Promise<string> {
  const [row] = await db.select({ value: adminSettings.value }).from(adminSettings).where(eq(adminSettings.key, INCOMING_SINCE_KEY));
  const saved = day.safeParse(row?.value);
  return saved.success ? saved.data : INCOMING_SINCE_DEFAULT;
}

/** Compras que el dueño destildó a mano: una fila por compra, así dos cambios a la vez no se pisan. */
const OFF = "stock_en_camino.quitada:";

export async function getRemovedPurchases(db: Db): Promise<Set<string>> {
  const rows = await db.select({ key: adminSettings.key }).from(adminSettings).where(like(adminSettings.key, "stock\\_en\\_camino.quitada:%"));
  return new Set(rows.map((r) => r.key.slice(OFF.length)));
}

/** Saca una compra del stock en camino o la vuelve a contar. No toca la compra, sus despachos ni el stock. */
export async function setPurchaseCounted(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = z.object({ purchaseId: z.string().min(1).max(80), counted: z.boolean() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí una compra.");
  const { purchaseId, counted } = parsed.data, key = OFF + purchaseId;
  if (counted) await db.delete(adminSettings).where(eq(adminSettings.key, key));
  else {
    const [p] = await db.select({ id: costPurchases.id }).from(costPurchases).where(eq(costPurchases.id, purchaseId));
    if (!p) throw new SaleError(404, "not_found", "Esa compra no existe.");
    await db.insert(adminSettings).values({ key, value: "1", updatedAt: now, updatedByEmail: email }).onConflictDoNothing();
  }
  return { purchaseId, counted };
}

export async function setIncomingSince(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = z.object({ since: day }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Elegí una fecha.");
  const values = { value: parsed.data.since, updatedAt: now, updatedByEmail: email };
  await db.insert(adminSettings).values({ key: INCOMING_SINCE_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return { since: parsed.data.since };
}
