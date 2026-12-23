import { eq, inArray, like } from "drizzle-orm";
import { z } from "zod";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

/**
 * Tamaño de cada producto para repartir el envío (decisión del dueño, 23/12/2026: el envío va en proporción al tamaño, no por unidad).
 * La medida es la cantidad de cartas que ocupa: sale del contenido del catálogo (30 sobres × 5 cartas = 150). Donde el contenido no alcanza
 * (figuras, cajas especiales, cartas graduadas) se usa un estimado rotulado, y el dueño puede corregir cualquiera.
 */
export type ProductSize = { cards: number; source: "contenido" | "estimado" | "tuyo" };
export type SizeMap = ReadonlyMap<string, number>;
const NONE: SizeMap = new Map();
const COMMON_BOX = 150, GRADED = 20;
const prefix = "product_size:";
const frozenKey = (shipmentId: string) => `dispatch_sizes:${shipmentId}`;
const byId = new Map(catalog.products.map((p) => [p.id, p]));

export function defaultSize(productId: string): ProductSize {
  const p = byId.get(productId);
  if (!p) return { cards: /-(pcg|psa|bgs|cgc)-\d/.test(productId) ? GRADED : productId.startsWith("single") ? 1 : COMMON_BOX, source: "estimado" };
  const perPack = p.contents.find((c) => /^cartas por sobre/i.test(c.label))?.quantity;
  const packs = p.contents.filter((c) => /^sobres?$/i.test(c.unit ?? ""));
  if (p.kind === "single") return { cards: 1, source: "contenido" };
  if (p.kind === "booster" && perPack) return { cards: perPack, source: "contenido" };
  if (p.kind === "box" && perPack && packs[0]?.quantity) return { cards: packs[0].quantity * perPack, source: "contenido" };
  const sum = packs.reduce((n, c) => n + (c.quantity ?? 1) * Number(/(\d+) cartas/.exec(`${c.label} ${c.note ?? ""}`)?.[1] ?? perPack ?? 5), 0)
    + p.contents.filter((c) => /mazo/i.test(c.unit ?? "")).reduce((n, c) => n + (c.quantity ?? 1) * 60, 0);
  const floor = p.kind === "box" || p.kind === "special-box" ? COMMON_BOX : p.kind === "kit" ? 60 : p.kind === "booster" ? 5 : 10;
  return { cards: Math.max(sum, floor), source: "estimado" };
}

export const sizeOf = (productId: string, own: SizeMap = NONE) => own.get(productId) ?? defaultSize(productId).cards;
export const sizeInfo = (productId: string, own: SizeMap = NONE): ProductSize => own.has(productId) ? { cards: own.get(productId)!, source: "tuyo" } : defaultSize(productId);

/** Tamaños corregidos por el dueño. */
export async function loadSizes(q: Db | Tx): Promise<SizeMap> {
  const rows = await q.select().from(adminSettings).where(like(adminSettings.key, `${prefix.replace("_", "\\_")}%`));
  return new Map(rows.map((r) => [r.key.slice(prefix.length), Number(r.value)]));
}

export async function saveProductSize(db: Db, body: unknown, email: string) {
  const input = z.object({ productId: z.string().min(1).max(120), cards: z.number().int().min(1).max(100_000).nullable() }).safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", "Escribí el tamaño con un número entero mayor que cero.");
  const { productId, cards } = input.data, key = prefix + productId;
  if (cards === null || cards === defaultSize(productId).cards) await db.delete(adminSettings).where(eq(adminSettings.key, key));
  else {
    const values = { value: String(cards), updatedAt: Date.now(), updatedByEmail: email };
    await db.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  }
  return { ok: true };
}

/** Al cerrar los costos de una compra, sus despachos conservan los tamaños usados: corregir un tamaño después no cambia un costo cerrado. */
export async function freezeDispatchSizes(tx: Tx, splits: Iterable<{ shipmentId: string; rows: { productId: string }[] }>, email: string, now: number) {
  const own = await loadSizes(tx);
  for (const s of splits) {
    await lockKey(tx, `setting:${frozenKey(s.shipmentId)}`);
    const value = JSON.stringify(Object.fromEntries(s.rows.map((r) => [r.productId, sizeOf(r.productId, own)])));
    await tx.insert(adminSettings).values({ key: frozenKey(s.shipmentId), value, updatedAt: now, updatedByEmail: email }).onConflictDoNothing();
  }
}
export async function frozenDispatchSizes(q: Db | Tx, ids: string[]): Promise<Map<string, SizeMap>> {
  const rows = ids.length ? await q.select().from(adminSettings).where(inArray(adminSettings.key, ids.map(frozenKey))) : [];
  return new Map(rows.map((r) => [r.key.slice(frozenKey("").length), new Map(Object.entries(JSON.parse(r.value) as Record<string, number>))]));
}
