import "server-only";
import { and, asc, gte, lte, inArray, isNotNull, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { productAudit, singleUnits } from "@/db/schema";
import { listAllProducts } from "@/features/catalog/data";
import { catalogPrices } from "@/features/catalog/ofertas-tienda";
import type { EffectiveRate } from "@/features/fx/convert";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { publicStoryItem, storyItemFromProduct } from "./privacidad";
import { arsFromUsd } from "./precios";
import { singlesSource } from "./fuentes";
import type { NewsKind, StoryItem } from "./tipos";

/**
 * Historias rápidas (pedido del dueño, 17/12/2026): arma la selección de productos para anunciar una novedad, con datos REALES del panel.
 *
 * - Próximos ingresos: productos con unidades en camino para la tienda (compras asignadas a «próximamente» o «preventa», las mismas que muestra
 *   la tienda) y singles «Próximamente» (comprados que todavía no llegaron).
 * - Nuevos en stock: productos cuyo stock pasó de 0 (o sin cargar) a positivo en el período, según el historial del panel, y que siguen con
 *   stock; y singles publicados o recibidos en el período que están disponibles.
 * - Nuevos productos: productos publicados en el período (alta en el catálogo o «visible» activado en el panel) y singles publicados en el período.
 * - Cambios de precio: productos cuyo precio cambió en el período (el anterior es el que tenía al empezar el período). Los singles no guardan
 *   historial de precios, así que no entran.
 *
 * Nada de esto cambia productos, precios ni stock: solo elige qué mostrar. Lo vendido, retirado o solo-adicional no entra.
 */
export const NEWS_KINDS: readonly NewsKind[] = ["proximos", "stock", "nuevos", "precios"];
export const isNewsKind = (v: unknown): v is NewsKind => typeof v === "string" && (NEWS_KINDS as readonly string[]).includes(v);
export const NEWS_DAYS = [7, 15, 30, 60] as const;
export const parseNewsDays = (v: unknown): number => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return (NEWS_DAYS as readonly number[]).includes(n) ? n : 15;
};

const DAY = 86_400_000;
const parse = (v: string): unknown => { try { return JSON.parse(v); } catch { return null; } };
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

async function singleIds(db: Db, since: number, now: number, kind: "publicados" | "recibidos"): Promise<string[]> {
  const rows = await db.select({ id: singleUnits.id }).from(singleUnits)
    .where(kind === "publicados"
      ? and(isNotNull(singleUnits.publishedAt), gte(singleUnits.publishedAt, since), lte(singleUnits.publishedAt, now))
      : or(and(isNotNull(singleUnits.publishedAt), gte(singleUnits.publishedAt, since), lte(singleUnits.publishedAt, now)), and(isNotNull(singleUnits.receivedAt), gte(singleUnits.receivedAt, since), lte(singleUnits.receivedAt, now))))
    .orderBy(asc(singleUnits.publishedAt));
  return rows.map((r) => r.id);
}

export type NewsResult = { kind: NewsKind; days: number; items: StoryItem[]; note: string | null };

export async function loadNews(db: Db, fx: EffectiveRate, kind: NewsKind, days = 15, now = Date.now()): Promise<NewsResult> {
  const since = now - days * DAY;
  const products = catalogPrices(await listAllProducts(fx, db)).filter((p) => p.kind !== "single" && !p.retired && !p.addonOnly);
  const byId = new Map(products.map((p) => [p.id, p]));
  const productItem = (id: string, patch: Partial<StoryItem> = {}) => {
    const p = byId.get(id);
    return p ? publicStoryItem({ ...storyItemFromProduct(p), ...patch }) : null;
  };
  const audit = (fields: string[]) => db.select().from(productAudit)
    .where(and(inArray(productAudit.field, fields), gte(productAudit.createdAt, since), lte(productAudit.createdAt, now))).orderBy(asc(productAudit.createdAt), asc(productAudit.id));
  const keep = (list: Array<StoryItem | null>) => {
    const seen = new Set<string>();
    return list.filter((i): i is StoryItem => Boolean(i) && !seen.has(i!.key) && Boolean(seen.add(i!.key)));
  };

  if (kind === "proximos") {
    const incoming = await freeIncomingProducts(db, undefined, now);
    const prods = [...incoming.entries()].sort((a, b) => (a[1].availableAt ?? Infinity) - (b[1].availableAt ?? Infinity)).map(([id]) => productItem(id, { status: "proximamente" }));
    const singles = (await singlesSource.list(db, fx)).filter((i) => i.status === "proximamente");
    const items = keep([...prods, ...singles]);
    return { kind, days, items, note: items.length ? null : "No hay productos en camino asignados a la tienda ni singles «Próximamente»." };
  }

  if (kind === "stock") {
    const changes = await audit(["stock_quantity"]);
    const back = new Set<string>();
    for (const r of changes) {
      const before = parse(r.oldValue), after = parse(r.newValue);
      if (!positive(before) && positive(after)) back.add(r.productId);
    }
    const prods = [...back].map((id) => byId.get(id)).filter((p) => p && p.active && (p.stockQuantity ?? 0) > 0).map((p) => productItem(p!.id));
    const ids = await singleIds(db, since, now, "recibidos");
    const singles = ids.length ? (await singlesSource.list(db, fx, ids)).filter((i) => i.status === "disponible") : [];
    const items = keep([...prods, ...singles]);
    return { kind, days, items, note: items.length ? null : `Ningún producto volvió a tener stock en los últimos ${days} días.` };
  }

  if (kind === "nuevos") {
    const visible = await audit(["visible"]);
    const shown = new Set(visible.filter((r) => parse(r.oldValue) === false && parse(r.newValue) === true).map((r) => r.productId));
    const prods = products.filter((p) => p.active && (shown.has(p.id) || (p.createdAt && Date.parse(p.createdAt) >= since && Date.parse(p.createdAt) <= now)))
      .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "")).map((p) => productItem(p.id));
    const ids = await singleIds(db, since, now, "publicados");
    const singles = ids.length ? (await singlesSource.list(db, fx, ids)).filter((i) => i.status === "disponible" || i.status === "proximamente") : [];
    const items = keep([...singles, ...prods]);
    return { kind, days, items, note: items.length ? null : `No se publicaron productos nuevos en los últimos ${days} días.` };
  }

  // Cambios de precio: el anterior es el valor que tenía antes del PRIMER cambio del período; si volvió al mismo, no cuenta.
  const changes = await audit(["price_usd_minor", "price_ars_minor"]);
  const first = new Map<string, { field: string; old: number | null }>();
  for (const r of changes) if (!first.has(`${r.productId}|${r.field}`)) first.set(`${r.productId}|${r.field}`, { field: r.field, old: positive(parse(r.oldValue)) });
  const items: StoryItem[] = [];
  const done = new Set<string>();
  for (const [k, ch] of first) {
    const id = k.split("|")[0];
    const p = byId.get(id);
    if (!p || !p.active || done.has(id) || ch.old === null) continue;
    const base = storyItemFromProduct(p);
    if (ch.field === "price_usd_minor") {
      if (base.priceUsdMinor === null || base.priceUsdMinor === ch.old) continue;
      items.push(publicStoryItem({ ...base, previousPriceUsdMinor: ch.old, previousPriceArsMinor: arsFromUsd(ch.old, fx.rate10k) }));
    } else {
      if (base.priceUsdMinor !== null || base.priceArsMinor === null || base.priceArsMinor === ch.old) continue;
      items.push(publicStoryItem({ ...base, previousPriceUsdMinor: null, previousPriceArsMinor: ch.old }));
    }
    done.add(id);
  }
  // Primero las bajas (lo que más conviene anunciar), después las subas.
  const drop = (i: StoryItem) => (i.previousPriceUsdMinor != null && i.priceUsdMinor !== null ? i.previousPriceUsdMinor > i.priceUsdMinor : (i.previousPriceArsMinor ?? 0) > (i.priceArsMinor ?? 0));
  items.sort((a, b) => Number(drop(b)) - Number(drop(a)));
  return { kind, days, items, note: items.length ? null : `No cambió el precio de ningún producto en los últimos ${days} días (los singles no guardan historial de precios).` };
}
