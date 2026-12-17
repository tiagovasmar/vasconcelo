import { purchaseNumberQuery } from "./purchase-number";

/**
 * Compras ofrecidas al asignar unidades a una línea de pedido (funciones puras: las usan el servidor y el buscador del panel).
 *
 * - Fecha efectiva de la compra: la fecha real de compra al proveedor (`ordered_at`) si está cargada; si no, la fecha de la compra (`purchased_at`).
 *   Es la misma regla que usan los despachos y la contabilidad (`coalesce(ordered_at, purchased_at)`).
 * - «Reciente» = compras de hasta 10 días de antigüedad contados en días calendario de Argentina (America/Argentina/Buenos_Aires), no en ventanas
 *   de 24 h UTC: una compra de ayer a las 23:59 de Argentina tiene 1 día aunque hayan pasado 2 minutos.
 * - Orden: de la más reciente a la más antigua (a igual fecha, el número de compra más alto primero).
 * - Si no hay ninguna reciente, se muestra igual la más reciente que tenga unidades libres; el resto queda detrás de «Ver compras anteriores (N)».
 * - Solo se ofrecen compras del MISMO producto de la línea (coincidencia exacta del id); el servidor lo vuelve a exigir al asignar.
 */
export const RECENT_DAYS = 10;
export const AR_TZ = "America/Argentina/Buenos_Aires";
const DAY = 86_400_000;
const arFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: AR_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const arDisplay = new Intl.DateTimeFormat("es-AR", { timeZone: AR_TZ, day: "2-digit", month: "2-digit", year: "numeric" });

/** Día calendario argentino de un instante, como número de días desde 1970-01-01. */
export function arDayNumber(ms: number): number {
  const [y, m, d] = arFormat.format(new Date(ms)).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}
/** Antigüedad en días calendario de Argentina (0 = hoy). Una fecha futura cuenta como 0. */
export const ageInArDays = (at: number, now: number) => Math.max(0, arDayNumber(now) - arDayNumber(at));
export const isRecentPurchase = (at: number, now: number, days = RECENT_DAYS) => ageInArDays(at, now) <= days;
export const ageLabel = (at: number, now: number) => {
  const d = ageInArDays(at, now);
  return d === 0 ? "Hoy" : d === 1 ? "Ayer" : `Hace ${d} días`;
};
export const arDate = (ms: number) => arDisplay.format(new Date(ms));
export const effectivePurchaseDate = (p: { orderedAt?: number | null; purchasedAt: number }) => p.orderedAt ?? p.purchasedAt;

export type AssignCandidate = {
  itemId: number; productId: string; purchaseId: string; number: number;
  supplier: string; reference: string | null; name: string | null;
  /** Fecha efectiva (ms). */
  effectiveAt: number;
  /** Unidades del renglón de compra y unidades libres para asignar (las calcula el servidor). */
  quantity: number; free: number;
};

/** Solo el mismo producto: nunca se ofrece la compra de otro producto. */
export const compatibleCandidates = <C extends Pick<AssignCandidate, "productId">>(all: readonly C[], productId: string) => all.filter((c) => c.productId === productId);

export const byRecency = <C extends Pick<AssignCandidate, "effectiveAt" | "number" | "itemId">>(a: C, b: C) =>
  b.effectiveAt - a.effectiveAt || b.number - a.number || a.itemId - b.itemId;

/** Separa las compras con unidades libres en recientes (visibles) y anteriores (detrás del botón). */
export function splitByRecency<C extends AssignCandidate>(candidates: readonly C[], now: number, days = RECENT_DAYS) {
  const sorted = candidates.filter((c) => c.free > 0).sort(byRecency);
  let recent = sorted.filter((c) => isRecentPurchase(c.effectiveAt, now, days));
  const fallback = recent.length === 0 && sorted.length > 0;
  if (fallback) recent = [sorted[0]];
  const shown = new Set(recent.map((c) => c.itemId));
  const older = sorted.filter((c) => !shown.has(c.itemId));
  return { recent, older, olderCount: older.length, fallback };
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Busca entre TODAS las compras compatibles (también las de más de 10 días): «#24» o «24» por número exacto; si no, por nombre de la compra,
 * proveedor, referencia o id interno (sin distinguir mayúsculas ni tildes); un número también encuentra nombres o referencias que lo contengan, después del número exacto. Devuelve de la más reciente a la más antigua.
 */
export function searchCandidates<C extends AssignCandidate>(candidates: readonly C[], query: string): C[] {
  const q = fold(query);
  if (!q) return [];
  const num = purchaseNumberQuery(query);
  const hits = candidates.filter((c) => {
    if (c.free <= 0) return false;
    if (num !== null && c.number === num) return true;
    // «24» o «#24» es un número de compra: no coincide con el id interno (CO-…), sí con un nombre o una referencia que lo contenga («Pedido 131149»).
    const fields = num !== null ? [c.name, c.reference] : [c.name, c.supplier, c.reference, c.purchaseId];
    return fields.some((f) => f && fold(f).includes(num !== null ? String(num) : q));
  });
  // El número exacto va primero; el resto, de la más reciente a la más antigua.
  return hits.sort((a, b) => Number(b.number === num) - Number(a.number === num) || byRecency(a, b));
}

/** Cantidad sugerida: lo que falta, sin superar lo disponible. */
export const suggestedQuantity = (room: number, free: number) => Math.max(1, Math.min(room, free));

/** Con una única compra compatible, queda propuesta (sin asignar: el dueño confirma con «Asignar»). */
export function singleProposal(candidates: readonly AssignCandidate[], room: number) {
  const usable = candidates.filter((c) => c.free > 0);
  if (room <= 0 || usable.length !== 1) return null;
  return { itemId: usable[0].itemId, quantity: suggestedQuantity(room, usable[0].free) };
}
