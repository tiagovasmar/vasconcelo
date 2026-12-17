import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { costPurchaseItems, costPurchases, importDocuments, internalArticles } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { isInternalProduct } from "@/features/importaciones/internal-articles";
import { getReceiptStore } from "@/server/receipt-store";
import { listItemMedia } from "@/features/importaciones/item-media";
import type { Crop } from "./fotos";

/**
 * De dónde salen las fotos y el texto de cada unidad de una compra:
 *  1. Fotos por renglón ya recortadas. El recuadro guardado corresponde a la captura original.
 *  2. Adjuntos de imagen de la compra (`import_documents`, compras antiguas). No están asociados a un renglón: si hay tantas imágenes como unidades se
 *     proponen en orden (el panel lo avisa para revisarlo); si hay una sola imagen, es una captura compartida y la IA busca cada carta por su descripción.
 *  3. Texto: nombre del artículo interno o del producto del renglón (+ código y nota), más lo que la IA del Agente 1 leyó del renglón (`ai_data`).
 */
export type SourcePhoto = {
  origin: "renglon" | "adjunto";
  /** Clave en el almacén PRIVADO (no se copia: el single referencia el mismo original). */
  privateKey: string;
  mime: string;
  crop: Crop | null;
  photoSource: "proveedor_referencia" | "foto_propia";
  /** true = foto compartida por varias unidades (captura con varios artículos). */
  shared: boolean;
  /** Asignada por orden (adjuntos sin renglón): el panel pide revisarla. */
  byOrder: boolean;
};
export type UnitSource = { itemId: number; unitIndex: number; text: string | null; photos: SourcePhoto[] };
export type ItemSource = { itemId: number; productId: string; title: string; quantity: number; isCard: boolean; units: UnitSource[] };

export const readMedia = (privateKey: string) => getReceiptStore().get(privateKey);

const aiText = (d: Record<string, unknown> | null) => {
  if (!d) return "";
  const pick = ["originalName", "translatedName", "variant", "grader", "grade", "certNumber", "language"].map((k) => d[k]).filter((v): v is string | number => typeof v === "string" || typeof v === "number");
  return pick.join(" · ");
};

export async function purchaseSources(db: Db, purchaseId: string): Promise<{ purchase: typeof costPurchases.$inferSelect | null; items: ItemSource[]; attachments: number; warnings: string[] }> {
  const [purchase] = await db.select().from(costPurchases).where(eq(costPurchases.id, purchaseId));
  if (!purchase) return { purchase: null, items: [], attachments: 0, warnings: [] };
  const items = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId)).orderBy(asc(costPurchaseItems.id));
  const internalIds = items.map((i) => i.productId).filter(isInternalProduct);
  const internal = internalIds.length ? await db.select().from(internalArticles).where(inArray(internalArticles.id, internalIds)) : [];
  const media = await listItemMedia(db, purchaseId);
  const docs = (await db.select().from(importDocuments).where(eq(importDocuments.purchaseId, purchaseId)).orderBy(asc(importDocuments.createdAt), asc(importDocuments.id)))
    .filter((d) => d.mime.startsWith("image/"));
  const warnings: string[] = [];
  const out: ItemSource[] = items.map((item) => {
    const article = internal.find((a) => a.id === item.productId);
    const product = catalog.products.find((p) => p.id === item.productId);
    const title = article?.title ?? product?.title ?? item.productId;
    const baseText = [article ? [article.title, article.code, article.note].filter(Boolean).join(" · ") : title].join("");
    const isCard = article ? article.category === "carta" : false;
    const units: UnitSource[] = [];
    for (let unit = 1; unit <= item.quantity; unit++) {
      const own = media.filter((m) => m.itemId === item.id && (m.unitIndex === unit || (m.unitIndex === null && item.quantity === 1)));
      const shared = media.filter((m) => m.itemId === item.id && m.unitIndex === null && item.quantity > 1);
      const rows = own.length ? own : shared;
      const chosen = rows.filter((m) => m.role === "producto");
      units.push({
        itemId: item.id, unitIndex: unit,
        text: [baseText, aiText(rows.find((m) => m.aiData)?.aiData ?? null)].filter(Boolean).join(" · ") || null,
        photos: chosen.map((m) => ({ origin: "renglon" as const, privateKey: m.storageKey, mime: m.mime, crop: null, photoSource: m.source === "foto_propia" ? "foto_propia" as const : "proveedor_referencia" as const, shared: !own.length, byOrder: false })),
      });
    }
    return { itemId: item.id, productId: item.productId, title, quantity: item.quantity, isCard, units };
  });
  // Adjuntos antiguos: solo para unidades de cartas sin foto de renglón.
  const needing = out.filter((i) => i.isCard).flatMap((i) => i.units).filter((u) => !u.photos.length);
  if (docs.length && needing.length) {
    if (docs.length === needing.length) {
      needing.forEach((u, k) => u.photos.push({ origin: "adjunto", privateKey: docs[k].id, mime: docs[k].mime, crop: null, photoSource: "proveedor_referencia", shared: false, byOrder: true }));
      warnings.push("Las fotos adjuntas se asignaron a las cartas en el orden en que se subieron: revisá que cada una corresponda.");
    } else if (docs.length === 1) {
      needing.forEach((u) => u.photos.push({ origin: "adjunto", privateKey: docs[0].id, mime: docs[0].mime, crop: null, photoSource: "proveedor_referencia", shared: true, byOrder: false }));
      warnings.push("La compra tiene una sola captura adjunta: la IA va a buscar cada carta dentro de esa captura por su descripción.");
    } else {
      warnings.push(`La compra tiene ${docs.length} imágenes adjuntas para ${needing.length} cartas sin foto: no se pueden asociar solas. Subí la foto de cada carta desde su ficha.`);
    }
  }
  return { purchase, items: out, attachments: docs.length, warnings };
}
