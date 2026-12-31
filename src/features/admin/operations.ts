import { applyStoreOffers } from "@/features/catalog/ofertas-tienda";
import { catalog } from "@/content/catalog";
import { type Db } from "@/db/client";
import { applyOverrides, loadOverrides, loadStoreOffers } from "@/features/catalog/overrides";
import { getEffectiveRate } from "@/features/fx/service";
import { loadSingleProducts } from "@/features/singles/productos";

export async function adminProducts(db:Db, withOffers = false) {
  const [fx,overrides,singles,offers]=await Promise.all([getEffectiveRate(db),loadOverrides(db),loadSingleProducts(db),withOffers ? loadStoreOffers(db) : {}]);
  const products=applyStoreOffers(applyOverrides([...catalog.products,...singles.products],overrides,fx),offers,fx.rate10k)
    .filter(p=>!p.retired).map(p=>({
      id:p.id, title:p.title, sku:p.sku, stock:p.stockQuantity ?? null, single:p.kind==="single",
      active:p.active && (p.kind!=="single" || singles.states.get(p.id)?.display==="publicado"),
      ...(withOffers && p.offer ? { offerUntil: p.offer.until } : {}),
      usd:p.priceUsdMinor ?? null, ars:p.priceMinor ?? null,
    })).sort((a,b)=>a.title.localeCompare(b.title,"es"));
  return { products, fx, singles };
}
export type AdminProduct = Awaited<ReturnType<typeof adminProducts>>["products"][number];

