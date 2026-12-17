import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import type { ImageAsset, Language, Product } from "@/content/schema";
import { altText, buildDescriptions, buildTitle, displayName, gradeLabelText, type CardData, type DisplayStatus } from "./modelo";
import { loadSingleStates, publicPhotos, type SingleState } from "./estado";

/**
 * Cada single se presenta a la tienda como un `Product` más (kind `single`, id `single-<id>`), así el carrito, la validación, el checkout por transferencia,
 * el comprobante → `takeStockOnReceipt` → `registerSale`, el stock (`product_overrides`, 0/1) y los movimientos funcionan por el MISMO camino que el resto.
 * El `Product` solo lleva datos públicos: nunca costo, proveedor, texto original del proveedor, reserva ni referencias internas.
 */
export const SINGLE_PREFIX = "single-";
export const isSingleProductId = (id: string) => id.startsWith(SINGLE_PREFIX);
const PLACEHOLDER = "/images/singles/sin-foto.webp";

export const cardDataOf = (r: SingleState["row"]): CardData => ({
  franchise: r.franchise, characterName: r.characterName, cardName: r.cardName, setName: r.setName, setCode: r.setCode, cardNumber: r.cardNumber,
  rarity: r.rarity, year: r.year, language: r.language, variant: r.variant, illustrationType: r.illustrationType, grader: r.grader, graderOther: r.graderOther,
  grade: r.grade, gradeLabel: r.gradeLabel, labelType: r.labelType, certNumber: r.certNumber, conditionNote: r.conditionNote,
});

export const titleOf = (s: Pick<SingleState, "row" | "meta">) => s.row.customTitle || buildTitle(cardDataOf(s.row), s.meta);
export const productLanguage = (l: string | null): Language => (l && ["ja", "en", "es", "zh", "zh-TW"].includes(l) ? (l as Language) : "na");

export function singleImages(s: SingleState, title: string): ImageAsset[] {
  const photos = publicPhotos(s);
  if (!photos.length) return [{ src: PLACEHOLDER, alt: `${title} — foto pendiente`, width: 600, height: 840, status: "demo", origin: "Sin foto publicada", license: "—", source: "illustration" }];
  return photos.map((p) => {
    const reference = p.photoSource === "proveedor_referencia";
    return {
      src: p.publicSrc!, alt: altText(title, p.view, reference), width: p.publicWidth ?? 1200, height: p.publicHeight ?? 1600, opaque: true,
      status: reference ? "reference" as const : "final" as const,
      origin: reference ? "Foto de referencia de origen, uso confirmado por la tienda" : "Foto del ejemplar tomada por la tienda",
      license: "Uso confirmado por la tienda", source: reference ? "supplier" as const : "store" as const,
      view: p.view === "reverso" ? "back" as const : p.view === "detalle" ? "detail" as const : "front" as const,
    };
  });
}

/** `Product` base (antes de los valores del panel). `active` = se puede comprar ahora (publicado y en Argentina). */
export function singleToProduct(s: SingleState): Product {
  const title = titleOf(s);
  const images = singleImages(s, title);
  const reference = images.some((i) => i.source === "supplier");
  const description = s.row.customDescription || buildDescriptions(cardDataOf(s.row), s.meta, { photoIsReference: reference }).short || displayName(cardDataOf(s.row));
  return {
    id: s.row.productId, sku: s.row.sku, slug: s.row.slug, title, kind: "single",
    variant: gradeLabelText(cardDataOf(s.row)) ?? undefined,
    language: productLanguage(s.row.language), region: "Ejemplar individual", expansionIds: [], currency: "ARS",
    priceUsdMinor: s.row.priceUsdMinor, priceMinor: null, stockQuantity: 0, maxPerOrder: 1,
    active: s.display === "publicado", isDemo: false,
    createdAt: new Date(s.row.publishedAt ?? s.row.createdAt).toISOString().slice(0, 10),
    images, fallbackTone: "ink", description, contents: [], guaranteeIds: [],
  };
}

/** Singles que la tienda conoce como producto: todo lo que alguna vez se activó (publicado, reservado o con venta) y no se excluyó; los borradores no. */
export async function loadSingleProducts(q: Db | Tx, productIds?: string[]): Promise<{ products: Product[]; states: Map<string, SingleState> }> {
  const states = await loadSingleStates(q, productIds ? { productIds } : {});
  const known = states.filter((s) => s.display !== "borrador" && s.display !== "excluido" || s.sale);
  return { products: known.map(singleToProduct), states: new Map(known.map((s) => [s.row.productId, s])) };
}

/** Vista pública de un single (sección /singles): datos de la carta, nada privado. */
export type PublicSingle = {
  productId: string; slug: string; title: string; display: Extract<DisplayStatus, "publicado" | "proximamente">; franchise: string | null; character: string | null;
  cardName: string; cardNumber: string | null; setName: string | null; setCode: string | null; rarity: string | null; language: string | null;
  grader: string | null; grade: string | null; gradeLabel: string | null; gradeText: string | null; graded: boolean; certNumber: string | null; year: number | null;
  variant: string | null; illustrationType: string | null; conditionNote: string | null; createdAt: number;
};

export function toPublicSingle(s: SingleState): PublicSingle | null {
  if (s.display !== "publicado" && s.display !== "proximamente") return null;
  const r = s.row;
  const v = <K extends keyof SingleState["row"]>(k: K, field?: string) => (field && s.meta[field] && !s.meta[field]!.confirmed && s.meta[field]!.source === "ia" && s.meta[field]!.confidence !== "alta" ? null : r[k]);
  return {
    productId: r.productId, slug: r.slug, title: titleOf(s), display: s.display, franchise: v("franchise", "franchise") as string | null, character: v("characterName", "characterName") as string | null,
    cardName: displayName(cardDataOf(r)), cardNumber: v("cardNumber", "cardNumber") as string | null, setName: v("setName", "setName") as string | null, setCode: v("setCode", "setCode") as string | null,
    rarity: v("rarity", "rarity") as string | null, language: v("language", "language") as string | null, grader: v("grader", "grader") as string | null, grade: v("grade", "grade") as string | null,
    gradeLabel: v("gradeLabel", "gradeLabel") as string | null, gradeText: gradeLabelText(cardDataOf(r)), graded: Boolean(r.grader && r.grader !== "sin_gradear"),
    certNumber: v("certNumber", "certNumber") as string | null, year: v("year", "year") as number | null, variant: v("variant", "variant") as string | null,
    illustrationType: v("illustrationType", "illustrationType") as string | null, conditionNote: v("conditionNote", "conditionNote") as string | null, createdAt: r.publishedAt ?? r.createdAt,
  };
}
