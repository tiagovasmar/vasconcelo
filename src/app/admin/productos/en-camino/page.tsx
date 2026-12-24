import { AdminIncomingPurchases, AdminIncomingRemove, AdminIncomingSince } from "@/components/admin-incoming-since";
import { MoneyField } from "@/components/money-field";
import Link from "next/link";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { getDb } from "@/db/client";
import { arsMinorToUsdMinor, formatUSD } from "@/features/fx/convert";
import { incomingProfit, type IncomingProfit, type IncomingTrip } from "@/features/importaciones/incoming-profit";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Stock en camino" };

const count = (n: number) => `${n} ${n === 1 ? "unidad" : "unidades"}`;
const money = (minor: number | null) => minor === null ? "Pendiente" : formatARS(Math.round(minor));

function Figure({ label, minor, rate, note, strong }: { label: string; minor: number | null; rate: number | null; note?: string; strong?: boolean }) {
  const usd = minor === null || minor < 0 ? null : arsMinorToUsdMinor(Math.round(minor), rate);
  return <div className="min-w-0">
    <dt className="text-xs text-ink/65">{label}</dt>
    <dd className={`text-sm font-semibold tabular-nums ${minor === null ? "text-ink/60" : strong ? minor < 0 ? "text-vermilion" : "text-emerald" : ""}`}>{money(minor)}</dd>
    {(note || usd !== null) && <dd className="text-xs text-ink/60">{note ?? formatUSD(usd!)}</dd>}
  </div>;
}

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

function Row({ p, rate }: { p: IncomingProfit; rate: number | null }) {
  const traveling = travelingUnits(p.sources);
  const sources = [...p.sources].sort((a, b) => Number(travelingUnits([b]) > 0) - Number(travelingUnits([a]) > 0));
  const pending = p.missing.length ? `Falta ${new Intl.ListFormat("es").format(p.missing)}` : undefined;
  const href = !p.card ? `/admin/productos/${p.productId}` : p.card.singleId ? `/admin/singles/${p.card.singleId}` : `/admin/compras/${p.sources[0].purchaseId}`;
  return <li className="p-3 sm:p-4" data-testid={`en-camino-${p.productId}`}>
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.9fr)] lg:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <AdminOrderProductPhoto src={p.image ?? undefined} title={p.title} size={56} />
        <div className="min-w-0">
          <Link href={href} prefetch={false} className="block text-sm font-semibold leading-snug hover:underline">{p.title}</Link>
          <p className="mt-0.5 text-xs text-ink/70"><strong className="text-ink">{count(p.units)}</strong> · {traveling === 0 ? p.units === 1 ? "todavía no salió" : "ninguna salió todavía" : traveling === p.units ? "en camino" : `${traveling} en camino`}{p.card && !p.card.singleId && " · sin publicación"}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
        <Figure label="Costo hasta ahora c/u" minor={p.soFarMinor} rate={rate} note={pending} />
        <Figure label={p.usesReference ? "Costo final estimado c/u" : "Costo final c/u"} minor={p.estimatedMinor} rate={rate} />
        {p.priceMinor === null
          ? <div><dt className="text-xs text-ink/65">Precio de venta</dt><dd className="text-sm font-semibold text-ink/60">Sin precio</dd>{p.suggestedUsdMinor && <dd className="text-xs text-ink/60">Sugerido {formatUSD(p.suggestedUsdMinor)}</dd>}</div>
          : <Figure label="Precio de venta" minor={p.priceMinor} rate={rate} />}
        <Figure label="Ganancia si vendés todo" minor={p.profitMinor === null ? null : p.profitMinor * p.units} rate={rate} strong
          note={p.profitMinor === null ? p.priceMinor === null ? "Cargá el precio" : p.soFarMinor === null ? "Completá el costo" : `Hasta ${formatARS(p.priceMinor - p.soFarMinor)} c/u, menos lo que falta` : `${formatARS(p.profitMinor)} c/u · ${p.margin!.toFixed(0)} %`} />
      </dl>
    </div>
    <details className="mt-1 text-xs" data-testid="en-camino-compras">
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-emerald underline underline-offset-4 lg:min-h-8">Ver compras y despachos ({sources.length})</summary>
      <ul className="mt-1 divide-y divide-ink/10 rounded-lg bg-paper-2 px-3" aria-label="De qué compra sale">
        {sources.map((s) => <li key={`${s.itemId}-${s.shipmentId ?? ""}`} className="grid gap-x-4 gap-y-1 py-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-center" data-testid="en-camino-origen">
          <p className="[overflow-wrap:anywhere]"><span className="text-ink/70">Compra </span><Link href={`/admin/compras/${s.purchaseId}`} prefetch={false} className="font-semibold underline underline-offset-2">{s.purchase}</Link> <AdminIncomingRemove purchaseId={s.purchaseId} title={s.purchase} /></p>
          <ul className="space-y-1">{s.trips.map((t, i) => <Trip key={t.dispatch?.id ?? i} t={t} />)}</ul>
          <p className="text-ink/75 lg:col-span-2">Costo c/u: mercadería {money(s.cost.merch)}{s.cost.miami > 0 && ` + tramo a Miami ${money(s.cost.miami)}`} + envío {money(s.cost.freight)} + impuestos {money(s.cost.customs)}</p>
        </li>)}
      </ul>
    </details>
  </li>;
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
  const cards: [string, string, string][] = [
    ["Unidades por llegar", String(totals.units), `${traveling} en camino · ${totals.units - traveling} sin salir`],
    ["Invertido hasta ahora", formatARS(totals.investedMinor), usd(totals.investedMinor, rate10k)],
    ["Venta estimada", totals.revenueMinor ? formatARS(totals.revenueMinor) : "Pendiente", totals.revenueMinor ? usd(totals.revenueMinor, rate10k) : "Falta completar costos o precios"],
    ["Ganancia estimada", totals.revenueMinor ? formatARS(totals.profitMinor) : "Pendiente", totals.revenueMinor ? `${(totals.profitMinor / totals.revenueMinor * 100).toFixed(0)} % de la venta` : "Sin datos todavía"],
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
      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="en-camino-totales">
        {cards.map(([label, value, note]) => <div key={label} className="min-w-0 rounded-xl border border-ink/15 bg-white p-3 sm:p-4">
          <dt className="text-xs text-ink/65">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">{value}</dd><dd className="text-xs text-ink/60">{note}</dd>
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
        <h2 id={`${g.id}-titulo`} className="text-lg font-semibold">{g.title} <span className="text-sm font-normal text-ink/70">· {count(g.rows.reduce((n, p) => n + p.units, 0))} · invertido {formatARS(g.rows.reduce((n, p) => n + (p.soFarMinor ?? 0) * p.units, 0))}</span></h2>
        <ul className="mt-2 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white">{g.rows.map((p) => <Row key={p.productId} p={p} rate={rate10k} />)}</ul>
      </section>)}
      <p className="mt-3 text-xs text-ink/65">Lo que falta también se puede dejar fijo por formato en <Link href="/admin/costos-productos" prefetch={false} className="underline underline-offset-2">Costos por producto</Link>. La ganancia es al precio de hoy, sin descuentos ni comisiones.</p>
    </>}
  </div>;
}

function usd(minor: number, rate: number | null) {
  const value = arsMinorToUsdMinor(minor, rate);
  return value === null ? "Sin cotización" : formatUSD(value);
}
