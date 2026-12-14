export type WeightRate = { grams: number; cents: number };

export function weightRate(kg: string, price: string): WeightRate | null {
  if (!/^\d{1,4}([.,]\d{1,3})?$/.test(kg) || !/^\d{1,4}([.,]\d{1,2})?$/.test(price)) return null;
  const grams = Math.round(Number(kg.replace(",", ".")) * 1000);
  const cents = Math.round(Number(price.replace(",", ".")) * 100);
  return grams && cents && grams * cents >= 500 ? { grams, cents } : null;
}

export const freightCents = ({ grams, cents }: WeightRate) => Math.round(grams * cents / 1000);
