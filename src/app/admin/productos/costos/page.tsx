import { CostEstimator } from "@/components/cost-estimator";
import { getDb } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { estimateProducts, estimateSamples } from "@/features/costos/estimador-datos";
import { loadSizes } from "@/features/costos/product-size";
import { getKiloRate } from "@/features/costos/samurai-rate";
import { insightsData } from "@/features/costos/insights-data";
import { costParams, profitMode } from "@/features/costos/sheet-views";
import { requireAdmin } from "@/server/admin";
import { Prices } from "./prices";

export const dynamic = "force-dynamic";
export const metadata = { title: "Costos y rentabilidad" };

/** Una sola pantalla para el costo promedio, el precio, la ganancia y el margen de cada producto (antes eran dos). Simular no cambia precios. */
export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/productos/costos");
  const params = await searchParams, db = getDb();
  const [{rows,samurai,resto,rate,history}, sizes, {products}, kiloCents] = await Promise.all([
    insightsData(db),loadSizes(db),adminProducts(db),getKiloRate(db),
  ]);
  const averages = [...new Set(rows.flatMap((r) => r.average ?? []))];
  const query = costParams(params).q, mode = profitMode(params.ver);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Costos y rentabilidad</h1>
    <p className="max-w-3xl text-sm text-ink/75">Cuánto te cuesta cada producto en promedio, a cuánto lo vendés y cuánto te deja. Tocá «+» para ver de dónde sale el costo.</p>
    <CostEstimator samples={estimateSamples(averages, sizes)} rate10k={rate} products={estimateProducts(sizes, new Map(products.map((p) => [p.id, { title: p.title, usd: p.usd }])))} />
    <Prices key={`${query}|${mode}`} history={history} rows={rows} samurai={samurai} resto={resto} rate={rate} kiloCents={kiloCents} initialQuery={query} initialMode={mode} />
  </div>;
}
