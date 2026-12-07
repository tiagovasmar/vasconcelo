export const MAX_QUOTE_VARIANTS = 12;
export const MAX_QUOTE_PHOTO_EDGE = 384;
export const MAX_QUOTE_PHOTO_URL = 36_000;
export const MIN_QUOTE_RATE = 10_000;
export const MAX_QUOTE_RATE = 500_000;

const decimal = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const whole = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

/** Importe en la moneda original (centavos de esa moneda; el yen se guarda igual, ×100, y se muestra sin decimales). */
export function quoteAmount(amount: number, currency: "RMB" | "USD" | "JPY") {
  return currency === "JPY" ? `JPY ${whole.format(amount / 100)}` : `${currency} ${decimal.format(amount / 100)}`;
}

export function quoteDecimal(text: string, digits: 2 | 4): number | null {
  const value = text.trim();
  if (!(digits === 2 ? /^\d{1,7}(?:[.,]\d{1,2})?$/ : /^\d{1,3}(?:[.,]\d{1,4})?$/).test(value)) return null;
  return Math.round(Number(value.replace(",", ".")) * 10 ** digits);
}

export function usdFromRmb(rmbCents: number, rate: number) {
  return Math.round(rmbCents * 10_000 / rate);
}

/** Importe de un gasto en su moneda original y su equivalente en pesos: «JPY 7.292 ≈ $ 58.861». Si es en pesos, solo los pesos. */
export function expenseAmountText(e: { currency?: string | null; amountOriginalMinor?: number | null; amountMinor: number | null }, pesos: (minor: number) => string) {
  if (e.amountMinor === null) return "Pendiente";
  const cur = e.currency;
  if (!cur || cur === "ARS" || e.amountOriginalMinor === null || e.amountOriginalMinor === undefined || !["RMB", "USD", "JPY"].includes(cur)) return pesos(e.amountMinor);
  return `${quoteAmount(e.amountOriginalMinor, cur as "RMB" | "USD" | "JPY")} ≈ ${pesos(e.amountMinor)}`;
}
