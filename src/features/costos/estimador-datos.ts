import { catalog } from "@/content/catalog";
import type { AverageRow } from "./average-sheet";
import type { CostPart } from "./cost-lines";
import type { EstimateSample } from "./estimador";
import { sizeInfo, sizeOf, type SizeMap } from "./product-size";

const byId = new Map(catalog.products.map((p) => [p.id, p]));

/** Productos sellados con precio de compra conocido. Un concepto a medio cargar no se usa: daría un estimado más barato que el real. */
export function estimateSamples(rows: AverageRow[], sizes: SizeMap): EstimateSample[] {
  return rows.flatMap((r) => {
    const product = byId.get(r.productId);
    const goods = r.lines.goods.value?.usd;
    if (r.group !== "sellados" || !product || !r.units || r.lines.goods.missing || !goods) return [];
    const amount = (part: CostPart) => r.lines[part].missing || r.lines[part].estimated ? null : r.lines[part].value?.usd ?? null;
    return [{ productId: r.productId, kind: product.kind, language: product.language, size: sizeOf(r.productId, sizes), units: r.completeUnits || r.units,
      goods, commission: amount("commission"), other: amount("other"), freight: amount("freight"), customs: amount("customs") }];
  });
}

export type EstimateProduct = { id: string; title: string; kind: string; language: string; size: number; sizeKnown: boolean; image: string | null; priceUsdMinor: number | null };
export function estimateProducts(sizes: SizeMap, prices: Map<string, { title: string; usd: number | null }>): EstimateProduct[] {
  return catalog.products.filter((p) => !p.retired && p.kind !== "single" && p.kind !== "accessory").map((p) => {
    const size = sizeInfo(p.id, sizes), own = prices.get(p.id);
    return { id: p.id, title: own?.title ?? p.title, kind: p.kind, language: p.language, size: size.cards, sizeKnown: size.source !== "estimado", image: p.images[0]?.src ?? null, priceUsdMinor: own?.usd ?? null };
  }).sort((a, b) => a.title.localeCompare(b.title, "es"));
}
