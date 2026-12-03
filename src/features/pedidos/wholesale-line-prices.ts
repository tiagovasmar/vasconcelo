import { formatUSD } from "@/features/fx/convert";

const formatARSWithCents = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

type SavedLinePrice = {
  quantity: number; unitPriceUsdMinor: number | null; unitPriceMinor: number; lineSubtotalMinor: number;
};

export function wholesaleLinePrice(line: SavedLinePrice) {
  if (line.unitPriceUsdMinor !== null && line.unitPriceUsdMinor > 0) {
    return { unit: line.unitPriceUsdMinor, subtotal: line.unitPriceUsdMinor * line.quantity, currency: "USD" as const };
  }
  if (line.unitPriceMinor > 0 && line.lineSubtotalMinor > 0) {
    return { unit: line.unitPriceMinor, subtotal: line.lineSubtotalMinor, currency: "ARS" as const };
  }
  return null;
}

export function formatWholesaleLinePrice(amount: number, currency: "USD" | "ARS") {
  return currency === "USD" ? formatUSD(amount) : `$${formatARSWithCents.format(amount / 100)} ARS`;
}
