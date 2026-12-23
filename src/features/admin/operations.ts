import { catalog } from "@/content/catalog";
import { type Db } from "@/db/client";
import { applyOverrides, loadOverrides } from "@/features/catalog/overrides";
import { getEffectiveRate } from "@/features/fx/service";
import { loadSingleProducts } from "@/features/singles/productos";
import { singleCosts } from "@/features/singles/costos";
import { averageCosts } from "@/features/costos/service";
import { trackedCosts } from "@/features/costos/tracked";
import { listProductCosts } from "@/features/costos/product-costs";
import { usdToArsExactMinor } from "@/features/fx/convert";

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

export async function profitProducts(db:Db) {
  const {products,fx,singles}=await adminProducts(db);
  const ids=products.map(p=>p.id);
  const [avg,tracked,ref,individual]=await Promise.all([averageCosts(db,ids),trackedCosts(db),listProductCosts(db,ids),singleCosts(db,[...singles.states.values()],fx.rate10k)]);
  return {rate:fx.rate10k, rows:products.map(p=>{
    const c=ref.get(p.id)?.cost;
    const single=individual.get(singles.states.get(p.id)?.row.id ?? "");
    const manual=c?.currency==="ARS"?c.amountMinor:c && fx.rate10k?usdToArsExactMinor(c.amountMinor,fx.rate10k):null;
    // El costo de las compras asignadas a pedidos por mayor vale más que una referencia cargada a mano.
    const linked=tracked.products.get(p.id)?.unitCostMinor;
    const cost=single ? single.finalArsMinor : avg.get(p.id) ?? linked ?? manual;
    const basis=cost===null?"Pendiente":single?single.kind==="provisional"?"Provisional":"Ejemplar":avg.has(p.id)?"Promedio":linked!=null?"Compras asignadas":"Referencia";
    return {...p,cost,basis};
  })};
}
