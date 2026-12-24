import { catalog } from "@/content/catalog";
import { type Db } from "@/db/client";
import { applyOverrides, loadOverrides } from "@/features/catalog/overrides";
import { getEffectiveRate } from "@/features/fx/service";
import { loadSingleProducts } from "@/features/singles/productos";

export async function adminProducts(db:Db) {
  const [fx,overrides,singles]=await Promise.all([getEffectiveRate(db),loadOverrides(db),loadSingleProducts(db)]);
  const products=applyOverrides([...catalog.products,...singles.products],overrides,fx)
    .filter(p=>!p.retired).map(p=>({
      id:p.id, title:p.title, sku:p.sku, stock:p.stockQuantity ?? null, single:p.kind==="single",
      active:p.active && (p.kind!=="single" || singles.states.get(p.id)?.display==="publicado"),
      usd:p.priceUsdMinor ?? null, ars:p.priceMinor ?? null,
    })).sort((a,b)=>a.title.localeCompare(b.title,"es"));
  return { products, fx, singles };
}
export type AdminProduct = Awaited<ReturnType<typeof adminProducts>>["products"][number];

