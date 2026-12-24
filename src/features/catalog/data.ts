import "server-only";
import { cache } from "react";
import { catalog } from "@/content/catalog";
import { getDb, type Db } from "@/db/client";
import type { Expansion, Product } from "@/content/schema";
import type { EffectiveRate } from "@/features/fx/convert";
import { currentRate } from "@/features/fx/service";
import { rateOncePerRequest } from "@/features/fx/request";
import { pageDataOncePerRequest } from "./page-data";
import { isInStock } from "./commercial";
import { isListedProduct } from "./visibility";
import { applyOverrides, loadGalleries, loadOverrides, loadStoreOffers } from "./overrides";
import { releaseDueImportStock } from "@/features/importaciones/service";
import { loadSingleProducts } from "@/features/singles/productos";
import { applyStoreOffers } from "./ofertas-tienda";

/**
 * Acceso a datos del catálogo. Los productos salen del catálogo por código con los valores comerciales administrados desde
 * /admin (precio, stock, máximo por pedido, visibilidad) aplicados encima: se leen de la base en cada pedido, así un cambio
 * del panel se ve enseguida en el catálogo, las fichas y la validación del carrito, sin recompilar. Las páginas que los
 * muestran son dinámicas (no se prerenderizan con precios viejos). Las ofertas vigentes de la tienda ya vienen aplicadas; `catalogPrices` las quita.
 */
const sealedOnce = cache(async () => {
  const [data, rate] = await Promise.all([pageDataOncePerRequest(), rateOncePerRequest()]);
  return { products: applyStoreOffers(applyOverrides(catalog.products, data.overrides, rate, data.galleries), data.storeOffers, rate.rate10k), overrides: data.overrides, offers: data.storeOffers, rate };
});
async function loadAllProducts(fx: EffectiveRate | undefined, db: Db, perRequest = false, includeSingles = true): Promise<Product[]> {
  // Página: una sola consulta trae valores del panel, galerías, cotización y umbral de «Bajo stock» (antes eran cuatro seguidas). La cotización se comparte con la nota de cotización.
  if (perRequest) {
    const { products, overrides, offers, rate } = await sealedOnce();
    return applyStoreOffers(withSingles(products, await singlesOncePerRequest(), overrides, rate), offers, rate.rate10k);
  }
  await releaseDueImportStock(db);
  // Si la cotización venció, este pedido la renueva (con tiempo máximo corto); si falla, usa la guardada.
  const [rate, overrides, galleries, singles, offers] = await Promise.all([fx ? Promise.resolve(fx) : currentRate(db), loadOverrides(db), loadGalleries(db), includeSingles ? loadSingleProducts(db) : { products: [] }, loadStoreOffers(db)]);
  return applyStoreOffers(withSingles(applyOverrides(catalog.products, overrides, rate, galleries), singles.products, overrides, rate), offers, rate.rate10k);
}

/**
 * Singles (cartas individuales, `kind: "single"`): se suman a la lista con los MISMOS valores del panel (precio USD → pesos, stock 0/1). Su `active` no lo decide
 * la visibilidad del panel sino su estado (publicado y ya en Argentina): un single próximamente, reservado o vendido existe para el carrito y las ventas, pero no se compra.
 */
function withSingles(base: Product[], singles: Product[], overrides: Parameters<typeof applyOverrides>[1], rate: EffectiveRate | null): Product[] {
  if (!singles.length) return base;
  const applied = applyOverrides(singles, overrides, rate);
  return [...base, ...applied.map((p, i) => ({ ...p, active: singles[i].active && p.active }))];
}
const singlesOncePerRequest = cache(async () => (await loadSingleProducts(getDb())).products);

/**
 * Una página llama varias veces a las funciones de abajo (destacados, en stock, colecciones…): cada una armaba el catálogo completo con 3 consultas
 * (cotización, valores del panel y galerías). Dentro de UN mismo pedido de página se arma una sola vez (`cache` de React: vive lo que dura ese pedido,
 * nunca entre pedidos), así un cambio del panel se ve en el pedido siguiente igual que antes. Fuera de una página (rutas de API, scripts, pruebas) no memoriza nada.
 */
const productsOncePerRequest = cache(() => loadAllProducts(undefined, getDb(), true));
export async function listAllProducts(fx?: EffectiveRate, db?: Db): Promise<Product[]> {
  if (!fx && !db) return productsOncePerRequest();
  return loadAllProducts(fx, db ?? getDb());
}
/** Productos listables del catálogo de sellados. Los singles tienen su propia sección (/singles) y no entran en listados, destacados, búsqueda ni mayorista. */
export async function listProducts(db?: Db): Promise<Product[]> {
  const base = db ? await loadAllProducts(undefined, db, false, false) : (await sealedOnce()).products;
  return base.filter((p) => isListedProduct(p) && p.kind !== "single");
}
export async function getProductBySlug(slug: string): Promise<Product | undefined> {
  // Un adicional conserva su ficha directa para los enlaces del carrito; no se lista públicamente.
  return (await listAllProducts()).find((p) => p.active && p.slug === slug);
}
/** Producto retirado de la oferta pública (su ficha directa responde «retirado», no 404). */
export function getRetiredProductBySlug(slug: string): Product | undefined {
  return catalog.products.find((p) => p.slug === slug && p.retired);
}
/**
 * Colecciones públicas: las que tienen al menos un producto publicado o una lista de cartas. Una colección cuyos únicos productos fueron
 * retirados deja de aparecer en listados, filtros y el inicio (se conserva en el catálogo y su enlace directo responde sin productos).
 */
export async function listExpansions(): Promise<Expansion[]> {
  const active = new Set((await listProducts()).flatMap((p) => p.expansionIds));
  return catalog.expansions.filter((e) => active.has(e.id) || e.cards.length > 0);
}
export function getExpansionBySlug(slug: string): Expansion | undefined {
  return catalog.expansions.find((e) => e.slug === slug);
}
export function getExpansion(id: string): Expansion | undefined {
  return catalog.expansions.find((e) => e.id === id);
}
export async function productsForExpansion(expansionId: string): Promise<Product[]> {
  return (await listProducts()).filter((p) => p.expansionIds.includes(expansionId));
}
export async function relatedProducts(product: Product, limit = 4): Promise<Product[]> {
  return (await listProducts())
    .filter((p) => p.id !== product.id && p.expansionIds.some((e) => product.expansionIds.includes(e)))
    .slice(0, limit);
}
export async function featuredProducts(limit = 4): Promise<Product[]> {
  const all = (await listProducts()).filter((product) => (product.game ?? "pokemon") === "pokemon");
  const chosen = (catalog.featuredIds ?? []).map((id) => all.find((p) => p.id === id)).filter((p): p is Product => Boolean(p));
  if (chosen.length) return chosen.slice(0, limit);
  return [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}
/** Productos con stock propio confirmado (ver `isInStock`): destacados primero y luego los más recientes. Misma fuente que el filtro «En stock» del catálogo. */
export async function inStockProducts(): Promise<Product[]> {
  const featured = catalog.featuredIds ?? [];
  const rank = (p: Product) => { const i = featured.indexOf(p.id); return i === -1 ? featured.length : i; };
  return (await listProducts()).filter(isInStock).sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}
