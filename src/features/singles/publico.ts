import "server-only";
import type { Product } from "@/content/schema";
import type { Db } from "@/db/client";
import { getDb } from "@/db/client";
import { listAllProducts } from "@/features/catalog/data";
import { loadSingleStates } from "./estado";
import { toPublicSingle, type PublicSingle } from "./productos";

/**
 * Datos de la sección pública /singles. Solo cartas publicadas (disponibles o próximamente); reservadas, vendidas, borradores y excluidas no se listan.
 * Cada ítem lleva su `Product` (precio en pesos y dólares, stock 0/1) y la vista pública de la carta. Nada de costo, proveedor ni referencias internas.
 */
export type PublicSingleItem = { product: Product; card: PublicSingle };

export async function publicSingles(db: Db = getDb()): Promise<PublicSingleItem[]> {
  const products = new Map((await listAllProducts()).filter((p) => p.kind === "single").map((p) => [p.id, p]));
  const states = await loadSingleStates(db);
  const out: PublicSingleItem[] = [];
  for (const s of states) {
    const card = toPublicSingle(s);
    const product = products.get(s.row.productId);
    if (card && product) out.push({ product, card });
  }
  return out;
}

export type SingleFilters = {
  franquicia?: string; q?: string; idioma?: string; coleccion?: string; certificadora?: string; grado?: string; rareza?: string;
  gradeada?: "si" | "no"; disp?: "disponible" | "proximamente"; min?: number; max?: number; orden?: "nuevos" | "precio-asc" | "precio-desc";
};

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export function filterSingles(items: PublicSingleItem[], f: SingleFilters): PublicSingleItem[] {
  const terms = norm(f.q).split(/\s+/).filter(Boolean);
  const out = items.filter(({ product: p, card: c }) =>
    (!f.franquicia || norm(c.franchise) === norm(f.franquicia))
    && (!f.idioma || c.language === f.idioma)
    && (!f.coleccion || norm(c.setName) === norm(f.coleccion) || norm(c.setCode) === norm(f.coleccion))
    && (!f.certificadora || c.grader === f.certificadora)
    && (!f.grado || c.grade === f.grado)
    && (!f.rareza || norm(c.rarity) === norm(f.rareza))
    && (!f.gradeada || (f.gradeada === "si") === c.graded)
    && (!f.disp || (f.disp === "disponible" ? c.display === "publicado" : c.display === "proximamente"))
    && (f.min === undefined || (p.priceUsdMinor ?? 0) >= f.min)
    && (f.max === undefined || (p.priceUsdMinor ?? Infinity) <= f.max)
    && terms.every((t) => norm(`${p.title} ${c.character ?? ""} ${c.cardName} ${c.setName ?? ""} ${c.setCode ?? ""} ${c.cardNumber ?? ""}`).includes(t)));
  const price = (x: PublicSingleItem) => x.product.priceUsdMinor ?? Number.MAX_SAFE_INTEGER;
  return out.sort((a, b) => f.orden === "precio-asc" ? price(a) - price(b) : f.orden === "precio-desc" ? price(b) - price(a)
    : Number(b.card.display === "publicado") - Number(a.card.display === "publicado") || b.card.createdAt - a.card.createdAt);
}

/** Opciones de los filtros (solo valores presentes). */
export function filterOptions(items: PublicSingleItem[]) {
  const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, "es"));
  return {
    franquicias: uniq(items.map((i) => i.card.franchise)), idiomas: uniq(items.map((i) => i.card.language)), colecciones: uniq(items.map((i) => i.card.setName)),
    certificadoras: uniq(items.map((i) => i.card.graded ? i.card.grader : null)), grados: uniq(items.map((i) => i.card.grade)), rarezas: uniq(items.map((i) => i.card.rarity)),
  };
}
