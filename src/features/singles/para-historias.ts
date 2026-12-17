import type { Db } from "@/db/client";
import { loadSingleStates } from "./estado";
import { cardDataOf, titleOf } from "./productos";
import { gradeLabelText } from "./modelo";

/**
 * Contrato con el generador de historias de Instagram (Agente 4, que copia este tipo como `StorySingle`). SOLO datos públicos:
 * nunca costo, proveedor, texto original del proveedor, compra, reserva (a quién) ni datos de clientes.
 */
export type StorySingle = {
  id: string;
  productId: string;
  slug: string;
  title: string;
  characterName: string | null;
  cardName: string | null;
  cardNumber: string | null;
  setName: string | null;
  setCode: string | null;
  rarity: string | null;
  language: string | null;
  franchise: string | null;
  grader: string | null;
  grade: string | null;
  /** Ej. «PCG 10», «PCG Black 10». */
  gradeLabel: string | null;
  status: "borrador" | "publicado" | "proximamente" | "reservado" | "vendido" | "excluido";
  /** Precio de venta en centavos de dólar, o null si todavía no tiene. */
  priceUsdMinor: number | null;
  /** Foto preparada para la tienda (archivo público) o null si todavía no hay una autorizada y preparada. */
  imageSrc: string | null;
  imageIsSupplierReference: boolean;
  /** true = apta para publicación comercial (foto propia, o de referencia con permiso confirmado por el dueño). */
  imageAuthorized: boolean;
  createdAt: number;
};

/** Singles para historias (todos, o los ids pedidos, en ese orden). */
export async function listSinglesForStories(db: Db, ids?: string[]): Promise<StorySingle[]> {
  return storyRows(await loadSingleStates(db, { ids }), ids);
}

export async function listSinglesForPurchase(db: Db, purchaseId: string) {
  if (!purchaseId) return [];
  return storyRows(await loadSingleStates(db, { purchaseId }));
}

function storyRows(states: Awaited<ReturnType<typeof loadSingleStates>>, ids?: string[]): StorySingle[] {
  const order = ids ? new Map(ids.map((id, k) => [id, k])) : null;
  if (order) states.sort((a, b) => (order.get(a.row.id) ?? 0) - (order.get(b.row.id) ?? 0));
  return states.map((s) => {
    const r = s.row;
    // Foto: la primera autorizada y ya preparada para la tienda (nunca el original privado).
    const photo = s.photos.find((p) => p.authorized && p.publicSrc) ?? null;
    return {
      id: r.id, productId: r.productId, slug: r.slug, title: titleOf(s),
      characterName: r.characterName, cardName: r.cardName, cardNumber: r.cardNumber, setName: r.setName, setCode: r.setCode, rarity: r.rarity,
      language: r.language, franchise: r.franchise, grader: r.grader, grade: r.grade, gradeLabel: gradeLabelText(cardDataOf(r)),
      status: s.display, priceUsdMinor: r.priceUsdMinor,
      imageSrc: photo?.publicSrc ?? null, imageIsSupplierReference: photo ? photo.photoSource === "proveedor_referencia" : false, imageAuthorized: Boolean(photo),
      createdAt: r.createdAt,
    };
  });
}
