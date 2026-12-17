import { languageLabel, languages, kindLabel, kindSlug, productKinds, type Expansion, type Product } from "@/content/schema";
import { englishReference, isCodeTerm, normalizeSearch, productCodes } from "./codes";
import { isInStock } from "./commercial";
import { isListedProduct } from "./visibility";

export type Sort = "nuevos" | "precio-asc" | "precio-desc";
export const availabilityFilters = [
  { id: "todos", label: "Todos" },
  { id: "stock", label: "Solo en stock" },
  { id: "proximamente", label: "Próximamente" },
  { id: "encargo", label: "Sin stock" },
] as const;
export type Availability = (typeof availabilityFilters)[number]["id"];
export function catalogAvailability(product: Product, upcoming: boolean): Exclude<Availability, "todos"> | "pendiente" {
  if (isInStock(product)) return "stock";
  if (upcoming) return "proximamente";
  return product.orderOnly || product.stockQuantity === 0 ? "encargo" : "pendiente";
}

export type CatalogQuery = {
  q: string;
  kind: Product["kind"] | "";
  language: Product["language"] | "";
  expansion: string;
  availability: Availability;
  /** Pesos enteros (no centavos); vacío = sin límite. */
  minPrice: number | null;
  maxPrice: number | null;
  sort: Sort;
  page: number;
};

export const PAGE_SIZE = 12;
export type RawParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
// Los singles tienen su propia sección (/singles): no son un formato del catálogo de sellados.
const kinds = productKinds.filter((k) => k !== "single");
const langs = languages;
/** Alias legibles en la URL (los enlaces del inicio usan sobre/pack/caja). */
const kindAlias: Record<string, Product["kind"]> = { sobre: "booster", pack: "pack", caja: "box", bundle: "bundle", kit: "kit", especial: "special-box", ilustraciones: "illustration-set", accesorios: "accessory", accesorio: "accessory", accessory: "accessory", booster: "booster", box: "box", "special-box": "special-box", "illustration-set": "illustration-set" };

function money(v: string): number | null {
  if (!/^\d{1,9}$/.test(v)) return null;
  return Number(v);
}

export function parseQuery(raw: RawParams): CatalogQuery {
  const kind = kindAlias[first(raw.formato).toLowerCase()] ?? "";
  const language = (langs as readonly string[]).includes(first(raw.idioma)) ? (first(raw.idioma) as CatalogQuery["language"]) : "";
  const sort = (["precio-asc", "precio-desc"] as const).find((s) => s === first(raw.orden)) ?? "nuevos";
  const page = Math.max(1, Math.floor(Number(first(raw.pagina))) || 1);
  return {
    q: first(raw.q).trim().slice(0, 80),
    kind: (kinds as readonly string[]).includes(kind) ? kind : "",
    language,
    expansion: first(raw.expansion).slice(0, 60),
    availability: availabilityFilters.find(({ id }) => id === first(raw.disp))?.id ?? "todos",
    minPrice: money(first(raw.pmin)),
    maxPrice: money(first(raw.pmax)),
    sort,
    page,
  };
}

/** Serializa solo lo que difiere del valor por defecto, para URLs cortas y compartibles. */
export function toSearchParams(q: Partial<CatalogQuery>): URLSearchParams {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.kind) p.set("formato", kindSlug[q.kind]);
  if (q.language) p.set("idioma", q.language);
  if (q.expansion) p.set("expansion", q.expansion);
  if (q.availability && q.availability !== "todos") p.set("disp", q.availability);
  if (q.minPrice !== null && q.minPrice !== undefined) p.set("pmin", String(q.minPrice));
  if (q.maxPrice !== null && q.maxPrice !== undefined) p.set("pmax", String(q.maxPrice));
  if (q.sort && q.sort !== "nuevos") p.set("orden", q.sort);
  if (q.page && q.page > 1) p.set("pagina", String(q.page));
  return p;
}

export function isAvailable(p: Product): boolean {
  return isInStock(p);
}

/**
 * Texto buscable: nombre, SKU, códigos de colección (sin guiones ni espacios), expansión, referencia inglesa ya cargada (ediciones japonesas
 * y chinas), formato, idioma y términos alternativos. Se normaliza igual que la búsqueda (`normalizeSearch`).
 */
export function searchText(p: Product, expansions: Expansion[]): string {
  const matches = expansions.filter((e) => p.expansionIds.includes(e.id));
  const ex = matches.flatMap((e) => [e.name, e.originalName ?? "", e.code ?? "", ...(e.aliases ?? [])]);
  const english = englishReference(p, matches);
  return normalizeSearch([p.title, p.sku, english ?? "", ...productCodes(p, matches), ...ex, kindLabel[p.kind], languageLabel[p.language], p.variant ?? "", p.originalTitle ?? "", ...(p.aliases ?? [])].join(" · "));
}

/** ¿El texto buscable contiene el término? Un código («sv9») tiene que aparecer completo: no trae SV9a ni CSV9. */
export function matchesTerm(hay: string, term: string): boolean {
  if (!isCodeTerm(term)) return hay.includes(term);
  return new RegExp(`(^|[^a-z0-9])${term}($|[^a-z0-9])`).test(hay);
}

export function filterProducts(all: Product[], expansions: Expansion[], q: CatalogQuery, upcoming: { has(id: string): boolean } = new Set<string>()): Product[] {
  const terms = normalizeSearch(q.q).split(/\s+/).filter(Boolean);
  const out = all.filter((p) => {
    if (!isListedProduct(p)) return false;
    if (q.kind && p.kind !== q.kind) return false;
    if (q.language && p.language !== q.language) return false;
    if (q.expansion && !p.expansionIds.includes(q.expansion)) return false;
    if (q.availability !== "todos" && q.availability !== catalogAvailability(p, upcoming.has(p.id))) return false;
    // Un precio pendiente no se puede comparar: con un rango de precio activo, esos productos no entran.
    if ((q.minPrice !== null || q.maxPrice !== null) && p.priceMinor === null) return false;
    const pesos = (p.priceMinor ?? 0) / 100;
    if (q.minPrice !== null && pesos < q.minPrice) return false;
    if (q.maxPrice !== null && pesos > q.maxPrice) return false;
    if (terms.length) {
      const hay = searchText(p, expansions);
      if (!terms.every((t) => matchesTerm(hay, t))) return false;
    }
    return true;
  });
  const sorted = [...out];
  // Los precios pendientes van siempre al final (no son $0).
  const byPrice = (dir: 1 | -1) => (a: Product, b: Product) => {
    if (a.priceMinor === null || b.priceMinor === null) return a.priceMinor === b.priceMinor ? a.id.localeCompare(b.id) : a.priceMinor === null ? 1 : -1;
    return dir * (a.priceMinor - b.priceMinor) || a.id.localeCompare(b.id);
  };
  if (q.sort === "precio-asc") sorted.sort(byPrice(1));
  else if (q.sort === "precio-desc") sorted.sort(byPrice(-1));
  // Orden por defecto: los accesorios van al final: el catálogo se abre con los productos sellados y los accesorios se encuentran con el formato «Accesorios».
  // Después, primero lo que está en stock y luego los próximos ingresos: el resto (por encargo o a confirmar) sigue por fecha.
  else {
    const rank = (p: Product) => ({ stock: 0, proximamente: 1, encargo: 2, pendiente: 2 })[catalogAvailability(p, upcoming.has(p.id))];
    sorted.sort((a, b) => Number(a.kind === "accessory") - Number(b.kind === "accessory") || rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }
  return sorted;
}

export function paginate<T>(items: T[], page: number, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  return { items: items.slice(start, start + size), page: current, pages, total: items.length, from: items.length ? start + 1 : 0, to: Math.min(start + size, items.length) };
}

export function hasActiveFilters(q: CatalogQuery): boolean {
  return Boolean(q.q || q.kind || q.language || q.expansion || q.availability !== "todos" || q.minPrice !== null || q.maxPrice !== null);
}
