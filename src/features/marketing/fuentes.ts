import "server-only";
import type { Db } from "@/db/client";
import { listAllProducts } from "@/features/catalog/data";
import type { EffectiveRate } from "@/features/fx/convert";
import { simulatedAiAllowed } from "@/features/ia/modelo";
import { demoSingles } from "./demo";
import { publicStoryItem, storyItemFromProduct, storyItemFromSingle } from "./privacidad";
import type { StoryItem, StorySingle, StorySourceKind } from "./tipos";

/**
 * Fuentes de productos para las historias. Cada una devuelve `StoryItem` ya filtrados por privacidad. Para sumar otra (mayorista, preventas…)
 * se implementa esta interfaz y se registra en `SOURCES`.
 */
export interface StorySource {
  kind: StorySourceKind;
  /** Productos pedidos por id (en ese orden) o, sin ids, todos los que se pueden ofrecer en el selector. */
  list(db: Db, fx: EffectiveRate, ids?: string[]): Promise<StoryItem[]>;
}

type SinglesModule = {
  listSinglesForStories: (db: Db, ids?: string[]) => Promise<StorySingle[]>;
  /** Opcional (extensión sugerida a A3): singles de una compra, para «Historias de esta compra». */
  listSinglesForPurchase?: (db: Db, purchaseId: string) => Promise<StorySingle[]>;
};

/**
 * INTEGRACIÓN (Agente 3, singles): `src/features/singles/para-historias.ts` expone `listSinglesForStories(db, ids?)`. En esta rama todavía no existe,
 * así que se intenta cargar y, si falta, la fuente devuelve vacío (el resto del generador funciona igual). Al integrar las ramas no hace falta
 * tocar nada: el `require` encuentra el módulo. Si se prefiere, se puede reemplazar por `import { listSinglesForStories } from "@/features/singles/para-historias"`.
 */
function loadSinglesModule(): SinglesModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("@/features/singles/para-historias") as Partial<SinglesModule>;
    return typeof mod?.listSinglesForStories === "function" ? (mod as SinglesModule) : null;
  } catch {
    return null;
  }
}

const byIds = (items: StoryItem[], ids?: string[]) => (ids ? ids.map((id) => items.find((i) => i.id === id)).filter((i): i is StoryItem => Boolean(i)) : items);

export const singlesSource: StorySource = {
  kind: "single",
  async list(db, fx, ids) {
    const mod = loadSinglesModule();
    if (!mod) return [];
    const rows = await mod.listSinglesForStories(db, ids);
    return byIds(rows.map((s) => storyItemFromSingle(s, fx.rate10k)).filter((i): i is StoryItem => Boolean(i)).map(publicStoryItem), ids);
  },
};

/**
 * Singles de una compra. INTEGRACIÓN: si A3 exporta `listSinglesForPurchase(db, purchaseId)` se usa; si no, vacío (el acceso de la compra
 * igual trae los productos de catálogo de esa compra por `?productos=`).
 */
export async function singlesForPurchase(db: Db, fx: EffectiveRate, purchaseId: string): Promise<StoryItem[]> {
  const mod = loadSinglesModule();
  if (!mod?.listSinglesForPurchase) return [];
  const rows = await mod.listSinglesForPurchase(db, purchaseId);
  return rows.map((s) => storyItemFromSingle(s, fx.rate10k)).filter((i): i is StoryItem => Boolean(i)).map(publicStoryItem);
}

export const catalogSource: StorySource = {
  kind: "producto",
  async list(db, fx, ids) {
    const products = await listAllProducts(fx, db);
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
  const [s, p, d] = await Promise.all([
    req.singles.length ? singlesSource.list(db, fx, req.singles) : [],
    req.productos.length ? catalogSource.list(db, fx, req.productos) : [],
    req.demo.length ? demoSource.list(db, fx, req.demo) : [],
  ]);
  return [...s, ...p, ...d];
}

/** Productos para el selector de la izquierda (lo que se puede sumar a la campaña). */
export async function loadCandidates(db: Db, fx: EffectiveRate): Promise<StoryItem[]> {
  const [s, p, d] = await Promise.all([singlesSource.list(db, fx), catalogSource.list(db, fx), demoSource.list(db, fx)]);
  return [...d, ...s, ...p];
}

/** Vuelve a leer productos guardados en una campaña ([{source,id}]). */
export async function loadByRefs(db: Db, fx: EffectiveRate, refs: Array<{ source: StorySourceKind; id: string }>): Promise<StoryItem[]> {
  const ids = (k: StorySourceKind) => refs.filter((r) => r.source === k).map((r) => r.id);
  const found = await loadRequestedItems(db, fx, { singles: ids("single"), productos: ids("producto"), demo: ids("demo") });
  return refs.map((r) => found.find((i) => i.source === r.source && i.id === r.id)).filter((i): i is StoryItem => Boolean(i));
}
