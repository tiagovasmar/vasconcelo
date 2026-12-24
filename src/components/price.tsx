import { PRICE_PENDING } from "@/features/catalog/commercial";
import { offerDate } from "@/features/marketing/ofertas";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import type { Product } from "@/content/schema";

/**
 * Precio público: pesos como precio principal y, debajo, el valor base en USD en tamaño menor. El precio en pesos ya viene convertido
 * por el servidor (dólar blue venta, múltiplos de $100); acá solo se muestra. Pendiente nunca se ve como $0.
 */
export function Price({ product, size = "card", className = "" }: { product: Pick<Product, "priceMinor" | "priceUsdMinor" | "offer">; size?: "card" | "page"; className?: string }) {
  const ars = product.priceMinor;
  const usd = product.priceUsdMinor ?? null;
  const big = ars === null ? (size === "page" ? "text-2xl sm:text-4xl" : "text-base leading-tight sm:text-xl") : size === "page" ? "text-3xl sm:text-5xl" : "text-lg sm:text-2xl";
  return (
    <div className={className}>
      {product.offer && ars !== null && (
        <p className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 ${size === "page" ? "mb-1 text-base" : "text-xs sm:text-sm"}`} data-testid="oferta">
          <s className="text-ink/65"><span className="sr-only">Precio anterior: </span>{formatARS(product.offer.previousMinor)}</s>
          {product.offer.pct > 0 && <b className="whitespace-nowrap rounded bg-vermilion px-1.5 py-0.5 text-[.7rem] font-bold leading-tight text-white sm:text-xs">{product.offer.pct}% OFF</b>}
        </p>
      )}
      <p className={`font-extrabold ${big}`} data-testid="precio">{ars === null ? PRICE_PENDING : formatARS(ars)}</p>
      {usd !== null && (
        <p className={`font-semibold text-ink/65 ${size === "page" ? "mt-0.5 text-sm" : "text-[.7rem] sm:text-xs"}`} data-testid="precio-usd">
          {formatUSD(usd)}{ars === null ? " · valor en pesos no disponible por ahora" : size === "card" ? <span className="max-sm:hidden"> · dólar blue venta</span> : " · dólar blue venta"}
        </p>
      )}
      {product.offer && ars !== null && <p className={`font-semibold text-vermilion ${size === "page" ? "mt-1 text-sm" : "text-[.7rem] sm:text-xs"}`}>{size === "page" ? `Oferta hasta el ${offerDate(product.offer.until)}. No suma otros descuentos ni cupones.` : `Hasta el ${offerDate(product.offer.until)}`}</p>}
    </div>
  );
}
