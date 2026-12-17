import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { costPurchaseItemMedia, costPurchaseItems, costPurchases } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { getReceiptStore } from "@/server/receipt-store";

/**
 * Fotos por renglón de compra (contrato con el Agente 3, `docs/CONTRATOS-IA-SINGLES.md` §3).
 * Todo va al almacén PRIVADO de comprobantes (nunca al bucket público de la tienda). Las capturas completas no se publican nunca.
 */
export type ItemMedia = typeof costPurchaseItemMedia.$inferSelect;
export type ItemMediaAiData = {
  originalName?: string; translatedName?: string; code?: string | null; variant?: string | null; language?: string | null; game?: string;
  kind?: string; boxSize?: string | null; grade?: string | null; grader?: string | null; certNumber?: string | null;
  reference?: string | null; store?: string | null; unitPriceOriginalMinor?: number | null; currency?: string;
  /** Qué eligió el dueño para el renglón: «single» (lo convierte el Agente 3), «tienda_pendiente» (falta alta en el catálogo), «interno». */
  intent?: "single" | "tienda_pendiente" | "interno" | null;
};

const MAX_EDGE_CAPTURE = 2400;
const MAX_EDGE_PRODUCT = 900;
export const storageKeyFor = (sha256: string) => `compra-foto-${sha256}`;
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** Fotos de una compra (todas las filas, ordenadas por renglón, unidad y rol). */
export async function listItemMedia(db: Db, purchaseId: string): Promise<ItemMedia[]> {
  return db.select().from(costPurchaseItemMedia).where(eq(costPurchaseItemMedia.purchaseId, purchaseId))
    .orderBy(asc(costPurchaseItemMedia.itemId), sql`coalesce(${costPurchaseItemMedia.unitIndex}, 0)`, asc(costPurchaseItemMedia.role), asc(costPurchaseItemMedia.id));
}

/** Bytes de una foto (solo servidor; privado). null si no existe. */
export async function readItemMedia(db: Db, mediaId: number): Promise<Buffer | null> {
  const found = await readItemMediaWithRow(db, mediaId);
  return found?.data ?? null;
}

export async function readItemMediaWithRow(db: Db, mediaId: number): Promise<{ row: ItemMedia; data: Buffer } | null> {
  if (!Number.isSafeInteger(mediaId) || mediaId <= 0) return null;
  const [row] = await db.select().from(costPurchaseItemMedia).where(eq(costPurchaseItemMedia.id, mediaId));
  if (!row) return null;
  const data = await getReceiptStore().get(row.storageKey);
  return data ? { row, data } : null;
}

/** Normaliza una imagen subida (orientación, tamaño máximo, sin metadatos EXIF/GPS) y la guarda una sola vez por contenido. */
async function storeImage(bytes: Buffer, maxEdge: number) {
  const meta = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata().catch(() => null);
  if (!meta?.width || !meta.height || (meta.pages ?? 1) > 1 || !["png", "jpeg", "webp"].includes(meta.format ?? "")) throw new SaleError(415, "invalid_input", "Usá fotos JPG, PNG o WebP.");
  const out = await sharp(bytes, { limitInputPixels: 64_000_000 }).rotate().resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
  const hash = sha(out.data);
  const store = getReceiptStore();
  if (!await store.get(storageKeyFor(hash))) await store.put(storageKeyFor(hash), out.data, "image/jpeg");
  return { sha256: hash, width: out.info.width, height: out.info.height, data: out.data };
}

const CropSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.01).max(1), h: z.number().min(0.01).max(1) });
const AiDataSchema = z.record(z.string(), z.union([z.string().max(200), z.number(), z.null()])).nullish();
export const CaptureManifest = z.object({
  items: z.array(z.object({
    /** Posición del renglón en la compra (0 = primer renglón, en el orden en que se guardaron). */
    position: z.number().int().min(0).max(99),
    photos: z.array(z.object({ crop: CropSchema, unitIndex: z.number().int().min(1).max(1000).nullable() })).max(20).default([]),
    aiData: AiDataSchema,
  })).min(1).max(100),
});

/**
 * Guarda UNA captura de la compra y los recortes de sus artículos, vinculados a los renglones. Idempotente: el archivo se guarda una vez por contenido y
 * cada fila (renglón + rol + sha256 + unidad) una sola vez; reintentar no duplica.
 */
export async function saveCaptureMedia(db: Db, purchaseId: string, capture: Buffer, manifestInput: unknown, actorEmail: string, now = Date.now()) {
  const manifest = CaptureManifest.safeParse(manifestInput);
  if (!manifest.success) throw new SaleError(400, "invalid_input", "Las fotos de la compra no tienen el formato esperado.");
  const [purchase] = await db.select({ id: costPurchases.id }).from(costPurchases).where(eq(costPurchases.id, purchaseId));
  if (!purchase) throw new SaleError(404, "not_found", "La compra no existe.");
  const items = await db.select({ id: costPurchaseItems.id, quantity: costPurchaseItems.quantity }).from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId)).orderBy(asc(costPurchaseItems.id));
  const stored = await storeImage(capture, MAX_EDGE_CAPTURE);
  const rows: (typeof costPurchaseItemMedia.$inferInsert)[] = [];
  for (const entry of manifest.data.items) {
    const item = items[entry.position];
    if (!item) throw new SaleError(400, "invalid_input", "Una foto apunta a un renglón que no existe en la compra.");
    const aiData = entry.aiData ?? null;
    rows.push({ purchaseId, itemId: item.id, unitIndex: null, role: "captura", storageKey: storageKeyFor(stored.sha256), sha256: stored.sha256, width: stored.width, height: stored.height,
      mime: "image/jpeg", crop: null, source: "proveedor_referencia", aiData, createdAt: now, createdByEmail: actorEmail });
    for (const p of entry.photos) {
      if (p.unitIndex !== null && p.unitIndex > item.quantity) continue;
      const left = Math.floor(p.crop.x * stored.width), top = Math.floor(p.crop.y * stored.height);
      const width = Math.min(stored.width - left, Math.max(8, Math.round(p.crop.w * stored.width)));
      const height = Math.min(stored.height - top, Math.max(8, Math.round(p.crop.h * stored.height)));
      if (width < 8 || height < 8) continue;
      const cut = await sharp(stored.data).extract({ left, top, width, height }).toBuffer();
      const photo = await storeImage(cut, MAX_EDGE_PRODUCT);
      rows.push({ purchaseId, itemId: item.id, unitIndex: p.unitIndex, role: "producto", storageKey: storageKeyFor(photo.sha256), sha256: photo.sha256, width: photo.width, height: photo.height,
        mime: "image/jpeg", crop: p.crop, source: "proveedor_referencia", aiData, captureSha256: stored.sha256, createdAt: now, createdByEmail: actorEmail });
    }
  }
  const inserted = rows.length ? await db.insert(costPurchaseItemMedia).values(rows).onConflictDoNothing().returning({ id: costPurchaseItemMedia.id }) : [];
  return { capture: stored.sha256, saved: inserted.length, replayed: inserted.length === 0 };
}

/**
 * Agrega o reemplaza la foto de un renglón (o de un ejemplar, con `unitIndex`) con una foto propia. La anterior de ese mismo lugar se quita de la lista
 * (el archivo queda en el almacén privado si otra fila lo usa). Conserva lo que la IA había leído del renglón.
 */
export async function replaceItemPhoto(db: Db, input: { itemId: number; unitIndex: number | null; bytes: Buffer }, actorEmail: string, now = Date.now()) {
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, input.itemId));
  if (!item) throw new SaleError(404, "not_found", "El renglón no existe.");
  if (input.unitIndex !== null && (input.unitIndex < 1 || input.unitIndex > item.quantity)) throw new SaleError(400, "invalid_input", `El ejemplar debe ser de 1 a ${item.quantity}.`);
  const photo = await storeImage(input.bytes, 1600);
  return db.transaction(async (tx) => {
    await lockKey(tx, `cost-purchase:${item.purchaseId}`);
    const place = and(eq(costPurchaseItemMedia.itemId, item.id), eq(costPurchaseItemMedia.role, "producto"),
      input.unitIndex === null ? isNull(costPurchaseItemMedia.unitIndex) : eq(costPurchaseItemMedia.unitIndex, input.unitIndex));
    const previous = await tx.select().from(costPurchaseItemMedia).where(place);
    const [anyRow] = await tx.select({ aiData: costPurchaseItemMedia.aiData }).from(costPurchaseItemMedia).where(eq(costPurchaseItemMedia.itemId, item.id)).limit(1);
    const same = previous.find((p) => p.sha256 === photo.sha256);
    if (same) return { id: same.id, replayed: true };
    if (previous.length) await tx.delete(costPurchaseItemMedia).where(inArray(costPurchaseItemMedia.id, previous.map((p) => p.id)));
    const [row] = await tx.insert(costPurchaseItemMedia).values({ purchaseId: item.purchaseId, itemId: item.id, unitIndex: input.unitIndex, role: "producto",
      storageKey: storageKeyFor(photo.sha256), sha256: photo.sha256, width: photo.width, height: photo.height, mime: "image/jpeg", crop: null,
      source: "foto_propia", aiData: anyRow?.aiData ?? null, createdAt: now, createdByEmail: actorEmail }).returning({ id: costPurchaseItemMedia.id });
    return { id: row.id, replayed: false, replaced: previous.length };
  });
}

/**
 * Foto del anuncio del proveedor (importación desde planilla): la guarda como foto de referencia del ejemplar o del renglón, SIN marcarla como propia
 * (el dueño está autorizado a usar las fotos de sus proveedores). Idempotente por contenido y lugar.
 */
export async function saveSupplierPhoto(db: Db, input: { itemId: number; unitIndex: number | null; bytes: Buffer; aiData?: ItemMediaAiData | null }, actorEmail: string, now = Date.now()) {
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, input.itemId));
  if (!item) throw new SaleError(404, "not_found", "El renglón no existe.");
  const photo = await storeImage(input.bytes, MAX_EDGE_PRODUCT * 2);
  const place = and(eq(costPurchaseItemMedia.itemId, item.id), eq(costPurchaseItemMedia.role, "producto"),
    input.unitIndex === null ? isNull(costPurchaseItemMedia.unitIndex) : eq(costPurchaseItemMedia.unitIndex, input.unitIndex));
  const previous = await db.select().from(costPurchaseItemMedia).where(place);
  const same = previous.find((p) => p.sha256 === photo.sha256);
  if (same) return { id: same.id, replayed: true };
  const [row] = await db.insert(costPurchaseItemMedia).values({ purchaseId: item.purchaseId, itemId: item.id, unitIndex: input.unitIndex, role: "producto",
    storageKey: storageKeyFor(photo.sha256), sha256: photo.sha256, width: photo.width, height: photo.height, mime: "image/jpeg", crop: null,
    source: "proveedor_referencia", aiData: input.aiData ?? null, createdAt: now, createdByEmail: actorEmail }).onConflictDoNothing().returning({ id: costPurchaseItemMedia.id });
  return { id: row?.id ?? null, replayed: !row };
}
