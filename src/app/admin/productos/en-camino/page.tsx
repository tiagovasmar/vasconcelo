import { AdminIncomingPurchases, AdminIncomingRemove, AdminIncomingSince } from "@/components/admin-incoming-since";
import { MoneyField } from "@/components/money-field";
import Link from "next/link";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { getDb } from "@/db/client";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { SheetBreakdown, SheetCell, SheetCostCells, SheetMoney, usedParts } from "@/components/admin-sheet";
import { PART_LABEL, type CostPart } from "@/features/costos/cost-lines";
import { addPairs, timesPair, type Pair } from "@/features/costos/unit-costs";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { incomingProfit, type IncomingProfit, type IncomingTrip } from "@/features/importaciones/incoming-profit";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stock en camino" };

const count = (n: number) => `${n} ${n === 1 ? "unidad" : "unidades"}`;
const TRIP: Record<IncomingTrip["state"], { text: string; tone: string }> = {
  sin_despacho: { text: "Todavía no salió", tone: "bg-white text-ink/80" },
  preparando: { text: "Todavía no salió", tone: "bg-white text-ink/80" },
  viaja: { text: "En camino", tone: "bg-gold/50 text-ink" },
  en_miami: { text: "En Miami", tone: "bg-emerald/15 text-emerald" },
  llego: { text: "Llegó, falta recibir", tone: "bg-emerald/15 text-emerald" },
};

/** Unidades que ya salieron (viajando, en Miami o llegadas sin recibir). */
const travelingUnits = (sources: IncomingProfit["sources"]) => sources.flatMap((s) => s.trips)
  .filter((t) => t.state !== "sin_despacho" && t.state !== "preparando").reduce((n, t) => n + t.units, 0);

/** Estado de esas unidades y el despacho en el que vienen. */
function Trip({ t }: { t: IncomingTrip }) {
  const d = t.dispatch;
  return <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <strong>{count(t.units)}</strong>
    <span className={`rounded-md px-1.5 py-0.5 font-semibold ${TRIP[t.state].tone}`}>{TRIP[t.state].text}</span>
    {!d ? <span className="text-ink/75">Sin despacho</span> : <span className="[overflow-wrap:anywhere]">
      {t.state === "en_miami" ? "Llegó en " : t.state === "preparando" ? "Va a salir en " : "Viene en "}
      <Link href={`/admin/compras?vista=${d.leg === "miami" ? "miami" : "despachos"}#${d.id}`} prefetch={false} className="font-semibold text-emerald underline underline-offset-2">{d.label}</Link>
      {d.leg === "miami" ? " (a Miami)" : " (a Argentina)"}
      {d.trackingNumber && <> · {d.carrier || "Guía"} {d.trackingUrl ? <a href={d.trackingUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{d.trackingNumber} ↗</a> : d.trackingNumber}</>}
    </span>}
  </li>;
}

const tone = (usd: number | null) => usd === null ? undefined : usd < 0 ? "bad" as const : "good" as const;

function Row({ p, parts }: { p: IncomingProfit; parts: CostPart[] }) {
  const traveling = travelingUnits(p.sources);
  const sources = [...p.sources].sort((a, b) => Number(travelingUnits([b]) > 0) - Number(travelingUnits([a]) > 0));
  const href = !p.card ? `/admin/productos/${p.productId}` : p.card.singleId ? `/admin/singles/${p.card.singleId}` : `/admin/compras/${p.sources[0].purchaseId}`;
  const price: Pair | null = p.priceMinor === null ? null : { ars: p.priceMinor, usd: p.priceUsdMinor };
  const profit: Pair | null = p.profitMinor === null ? null : { ars: p.profitMinor, usd: p.profitUsdMinor };
  const pending = p.priceMinor === null ? "Falta el precio" : "Falta costo";
  return <AdminSheetRow name={p.title} columns={parts.length + 6} testId={`en-camino-${p.productId}`}
    head={<div className="flex items-center gap-2"><AdminOrderProductPhoto src={p.image ?? undefined} title={p.title} size={36} />
      <div className="min-w-0"><Link href={href} prefetch={false} className="font-semibold hover:underline">{p.title}</Link>
        <small>{traveling === 0 ? "Todavía no salió" : traveling === p.units ? "En camino" : `${traveling} de ${p.units} en camino`}{p.card && !p.card.singleId && " · sin publicación"}</small></div></div>}
    cells={<>
      <td data-label="Unidades"><strong>{p.units}</strong></td>
      <SheetCostCells lines={p.lines} parts={parts} />
      <SheetCell label={p.complete ? "Costo final c/u" : "Costo hasta ahora c/u"} value={p.soFarMinor === null ? null : p.cost} empty={<em>Falta cotización</em>} tone="cost" note={!p.complete ? "hasta ahora" : p.usesReference ? "estimado" : undefined} />
      <SheetCell label="Precio de venta c/u" value={price} empty={<em>Sin precio</em>} note={!price && p.suggestedUsdMinor ? `Sugerido ${formatUSD(p.suggestedUsdMinor)}` : undefined} />
      <SheetCell label="Ganancia c/u" value={profit} empty={<em>{pending}</em>} tone={profit ? tone(profit.usd) : undefined} note={profit && p.margin !== null ? `${p.margin.toFixed(0)} % de la venta` : undefined} />
      <SheetCell label="Ganancia total" value={profit && timesPair(profit, p.units)} tone={profit ? tone(profit.usd) : undefined} />
    </>}
    detail={<>
      <SheetBreakdown title="Desglose" lines={p.lines} total={p.cost} complete={p.complete} units={p.units} extra={[["Precio de venta", price, undefined], ["Ganancia", profit, profit ? tone(profit.usd) : undefined]]} />
      <div className="min-w-0 max-w-2xl text-xs" data-testid="en-camino-compras">
        <p className="text-[13px] font-bold">Compras y despachos</p>
        {!price && p.suggestedUsdMinor && <p>Precio sugerido: {formatUSD(p.suggestedUsdMinor)}</p>}
        <ul className="mt-1 divide-y divide-ink/15 border border-ink/15 bg-white px-3">
          {sources.map((s) => <li key={`${s.itemId}-${s.shipmentId ?? ""}`} className="space-y-1 py-2" data-testid="en-camino-origen">
            <p className="[overflow-wrap:anywhere]"><span className="text-ink/70">Compra </span><Link href={`/admin/compras/${s.purchaseId}`} prefetch={false} className="font-semibold underline underline-offset-2">{s.purchase}</Link> <AdminIncomingRemove purchaseId={s.purchaseId} title={s.purchase} /></p>
            <ul className="space-y-1">{s.trips.map((t, i) => <Trip key={t.dispatch?.id ?? i} t={t} />)}</ul>
          </li>)}
        </ul>
      </div>
    </>} />;
}

function Sheet({ rows, name }: { rows: IncomingProfit[]; name: string }) {
  const parts = usedParts(rows);
  const sum = (f: (p: IncomingProfit) => Pair | null) => rows.reduce((n, p) => { const v = f(p); return v ? addPairs(n, timesPair(v, p.units)) : n; }, { ars: 0, usd: 0 } as Pair);
  const profit = sum((p) => p.profitMinor === null ? null : { ars: p.profitMinor, usd: p.profitUsdMinor });
  const priced = rows.filter((p) => p.profitMinor !== null).length;
  return <div className="sheet-wrap" tabIndex={0} role="region" aria-label={`Planilla de ${name}`}><table className="sheet">
    <thead><tr>{["Producto", "Unid.", ...parts.map((part) => PART_LABEL[part]), "Costo c/u", "Precio de venta", "Ganancia c/u", "Ganancia total"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map((p) => <Row key={p.productId} p={p} parts={parts} />)}</tbody>
    <tfoot><tr><th scope="row">Total de todas las unidades</th><td data-label="Unidades"><strong>{rows.reduce((n, p) => n + p.units, 0)}</strong></td>
      {parts.map((part) => <SheetCell key={part} label={PART_LABEL[part]} value={sum((p) => p.lines[part].value)} />)}
      <SheetCell label="Costo" value={sum((p) => p.cost)} />
      <SheetCell label="Venta" value={sum((p) => p.priceMinor === null ? null : { ars: p.priceMinor, usd: p.priceUsdMinor })} />
      <td data-wide /><SheetCell label="Ganancia" value={priced ? profit : null} empty={<em>Pendiente</em>} tone={priced ? tone(profit.usd) : undefined} note={priced < rows.length ? `${priced} de ${rows.length} productos` : undefined} />
    </tr></tfoot>
  </table></div>;
}

/** Importe en USD escrito por el dueño («3», «3,50»); vacío o inválido = sin estimado. */
function usdParam(value: string | string[] | undefined) {
  const text = typeof value === "string" ? value.trim().replace(",", ".") : "";
  return /^\d{1,5}(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : null;
}
const usdText = (minor: number | null) => minor === null ? "" : String(minor / 100).replace(".", ",");
const field = "mt-1 block min-h-11 w-full rounded-lg border border-ink/30 bg-white px-3 text-base";

export default async function IncomingStockPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/productos/en-camino");
  const params = await searchParams;
  const shippingUsdMinor = usdParam(params.envio), customsUsdMinor = usdParam(params.impuestos);
  const cardShipping = usdParam(params.envioSingles), cardCustoms = usdParam(params.impuestosSingles);
  const { rows, totals, rate10k, since, purchases } = await incomingProfit(getDb(), { shippingUsdMinor, customsUsdMinor }, { shippingUsdMinor: cardShipping, customsUsdMinor: cardCustoms });
  const older = purchases.filter((p) => p.status === "anterior"), recent = purchases.filter((p) => p.status !== "anterior");
  const removed = recent.filter((p) => p.status === "quitada").length;
  const lacks = (p: IncomingProfit) => p.missing.includes("envío") || p.missing.includes("impuestos");
  // El envío y los impuestos de una carta no se parecen a los de una caja: cada grupo tiene su estimado.
  const groups = [
    { id: "sellados", title: "Sellados y accesorios", rows: rows.filter((p) => !p.card), fields: [["Envío", "envio", shippingUsdMinor], ["Impuestos", "impuestos", customsUsdMinor]] as const },
    { id: "singles", title: "Singles", rows: rows.filter((p) => p.card), fields: [["Envío", "envioSingles", cardShipping], ["Impuestos", "impuestosSingles", cardCustoms]] as const },
  ].filter((g) => g.rows.length);
  const estimates = groups.filter((g) => g.rows.some(lacks));
  const traveling = rows.reduce((n, p) => n + travelingUnits(p.sources), 0);
  const priced = totals.revenueMinor > 0;
  const cards: [string, Pair | string, string?][] = [
    ["Unidades por llegar", String(totals.units), `${traveling} en camino · ${totals.units - traveling} sin salir`],
    ["Invertido hasta ahora", { ars: totals.investedMinor, usd: totals.investedUsdMinor }],
    ["Venta estimada", priced ? { ars: totals.revenueMinor, usd: totals.revenueUsdMinor } : "Pendiente", priced ? undefined : "Falta completar costos o precios"],
    ["Ganancia estimada", priced ? { ars: totals.profitMinor, usd: totals.profitUsdMinor } : "Pendiente", priced && totals.revenueUsdMinor ? `${(totals.profitUsdMinor / totals.revenueUsdMinor * 100).toFixed(0)} % de la venta` : "Sin datos todavía"],
  ];
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Stock en camino</h1>
      <Link href="/admin/compras?vista=stock" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline underline-offset-4">Administrar stock propio</Link>
    </div>
    <p className="max-w-2xl text-sm text-ink/70">Lo tuyo que todavía no llegó, sin lo que ya es de un pedido o de una venta.</p>
    <div className="mt-3 rounded-xl border border-ink/15 bg-white px-3 py-2 sm:px-4" data-testid="en-camino-desde">
      <AdminIncomingSince key={since} since={since} />
      {recent.length > 0 && <details className="text-sm" data-testid="en-camino-elegir">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-emerald underline underline-offset-4 lg:min-h-8">Elegir compras ({recent.length - removed} de {recent.length} se cuentan)</summary>
        <AdminIncomingPurchases purchases={recent} />
      </details>}
      {older.length > 0 && <details className="text-xs">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-emerald underline underline-offset-4 lg:min-h-8">No se cuentan {count(older.reduce((n, p) => n + p.units, 0))} de {older.length === 1 ? "1 compra anterior" : `${older.length} compras anteriores`}</summary>
        <ul className="grid gap-1 pb-2">{older.map((p) => <li key={p.id}><Link href={`/admin/compras/${p.id}`} prefetch={false} className="font-semibold underline underline-offset-2">{p.title}</Link> · {p.day.split("-").reverse().join("/")} · {count(p.units)}</li>)}</ul>
      </details>}
    </div>
    {!rows.length ? <p className="mt-6 rounded-xl border border-ink/15 bg-white p-5 text-sm">No hay stock propio en camino con esa fecha y esas compras. Aparece acá cuando cargás una compra.</p> : <>
      <dl className="sheet-totals mt-4 grid grid-cols-2 border-l border-t border-ink/25 lg:grid-cols-4" data-testid="en-camino-totales">
        {cards.map(([label, value, note]) => <div key={label} className="min-w-0 border-b border-r border-ink/25 bg-white px-3 py-2">
          <dt className="text-xs text-ink/70">{label}</dt><dd className="text-base sm:text-lg">{typeof value === "string" ? <strong>{value}</strong> : <SheetMoney value={value} />}{note && <small>{note}</small>}</dd>
        </div>)}
      </dl>
      {estimates.length > 0 && <form action="/admin/productos/en-camino" className="mt-3 grid grid-cols-2 items-end gap-3 rounded-xl border border-ink/15 bg-white p-3 sm:p-4 lg:flex" data-testid="en-camino-estimar">
        <p className="col-span-2 text-sm lg:mr-auto lg:max-w-md"><strong>¿Cuánto calculás que falta pagar por unidad?</strong> Completa solo lo que no tiene importe. No se guarda.</p>
        {estimates.map((g) => <fieldset key={g.id} className="col-span-2 grid min-w-0 grid-cols-2 gap-3">
          <legend className="mb-1 text-xs font-bold">{g.title} (USD c/u)</legend>
          {g.fields.map(([label, name, value]) => <label key={name} className="text-xs font-semibold">{label}<MoneyField currency="USD"><input name={name} inputMode="decimal" defaultValue={usdText(value)} className={field} /></MoneyField></label>)}
        </fieldset>)}
        <button className="col-span-2 min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper">Calcular</button>
      </form>}
      {totals.withoutProfit > 0 && <p className="mt-2 text-sm text-ink/75">La venta y la ganancia no incluyen {totals.withoutProfit === 1 ? "1 producto" : `${totals.withoutProfit} productos`} sin precio o con el costo incompleto.</p>}
      {groups.length > 1 && <nav aria-label="Ir a" className="mt-3 flex flex-wrap gap-2">{groups.map((g) => <a key={g.id} href={`#${g.id}`} className="inline-flex min-h-11 items-center rounded-full border border-ink/25 bg-white px-4 text-sm font-semibold hover:border-emerald">{g.title} ({g.rows.reduce((n, p) => n + p.units, 0)})</a>)}</nav>}
      {groups.map((g) => <section key={g.id} id={g.id} className="mt-5 scroll-mt-24" aria-labelledby={`${g.id}-titulo`} data-testid={`en-camino-${g.id}`}>
        <h2 id={`${g.id}-titulo`} className="text-lg font-semibold">{g.title} <span className="text-sm font-normal text-ink/70">· {count(g.rows.reduce((n, p) => n + p.units, 0))}</span></h2>
        <div className="mt-2"><Sheet rows={g.rows} name={g.title} /></div>
      </section>)}
      <p className="mt-3 max-w-4xl text-xs text-ink/70">Los costos en dólares usan la cotización con la que pagaste cada cosa; el precio de venta usa la de hoy{rate10k ? ` (${formatRate(rate10k)})` : ""}. «Comisión de compra» es la de Taobao o del agente: la ganancia es antes de descuentos y de lo que cobra cada medio de pago. El envío y los impuestos que faltan se pueden dejar fijos por formato en <Link href="/admin/costos-productos" prefetch={false} className="underline underline-offset-2">Costos por producto</Link>.</p>
    </>}
  </div>;
}
