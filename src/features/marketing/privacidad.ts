import { kindLabel, languageLabel } from "@/content/labels";
import type { Product } from "@/content/schema";
import { arsFromUsd } from "./precios";
import type { StoryItem, StorySingle, StoryStatus } from "./tipos";

/**
 * Privacidad: lo ÚNICO que llega al navegador del generador son estos campos públicos. Se arma campo por campo (nunca con «...spread»),
 * así un dato nuevo del single o del producto (costo, margen, proveedor, comisión, impuesto, cliente, SKU interno) no se filtra por accidente.
 */
export const STORY_ITEM_KEYS = [
  "key", "source", "id", "title", "characterName", "cardNumber", "setName", "setCode", "rarity", "language", "franchise", "gradeLabel", "grader", "grade",
  "kindLabel", "status", "priceUsdMinor", "priceArsMinor", "imageSrc", "imageIsSupplierReference", "imageAuthorized", "createdAt", "href",
] as const satisfies ReadonlyArray<keyof StoryItem>;

const str = (v: unknown, max = 120): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : null);
const time = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
};
/** Solo rutas del propio sitio o data URI de imagen (demo). Nada de enlaces a almacenes privados. */
export const publicImageSrc = (v: unknown): string | null => {
  const s = str(v, 4_000_000);
  if (!s) return null;
  if (s.startsWith("/images/") || s.startsWith("/api/media/")) return s;
  if (/^data:image\/(png|webp|jpeg|svg\+xml);/.test(s)) return s;
  return null;
};
const langLabel = (v: unknown): string | null => {
  const s = str(v, 40);
  if (!s) return null;
  return (languageLabel as Record<string, string>)[s] ?? s;
};

const singleStatus: Record<StorySingle["status"], StoryStatus> = { borrador: "borrador", publicado: "disponible", proximamente: "proximamente", reservado: "reservado", vendido: "vendido", excluido: "borrador" };

/** Single (contrato del Agente 3) → StoryItem. Los excluidos no se usan en historias. */
export function storyItemFromSingle(s: StorySingle, rate10k: number | null): StoryItem | null {
  if (s.status === "excluido") return null;
  const usd = int(s.priceUsdMinor);
  const grade = str(s.gradeLabel, 40) ?? ([str(s.grader, 20), str(s.grade, 20)].filter(Boolean).join(" ") || null);
  return {
    key: `single:${s.id}`, source: "single", id: String(s.id),
    title: str(s.title) ?? str(s.cardName) ?? "Carta",
    characterName: str(s.characterName, 60) ?? str(s.cardName, 60),
    cardNumber: str(s.cardNumber, 30), setName: str(s.setName), setCode: str(s.setCode, 30), rarity: str(s.rarity, 40),
    language: langLabel(s.language), franchise: str(s.franchise, 40),
    gradeLabel: grade, grader: str(s.grader, 30), grade: str(s.grade, 30),
    kindLabel: grade ? "Carta gradeada" : "Single",
    status: singleStatus[s.status] ?? "borrador",
    priceUsdMinor: usd, priceArsMinor: arsFromUsd(usd, rate10k),
    imageSrc: publicImageSrc(s.imageSrc),
    imageIsSupplierReference: Boolean(s.imageIsSupplierReference),
    imageAuthorized: Boolean(s.imageAuthorized) && !s.imageIsSupplierReference,
    createdAt: time(s.createdAt),
    href: str(s.slug, 120) ? `/productos/${str(s.slug, 120)}` : null,
  };
}

/** Producto del catálogo (cajas, sobres, kits…) → StoryItem. El precio ya viene convertido por el catálogo con la cotización del admin. */
export function storyItemFromProduct(p: Product): StoryItem {
  const image = p.images[0];
  const status: StoryStatus = !p.active ? "borrador" : p.stockQuantity === null ? "sin-confirmar" : p.stockQuantity > 0 ? "disponible" : "agotado";
  return {
    key: `producto:${p.id}`, source: "producto", id: p.id,
    title: p.title, characterName: null, cardNumber: null, setName: null, setCode: null, rarity: null,
    language: languageLabel[p.language] ?? null, franchise: p.game ?? "pokemon",
    gradeLabel: null, grader: null, grade: null,
    kindLabel: kindLabel[p.kind],
    status,
    priceUsdMinor: int(p.priceUsdMinor ?? null), priceArsMinor: int(p.priceMinor),
    imageSrc: publicImageSrc(image?.src),
    imageIsSupplierReference: image?.source === "supplier",
    // Solo con permiso registrado: foto propia de la tienda o imagen «final». Las referencias oficiales o de proveedor bloquean la exportación definitiva.
    imageAuthorized: Boolean(image) && (image.source === "store" || image.status === "final"),
    createdAt: time(p.createdAt),
    href: `/productos/${p.slug}`,
  };
}

/** Defensa final antes de mandar al cliente: copia SOLO las claves permitidas. */
export function publicStoryItem(item: StoryItem): StoryItem {
  const out = {} as Record<string, unknown>;
  for (const k of STORY_ITEM_KEYS) out[k] = item[k];
  return out as StoryItem;
}
