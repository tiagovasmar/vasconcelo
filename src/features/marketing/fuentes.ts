import { publicUpcoming } from "@/features/importaciones/public-upcoming";
import "server-only";
import type { Db } from "@/db/client";
import { listAllProducts } from "@/features/catalog/data";
import { catalogPrices } from "@/features/catalog/ofertas-tienda";
import type { EffectiveRate } from "@/features/fx/convert";
import { simulatedAiAllowed } from "@/features/ia/modelo";
import { demoSingles } from "./demo";
import { publicStoryItem, storyItemFromProduct, storyItemFromSingle } from "./privacidad";
import type { StoryItem, StorySourceKind } from "./tipos";

/**
 * Fuentes de productos para las historias. Cada una devuelve `StoryItem` ya filtrados por privacidad. Para sumar otra (mayorista, preventas…)
 * se implementa esta interfaz y se registra en `SOURCES`.
 */
export interface StorySource {
  kind: StorySourceKind;
  /** Productos pedidos por id (en ese orden) o, sin ids, todos los que se pueden ofrecer en el selector. */
  list(db: Db, fx: EffectiveRate, ids?: string[]): Promise<StoryItem[]>;
}

import { listSinglesForPurchase, listSinglesForStories } from "@/features/singles/para-historias";
import { singlePhotos } from "@/db/schema";
import { asc, inArray } from "drizzle-orm";

// Solo en el editor autenticado. La lista pública nunca lleva originales ni rutas privadas.
async function editorItems(db: Db, rows: Awaited<ReturnType<typeof listSinglesForStories>>, fx: EffectiveRate) {
  const items = rows.map((s) => storyItemFromSingle(s, fx.rate10k)).filter((i): i is StoryItem => Boolean(i)).map(publicStoryItem);
  const missing = items.filter(i => !i.imageSrc).map(i => i.id);
  if (missing.length) {
    const previews = await db.select({ id: singlePhotos.id, singleId: singlePhotos.singleId, source: singlePhotos.photoSource })
      .from(singlePhotos).where(inArray(singlePhotos.singleId, missing)).orderBy(asc(singlePhotos.position), asc(singlePhotos.id));
    for (const item of items) {
      const photo = previews.find(p => p.singleId === item.id);
      if (!photo) continue;
      item.imageSrc = `/api/admin/singles/fotos?id=${photo.id}&modo=vista`;
      item.imageAuthorized = true;
      item.imageIsSupplierReference = photo.source === "proveedor_referencia";
    }
  }
  return items;
}

const byIds = (items: StoryItem[], ids?: string[]) => (ids ? ids.map((id) => items.find((i) => i.id === id)).filter((i): i is StoryItem => Boolean(i)) : items);

export const singlesSource: StorySource = {
  kind: "single",
  async list(db, fx, ids) {
    return byIds(await editorItems(db, await listSinglesForStories(db, ids), fx), ids);
  },
};

export async function singlesForPurchase(db: Db, fx: EffectiveRate, purchaseId: string): Promise<StoryItem[]> {
  return editorItems(db, await listSinglesForPurchase(db, purchaseId), fx);
}

export const catalogSource: StorySource = {
  kind: "producto",
  async list(db, fx, ids) {
    const products = catalogPrices(await listAllProducts(fx, db)).filter(p => p.kind !== "single");
    // Sin ids (selector): solo lo publicado y no retirado; con ids explícitos se respeta el pedido (p. ej. «VENDIDO» de un producto ya sin stock).
    const pool = ids ? products.filter((p) => !p.retired && !p.addonOnly) : products.filter((p) => p.active && !p.retired && !p.addonOnly);
    return byIds(pool.map(storyItemFromProduct).map(publicStoryItem), ids);
  },
};

/** Demo ficticia: solo con el lector simulado o en una base descartable (vista previa local), nunca en producción. */
export const demoAllowed = () => simulatedAiAllowed() || (process.env.ENTORNO_DESCARTABLE === "1" && process.env.NETLIFY !== "true");

export const demoSource: StorySource = {
  kind: "demo",
  async list(_db, fx, ids) {
    if (!demoAllowed()) return [];
    const items = demoSingles().map((s) => storyItemFromSingle(s, fx.rate10k)).filter((i): i is StoryItem => Boolean(i))
      .map((i) => publicStoryItem({ ...i, key: `demo:${i.id}`, source: "demo", href: null }));
    return byIds(items, ids);
  },
};

export const SOURCES: Record<StorySourceKind, StorySource> = { single: singlesSource, producto: catalogSource, demo: demoSource };

/** Ids de una lista «a,b,c» de la URL: sin vacíos ni repetidos, con tope. */
export function parseIdList(value: string | string[] | undefined, max = 60): string[] {
  const raw = Array.isArray(value) ? value.join(",") : value ?? "";
  return [...new Set(raw.split(",").map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_.:-]{1,120}$/.test(s)))].slice(0, max);
}

/** Productos pedidos en la URL, en el orden pedido. */
export async function loadRequestedItems(db: Db, fx: EffectiveRate, req: { singles: string[]; productos: string[]; demo: string[] }): Promise<StoryItem[]> {
  const singles = [...new Set([...req.singles, ...req.productos.filter(id => id.startsWith("single-")).map(id => id.slice(7))])];
  const [s, p, d] = await Promise.all([
    singles.length ? singlesSource.list(db, fx, singles) : [],
    req.productos.length ? catalogSource.list(db, fx, req.productos) : [],
    req.demo.length ? demoSource.list(db, fx, req.demo) : [],
  ]);
  return [...s, ...p, ...d];
}

/** Productos para el selector de la izquierda (lo que se puede sumar a la campaña). */
function stockRank(item: StoryItem) { return item.source === "demo" ? 3 : item.status === "disponible" ? 0 : item.status === "proximamente" ? 1 : 2; }
export async function loadCandidates(db: Db, fx: EffectiveRate): Promise<StoryItem[]> {
  const [s, p, d, upcoming] = await Promise.all([singlesSource.list(db, fx), catalogSource.list(db, fx), demoSource.list(db, fx), publicUpcoming()]);
  for (const item of p) if (item.status !== "disponible" && upcoming.has(item.id)) item.status = "proximamente";
  return [...p, ...s, ...d].sort((a,b) => stockRank(a) - stockRank(b));
}

/** Vuelve a leer productos guardados en una campaña ([{source,id}]). */
export async function loadByRefs(db: Db, fx: EffectiveRate, refs: Array<{ source: StorySourceKind; id: string }>): Promise<StoryItem[]> {
  const ids = (k: StorySourceKind) => refs.filter((r) => r.source === k).map((r) => r.id);
  const found = await loadRequestedItems(db, fx, { singles: ids("single"), productos: ids("producto"), demo: ids("demo") });
  return refs.map((r) => found.find((i) => i.source === r.source && i.id === r.id)).filter((i): i is StoryItem => Boolean(i));
}
