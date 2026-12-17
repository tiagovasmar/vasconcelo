import { CRITICAL_FIELDS, FIELD_LABEL, isDoubtful } from "./modelo";
import type { SingleState } from "./estado";
import type { SingleCost } from "./costos";

export const MISSING_PRICE = "Falta el precio de venta.";

/**
 * Qué le falta a un single para publicarse (errores) y qué conviene revisar (avisos). La usa la planilla, la ficha y el servidor al publicar:
 * nada se publica con errores. Los avisos no bloquean (costo provisional, foto de referencia, baja resolución).
 */
export function readiness(s: SingleState, cost: SingleCost | undefined, extra: { duplicateCert?: boolean } = {}): { errors: string[]; warnings: string[] } {
  const r = s.row;
  const errors: string[] = [];
  const warnings: string[] = [];
  if (r.priceUsdMinor === null) errors.push(MISSING_PRICE);
  if (!r.cardName && !r.characterName) errors.push("Falta el nombre de la carta.");
  if (!r.grader) errors.push("Falta la certificadora (o «Sin gradear»).");
  else if (r.grader !== "sin_gradear" && !r.grade) errors.push("Falta la calificación.");
  if (r.grader === "otra" && !r.graderOther) errors.push("Escribí el nombre de la certificadora.");
  const doubtful = CRITICAL_FIELDS.filter((f) => isDoubtful(s.meta, f));
  if (doubtful.length) errors.push(`Confirmá: ${doubtful.map((f) => FIELD_LABEL[f]).join(", ")}.`);
  const usable = s.photos.filter((p) => p.authorized);
  if (!usable.length) {
    errors.push(s.photos.some((p) => p.photoSource === "proveedor_referencia" && !p.authorized)
      ? "La foto es de referencia del proveedor: confirmá que podés usarla o subí una foto propia del ejemplar."
      : "Falta una foto apta para la tienda.");
  }
  if (r.source === "compra" && !s.item) errors.push("El renglón de la compra ya no existe.");
  if (s.item && r.unitIndex !== null && r.unitIndex > s.item.quantity) errors.push(`El renglón de la compra ahora tiene ${s.item.quantity} unidades: esta era la unidad ${r.unitIndex}. Revisá la compra o excluí la carta.`);
  if (s.item && s.committedElsewhere >= s.item.quantity) errors.push("Todas las unidades de este renglón están asignadas a pedidos o uso personal: no se puede ofrecer como stock propio.");
  if (extra.duplicateCert) warnings.push("Otra carta tiene el mismo número de certificación de la misma empresa.");
  if (cost?.kind === "provisional") warnings.push("Costo provisional: faltan gastos de la compra.");
  if (cost?.kind === "pendiente") warnings.push("Costo pendiente.");
  if (s.photos.some((p) => p.lowResolution && p.authorized)) warnings.push("Foto en baja resolución: conviene reemplazarla.");
  if (usable.some((p) => p.photoSource === "proveedor_referencia")) warnings.push("Se publica con foto de referencia del proveedor (pendiente de foto propia).");
  if (r.aiStatus === "error") warnings.push(`La IA no pudo analizarla: ${r.aiError ?? "reintentá"}.`);
  if (r.aiNotes) warnings.push(r.aiNotes);
  return { errors, warnings };
}
