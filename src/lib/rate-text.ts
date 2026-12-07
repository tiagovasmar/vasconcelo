/** Cotización escrita por el dueño («1.450», «1450,5», «9,15») → pesos por unidad × 10.000. null si no se entiende. */
export function pesosPerUnit10k(text: string | null | undefined) {
  const t = (text ?? "").trim().replace(/\s/g, "").replace(/^\$/, "");
  const normalized = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : /^\d+(,\d+)?$/.test(t) ? t.replace(",", ".") : /^\d+(\.\d+)?$/.test(t) ? t : "";
  const n = Math.round(Number(normalized) * 10_000);
  return normalized && Number.isSafeInteger(n) && n > 0 && n <= 10_000_000_000 ? n : null;
}
