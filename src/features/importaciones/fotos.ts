import { z } from "zod/v4";

export const PhotoOutput = z.object({
  supplier: z.string(), taobao: z.boolean(), currency: z.enum(["RMB", "USD", "JPY", "ARS", "unknown"]),
  date: z.string().nullable(), references: z.array(z.string()), warnings: z.array(z.string()),
  merchandise: z.string().nullable(), feeIncluded: z.boolean(),
  lines: z.array(z.object({
    name: z.string(), original: z.string(), quantity: z.number().nullable(),
    unitPrice: z.string().nullable(), reference: z.string().nullable(), uncertain: z.boolean(),
  })),
});
export type PhotoOutput = z.infer<typeof PhotoOutput>;
export type PhotoReview = ReturnType<typeof normalizePhotos> & {
  duplicates: string[];
  matches: Array<{ productId: string | null; key: string }>;
};

export function photoMinor(value: string | null) {
  if (!value || !/^\d{1,9}(?:[.,]\d{1,2})?$/.test(value)) return null;
  const n = Math.round(Number(value.replace(",", ".")) * 100);
  return n > 0 ? n : null;
}

export function normalizePhotos(input: PhotoOutput) {
  const warnings = input.warnings.slice(0, 8).map(s => s.slice(0, 250));
  const date = input.date && z.iso.date().safeParse(input.date).success ? input.date : null;
  const references = [...new Set([...input.references, ...input.lines.map(l => l.reference)]
    .filter((s): s is string => !!s && /^[A-Za-z0-9-]{4,40}$/.test(s)))];
  const seen = new Set<string>();
  const lines = input.lines.map(l => {
    const quantity = l.quantity && Number.isInteger(l.quantity) && l.quantity > 0 && l.quantity <= 1000000 ? l.quantity : null;
    const unitMinor = photoMinor(l.unitPrice);
    const name = l.name.trim().slice(0,150);
    const original = l.original.trim().slice(0,150);
    const id = JSON.stringify([l.reference, original || name, quantity, unitMinor]);
    const repeated = seen.has(id);
    seen.add(id);
    return { name, original, quantity, unitMinor, reference: l.reference?.slice(0,40), repeated,
      uncertain: repeated || l.uncertain || !quantity || !unitMinor || !name };
  });
  const sum = lines.reduce((n,l) => n + (l.unitMinor ?? 0) * (l.quantity ?? 0), 0);
  const expected = photoMinor(input.merchandise);
  if (expected && sum !== expected) warnings.push("Los artículos no coinciden con el importe leído. Revisá descuentos, redondeos y capturas incompletas.");
  if (lines.some(l => l.repeated)) warnings.push("Hay posibles renglones repetidos. Revisalos antes de guardar.");
  if (input.feeIncluded) warnings.push("La comisión podría estar incluida. El porcentaje automático queda desactivado.");
  if (!date) warnings.push("Completá la fecha de compra.");
  const reference = references.join(", ");
  if (reference.length > 120) warnings.push("Hay demasiadas referencias para el campo. Completalo manualmente.");
  return { supplier: (input.taobao ? "Taobao" : input.supplier.trim()).slice(0,80), date, currency: input.currency,
    taobao: input.taobao, feeIncluded: input.feeIncluded, lines, warnings, references, reference: reference.length <= 120 ? reference : "", sum, expected };
}
