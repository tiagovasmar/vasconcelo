/**
 * Número corto y correlativo de cada compra (#1, #2…), asignado por la base al crearla (secuencia `cost_purchase_number_seq`, migración 0034).
 * Es permanente: no cambia al editar, eliminar o archivar otras compras, y nunca se reutiliza. El id interno (CO-…) y la referencia del proveedor se conservan.
 */
export const purchaseCode = (n: number | null | undefined) => (n ? `#${n}` : "");

/** «Proveedor · referencia» precedido del número: «#24 · Samurai Sword Tokyo · Pedido 131149». */
export const purchaseTitle = (p: { number?: number | null; supplier: string; reference?: string | null }) =>
  [purchaseCode(p.number), p.supplier, p.reference].filter(Boolean).join(" · ");

/** «#24», «# 24» o «24» (solo dígitos) buscan esa compra por número. */
export function purchaseNumberQuery(q: string): number | null {
  const m = /^#\s*(\d{1,7})$/.exec(q.trim()) ?? /^(\d{1,7})$/.exec(q.trim());
  return m ? Number(m[1]) : null;
}

const PURCHASE_ID = /\bCO-[0-9A-F]{10}\b/g;
/** Reemplaza los id internos de compra (CO-…) en un texto del historial por su número, conservando el id entre paréntesis. */
export function withPurchaseNumbers(text: string, numbers: ReadonlyMap<string, number>): string {
  return text.replace(PURCHASE_ID, (id) => (numbers.has(id) ? `#${numbers.get(id)} (${id})` : id));
}
export const purchaseIdsIn = (text: string) => [...new Set(text.match(PURCHASE_ID) ?? [])];
