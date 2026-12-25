import Link from "next/link";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { SheetCell } from "@/components/admin-sheet";
import { ManualPriceForm, MarketSources, MarketUndo, PendingOffers } from "@/components/market-tools";
import { catalog } from "@/content/catalog";
import { getDb } from "@/db/client";
import { adminProducts } from "@/features/admin/operations";
import { averageCostSheet } from "@/features/costos/average-sheet";
import { pair } from "@/features/costos/pairs";
import { compareMarket, FRESH_DAYS, loadMarket } from "@/features/mercado/service";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Precios de la competencia" };
const path = "/admin/productos/mercado";
const day = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
/** Tiendas argentinas cuya página pública y robots.txt se revisaron el 25/12/2026. */
const TESTED = [
  { name: "Café de Coleccionables", url: "https://www.cafedecoleccionables.com.ar/cartas-pokemon-tcg/pokemon-tcg-idioma-japones" },
  { name: "Shibuya Comic Store", url: "https://www.shibuyacomicstore.com.ar/trading-card-game/pokemon/booster-box1" },
  { name: "Al Battle TCG", url: "https://albattletcg.com/pokemon" },
  { name: "Dojo Manga Store", url: "https://www.dojomangastore.com.ar/tcg/booster-box-japonesa" },
];
const box = "mt-5 border border-ink/20 bg-white p-4";

export default async function MarketPage() {
  await requireAdmin(path);
  const db = getDb();
  const [market, { products, fx }, costs] = await Promise.all([loadMarket(db), adminProducts(db), averageCostSheet(db)]);
  const rate = fx.rate10k, view = compareMarket(market, rate);
  const options = products.filter((p) => !p.single).map((p) => ({ id: p.id, title: p.title }));
  const rows = view.rows.flatMap((r) => { const own = products.find((p) => p.id === r.productId); return own ? [{ ...r, own, cost: costs.rows.find((c) => c.productId === r.productId && c.complete)?.total ?? null, gap: own.ars && r.median ? (own.ars - r.median) / r.median * 100 : null }] : []; })
    .sort((a, b) => Math.abs(b.gap ?? -1) - Math.abs(a.gap ?? -1) || a.own.title.localeCompare(b.own.title, "es"));
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Precios de la competencia</h1>
    <p className="max-w-3xl text-sm text-ink/75">A cuánto venden otros en Argentina lo mismo que vos. Tus precios no cambian solos.</p>

    {rows.length > 0 ? <div className="sheet-wrap mt-4" tabIndex={0} role="region" aria-label="Comparación de precios"><table className="sheet" data-testid="mercado-comparacion">
      <thead><tr>{["Producto", "Tiendas", "Tu precio", "Más barato", "Precio del medio", "Más caro", "Vos contra el medio", "Tu costo", "Ganancia al precio del medio"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => { const median = r.median === null ? null : pair(r.median, rate), profit = median && r.cost ? { ars: median.ars - r.cost.ars, usd: median.usd === null || r.cost.usd === null ? null : median.usd - r.cost.usd } : null;
        return <AdminSheetRow key={r.productId} name={r.own.title} columns={9} testId={`mercado-${r.productId}`}
          head={<div className="flex items-center gap-2"><AdminOrderProductPhoto src={catalog.products.find((p) => p.id === r.productId)?.images[0]?.src} title={r.own.title} size={36} /><Link href={`/admin/productos/${r.productId}`} prefetch={false} className="font-semibold hover:underline">{r.own.title}</Link></div>}
          cells={<>
            <td data-label="Tiendas"><strong>{r.stores || "—"}</strong></td>
            <SheetCell label="Tu precio" value={r.own.ars ? pair(r.own.ars, rate) : null} empty={<em>Sin precio</em>} />
            <SheetCell label="Más barato" value={r.min === null ? null : pair(r.min, rate)} />
            <SheetCell label="Precio del medio" tone="cost" value={median} empty={<em>Sin precios vigentes</em>} />
            <SheetCell label="Más caro" value={r.max === null ? null : pair(r.max, rate)} />
            <td data-label="Vos contra el medio">{r.gap === null ? "—" : <strong>{Math.abs(r.gap) < 1 ? "igual" : `${Math.abs(r.gap).toFixed(0)} % más ${r.gap > 0 ? "caro" : "barato"}`}</strong>}</td>
            <SheetCell label="Tu costo" value={r.cost} empty={<em>Falta costo</em>} />
            <SheetCell label="Ganancia al precio del medio" value={profit} tone={profit?.usd == null ? undefined : profit.usd < 0 ? "bad" : "good"} note={profit?.usd != null && median?.usd ? `${(profit.usd / median.usd * 100).toFixed(0)} % de la venta` : undefined} />
          </>}
          detail={<table className="sheet-mini"><caption>De dónde salen</caption><thead><tr><th scope="col">Tienda</th><th scope="col">Precio</th><th scope="col">Visto</th><th scope="col"><span className="sr-only">Acciones</span></th></tr></thead>
            <tbody>{r.prices.map((p) => <tr key={p.key}><th scope="row">{p.url ? <a href={p.url} target="_blank" rel="noreferrer noopener" className="font-semibold underline underline-offset-2">{p.store}</a> : p.store}<small>{p.manual ? "cargado a mano" : p.name}</small></th>
              <td><strong>{formatARS(p.arsMinor)}</strong>{p.available === false && <small>sin stock: no cuenta</small>}</td><td>{day.format(p.at)}{p.old && <small>viejo: no cuenta</small>}</td><td><MarketUndo id={p.key} manual={p.manual} /></td></tr>)}</tbody></table>} />; })}</tbody>
    </table></div> : <p className={`${box} text-sm`}>Todavía no hay precios para comparar. Agregá una tienda o cargá un precio a mano.</p>}

    {view.pending.length > 0 && <section className={box} aria-labelledby="mercado-pend"><h2 id="mercado-pend" className="text-lg font-semibold">Confirmar productos ({view.pending.length})</h2>
      <p className="text-sm text-ink/75">Decí qué producto tuyo es cada uno. Se confirma una sola vez.</p><PendingOffers offers={view.pending} products={options} /></section>}

    <div className="grid gap-x-5 lg:grid-cols-2">
      <section className={box} aria-labelledby="mercado-tiendas"><h2 id="mercado-tiendas" className="text-lg font-semibold">Tiendas que se leen solas</h2>
        <p className="mb-3 text-sm text-ink/75">Pegá el enlace de una categoría. Se actualiza una vez por día.</p>
        <MarketSources tested={TESTED} sources={market.sources.map((s) => ({ id: s.id, name: s.name, url: s.url, offers: s.offers.length, read: s.readAt ? day.format(s.readAt) : null, error: s.error }))} /></section>
      <section className={box} aria-labelledby="mercado-mano"><h2 id="mercado-mano" className="text-lg font-semibold">Cargar un precio a mano</h2>
        <p className="mb-3 text-sm text-ink/75">Para <a href="https://tcg.fans" target="_blank" rel="noreferrer noopener" className="font-semibold underline">TCG Fans</a>, Mercado Libre o Instagram, que no permiten que un sistema lea sus precios.</p>
        <ManualPriceForm products={options} /></section>
    </div>
    <p className="mt-4 text-xs text-ink/70">Se compara el precio de lista, sin descuentos por transferencia. Cada tienda cuenta una vez, con su precio más bajo. No cuentan los productos sin stock ni los precios de hace más de {FRESH_DAYS} días. Los precios en dólares se pasan a pesos con tu cotización de hoy.</p>
  </div>;
}
