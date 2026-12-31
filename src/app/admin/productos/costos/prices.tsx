"use client";
import { Insights } from "./insights";
import type { realized } from "@/features/costos/insights";
import { KiloRateInput } from "@/components/kilo-rate-input";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { SheetBreakdown, SheetCell, SheetCostCells, lineNote, SheetDownload, SheetMoney, usedParts } from "@/components/admin-sheet";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { direction, type CostChange } from "@/features/costos/cost-history";
import { PART_LABEL, type SamuraiLines } from "@/features/costos/cost-lines";
import { addPairs, timesPair, type Pair } from "@/features/costos/pairs";
import type { ProfitRow } from "@/features/costos/profit";
import { costNote, PROFIT_VIEWS, profitGoal, profitView, type ProfitMode } from "@/features/costos/sheet-views";
import { formatRate, formatUSD } from "@/features/fx/convert";

const field = "mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
const list = new Intl.ListFormat("es");
const day = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

function Change({ change }: { change: CostChange }) {
  const way = direction(change), size = `${Math.abs(change.pct).toFixed(0)} %`;
  return <span className={way === "up" ? "font-semibold text-vermilion" : way === "down" ? "font-semibold text-emerald" : undefined}>{way === "up" ? `▲ subió ${size}` : way === "down" ? `▼ bajó ${size}` : "sin cambios"}</span>;
}

/** De dónde sale el costo: desglose por unidad, historial de compras y aviso de precio. */
function Detail({ r }: { r: ProfitRow }) {
  const a = r.average, review = a?.history.review;
  return <>
    {r.bought?.samurai ? <SamuraiBreakdown bought={r.bought} /> : r.bought && <SheetBreakdown title={r.bought.complete ? "Costo por unidad" : "Cargado hasta ahora"} lines={r.bought.lines} total={r.bought.total} complete={r.bought.complete} units={1} />}
    {a && a.history.entries.length > 0 && <table className="sheet-mini"><caption>{r.single ? "De qué compras sale" : "Historial de costo"}</caption>
      <thead><tr><th scope="col">Compra</th><th scope="col">{r.bought?.samurai ? "Pagado a Samurai" : "Precio de compra"}</th><th scope="col">Costo c/u</th>{!r.single && <th scope="col">Cambio</th>}</tr></thead>
      <tbody>{a.history.entries.map((p) => <tr key={p.id}><th scope="row"><Link href={`/admin/compras/${p.id}`} prefetch={false} className="font-semibold underline underline-offset-2">{p.title}</Link><small>{day.format(p.at)} · {p.units} u.</small></th>
        <td>{p.goods ? <SheetMoney value={p.goods} /> : <em>Falta cotización</em>}</td>
        <td>{p.goods ? <SheetMoney value={p.total} note={p.complete ? undefined : a.completeUnits ? "incompleta: no entra" : "hasta ahora"} /> : "—"}</td>
        {!r.single && <td>{p.change ? <><Change change={p.change} /><small>{p.change.basis === "total" ? "costo final" : r.bought?.samurai ? "pagado a Samurai" : "precio de compra"}</small></> : "—"}</td>}</tr>)}</tbody></table>}
    {review && <p className="max-w-xs border border-ink/20 bg-white p-3 text-[13px]"><strong>Precio para revisar. </strong>La última compra salió más cara. A tu precio de hoy te deja {review.complete ? "" : "como mucho "}{review.margin.toFixed(0)} % de margen y tu objetivo es 57 %. {review.suggestedUsdMinor ? `Sugerido: ${formatUSD(review.suggestedUsdMinor)}.` : "Completá los importes de esa compra para ver el precio sugerido."}</p>}
    {a?.manual && r.bought && <p className="text-[13px]">Costo cargado a mano: <SheetMoney value={a.manual} /> No entra en el promedio.</p>}
    {!r.bought && <p className="text-[13px]">Todavía no hay compras cargadas de este producto.</p>}
    {!r.single && (!a || a.group === "sellados") && <Link href={`/admin/costos-productos?q=${encodeURIComponent(r.sku)}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline underline-offset-4">Editar el costo a mano</Link>}
  </>;
}

type View = ReturnType<typeof profitView>;
const kiloNote = (s: SamuraiLines) => s.argentina.estimated ? `aprox. ${(s.grams / 1000).toLocaleString("es-AR", { maximumFractionDigits: 2 })} kg` : lineNote(s.argentina);
/** Las dos partes que se pagan en una compra a Samurai. */
function SamuraiCells({ r }: { r: View[number] }) {
  const s = r.bought?.samurai;
  return <>
    <SheetCell label="Pagado a Samurai (hasta EE. UU.)" value={s && !r.bought!.lines.goods.missing ? s.landed : null} empty={<em>Falta cotización</em>} />
    <SheetCell label="Envío a Argentina (por kilo)" value={s?.argentina.value ?? null} empty={<em>Falta</em>} note={s && kiloNote(s)} />
  </>;
}
function SamuraiBreakdown({ bought: b }: { bought: NonNullable<ProfitRow["bought"]> }) {
  const s = b.samurai!, extra = [b.lines.commission.value, b.lines.other.value].flatMap((v) => v ?? []);
  const row = (label: string, value: Pair | null, note?: string) => <tr key={label}><th scope="row">{label}</th><td>{value ? value.ars === 0 ? "—" : <SheetMoney value={value} note={note} /> : <em>Falta</em>}</td></tr>;
  return <table className="sheet-mini"><caption>Costo por unidad</caption><thead><tr><th scope="col">Concepto</th><th scope="col">Por unidad</th></tr></thead><tbody>
    {row("Precio de compra", b.lines.goods.value)}{row("Comisión y otros", addPairs(...extra))}{row("Envío a EE. UU.", s.usFreight)}{row("Impuestos de EE. UU.", b.lines.customs.value)}
    <tr className="sheet-sum"><th scope="row">Pagado a Samurai</th><td><SheetMoney value={s.landed} /></td></tr>
    {row("Envío a Argentina (por kilo)", s.argentina.value, kiloNote(s))}
    <tr className="sheet-sum"><th scope="row">{b.complete ? "Costo final" : s.argentina.value && !s.argentina.missing ? "Costo final estimado" : "Costo hasta ahora"}</th><td><SheetMoney value={b.total} /></td></tr>
  </tbody></table>;
}

/** Una planilla por origen: la de Samurai junta en un solo importe todo lo pagado hasta Estados Unidos. */
function Table({ origin, title, intro, rows, goal, off, valid, discount, mode, children }: { origin: "samurai" | "resto"; title: string; intro: string; rows: View; goal: number; off: number; valid: boolean; discount: string; mode: ProfitMode; children?: ReactNode }) {
  const [limit, setLimit] = useState(40);
  const samurai = origin === "samurai", parts = usedParts(rows.flatMap((r) => r.bought ?? []));
  if (!rows.length) return null;
  return <section className="mt-6" aria-labelledby={`costos-${origin}-titulo`}>
    <h3 id={`costos-${origin}-titulo`} className={`border-l-4 pl-2 text-base font-semibold ${samurai ? "border-emerald" : "border-gold"}`}>{title} <span className="font-normal text-ink/70">· {rows.length}</span></h3>
    <p className="mb-2 max-w-3xl text-sm text-ink/75">{intro}</p>
    {children}
    <div className="sheet-wrap" tabIndex={0} role="region" aria-label={`Planilla: ${title}`}><table className="sheet" data-testid={`costos-${origin}`}>
      <thead><tr>{["Producto", "Stock", ...(samurai ? ["Pagado a Samurai (hasta EE.\u00a0UU.)", "Envío a Argentina (por kilo)"] : parts.map((part) => PART_LABEL[part])), "Costo promedio c/u", off > 0 && valid ? `Venta con ${discount} % menos` : "Precio de venta", "Ganancia c/u", "Margen", "Piso / descuento máx.", "Precio sugerido"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.slice(0, limit).map((r) => {
        const tone = r.margin === null ? undefined : r.margin < 0 || mode === "riesgo" ? "bad" as const : r.margin >= goal ? "good" as const : undefined;
        const limitPrice = r.limits;
        const change = r.single ? null : r.average?.history.entries[0]?.change;
        return <AdminSheetRow key={r.id} name={r.title} columns={(samurai ? 2 : parts.length) + 8} testId={`${samurai ? "samurai" : "rentabilidad"}-${r.id}`} detail={<Detail r={r} />}
          head={<div className="flex items-center gap-2"><AdminOrderProductPhoto src={r.image ?? undefined} title={r.title} size={36} /><div className="min-w-0">
            <Link href={r.href} prefetch={false} className="font-semibold hover:underline">{r.title}</Link>{r.incoming && <small>Todavía no llegó</small>}{r.average?.elsewhere && <small>{samurai ? "También comprado en otro proveedor" : "También comprado en Samurai"}</small>}
            {r.stock !== null && <span className="flex gap-3 text-xs text-emerald underline underline-offset-2"><a className="inline-flex min-h-8 items-center lg:min-h-0" href={r.single ? r.href : `/admin/productos?q=${encodeURIComponent(r.sku)}`}>Editar</a><a className="inline-flex min-h-8 items-center lg:min-h-0" href={`/admin/ventas/presupuesto?producto=${encodeURIComponent(r.id)}`}>Cotizar</a></span>}
          </div></div>}
          cells={<>
            <td data-label="Stock"><strong>{r.stock ?? "—"}</strong></td>
            {samurai ? <SamuraiCells r={r} /> : r.bought ? <SheetCostCells lines={r.bought.lines} parts={parts} /> : parts.map((part) => <SheetCell key={part} wide label={PART_LABEL[part]} value={null} />)}
            <SheetCell label="Costo promedio c/u" tone="cost" value={r.cost} note={<>{r.basis && <span className="block lg:ml-auto lg:max-w-36 lg:whitespace-normal">{costNote(r)}</span>}{change && <span className="block"><Change change={change} /></span>}</>} empty={<em>{r.missing.length ? `Falta ${list.format(r.missing)}` : "Sin costo"}</em>} />
            <SheetCell label="Precio de venta" value={r.price} empty={<em>Sin precio</em>} note={r.offerUntil ? <strong>Oferta hasta {r.offerUntil.split("-").reverse().join("/")}</strong> : r.average?.history.review ? <em>para revisar</em> : undefined} />
            <SheetCell label="Ganancia c/u" value={r.profit} tone={tone} />
            <td data-label="Margen" data-tone={tone}><strong>{r.margin === null ? "—" : `${r.margin.toLocaleString("es-AR", { maximumFractionDigits: 2 })} %`}</strong>{mode === "riesgo" ? <small>{r.margin! < 0 && "Pérdida · "}{r.confirmed ? "Costo completo" : r.basis === "estimado" ? "Costo estimado" : r.basis === "manual" ? "Costo manual" : "Costo parcial"}</small> : r.margin !== null && r.margin >= 0 && r.margin < goal && <small><em>bajo el objetivo</em></small>}</td>
            <td data-label="Piso / descuento máx.">{limitPrice ? <>
              <strong>{formatUSD(limitPrice.floor)}</strong>
              <small>{r.confirmed ? "Sin pérdida" : "Piso estimado"}</small>
              <small>{!r.hasPrice ? "Sin precio" : limitPrice.discount === null ? "Debajo del objetivo" : "Hasta " + limitPrice.discount.toLocaleString("es-AR") + " % menos"}</small>
            </> : "—"}</td>
            <td data-label="Precio sugerido">{r.suggested ? <strong>{formatUSD(r.suggested)}</strong> : <span className="sheet-empty">—</span>}</td>
          </>} />;
      })}</tbody></table></div>
    {rows.length > limit && <button type="button" className="mt-3 min-h-11 w-full border border-ink/40 bg-white font-semibold" onClick={() => setLimit((n) => n + 40)}>Ver más</button>}
  </section>;
}

export function Prices({ history, rows, samurai, resto, rate, kiloCents, initialQuery, initialMode }: { history: ReturnType<typeof realized>; rows: ProfitRow[]; samurai: ProfitRow[]; resto: ProfitRow[]; rate: number | null; kiloCents: number; initialQuery: string; initialMode: ProfitMode }) {
  const [query, setQuery] = useState(initialQuery);
  const [target, setTarget] = useState("57");
  const [mode, setMode] = useState<ProfitMode>(initialMode);
  const [discount, setDiscount] = useState("0");
  const [threshold, setThreshold] = useState("20");
  const goals = profitGoal(target, discount, mode === "riesgo" ? threshold : "20"), { goal, off, valid } = goals;
  const shown = profitView(rows, { q: query, mode, ...goals });
  const sum = (f: (r: (typeof shown)[number]) => Pair | null) => shown.reduce((n, r) => { const v = f(r); return v && (r.stock ?? 0) > 0 ? addPairs(n, timesPair(v, r.stock!)) : n; }, { ars: 0, usd: 0 } as Pair);
  const cards: [string, Pair | string][] = [["Costo del stock", sum((r) => r.cost)], ["Ganancia si vendés ese stock", valid ? sum((r) => r.profit) : "—"], ["Sin costo o sin precio", String(shown.filter((r) => !r.cost || !r.price).length)]];
  const views = { samurai: profitView(samurai, { q: query, mode, ...goals }), resto: profitView(resto, { q: query, mode, ...goals }) };
  const shared = { goal, off, valid, discount, mode };
  const review = rows.filter((r) => r.average?.history.review).length;
  return <section aria-labelledby="planilla-titulo" className="mt-6">
    <h2 id="planilla-titulo" className="text-lg font-semibold">Costo, precio y ganancia por producto</h2>
    <p className="max-w-3xl text-sm text-ink/75">Probá un margen o un descuento: es solo una cuenta, no cambia los precios de la tienda.</p>
    <Insights rows={rows} history={history} />
    {review > 0 && mode !== "revisar" && <p className="mt-3 border border-gold bg-gold/15 px-3 py-1 text-sm">{review === 1 ? "1 producto subió" : `${review} productos subieron`} de costo y el precio de venta quedó por debajo del 57 % de margen. <button type="button" onClick={() => setMode("revisar")} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 lg:min-h-8">Ver para revisar</button></p>}
    <div className="mt-3 grid grid-cols-2 gap-3 text-sm font-semibold md:grid-cols-4">
      <label>Producto o SKU<input type="search" className={field} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <label>Mostrar<select className={field} value={mode} onChange={(e) => setMode(e.target.value as ProfitMode)}>{Object.entries(PROFIT_VIEWS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Margen objetivo (%)<input className={field} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <label>Descuento a probar (%)<input className={field} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
    </div>
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      <button type="button" aria-pressed={mode === "riesgo"} className="min-h-11 rounded-md border border-vermilion px-3 font-semibold text-vermilion aria-pressed:bg-vermilion aria-pressed:text-white" onClick={() => setMode(mode === "riesgo" ? "mios" : "riesgo")}>Márgenes peligrosos {mode === "riesgo" ? "×" : ""}</button>
      {mode === "riesgo" && <>
        <label>Menos de <input className="min-h-11 w-16 rounded-md border border-ink/30 bg-white text-center text-base" inputMode="decimal" value={threshold} onChange={e => setThreshold(e.target.value)} /> %</label>
        {valid && <span aria-live="polite">Primero {shown.filter(r => r.confirmed).length} con costo completo · Después {shown.filter(r => !r.confirmed).length} con costo manual o parcial · {shown.filter(r => r.margin! < 0).length} con pérdida</span>}
      </>}
    </div>
    {!valid && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">El margen y el límite de riesgo deben ser mayores a 0 y menores a 100. Usá un descuento entre 0 y menos de 100.</p>}
    <dl className="sheet-totals mt-4 grid grid-cols-2 border-l border-t border-ink/25 lg:grid-cols-3" data-testid="rentabilidad-totales">{cards.map(([label, value]) => <div key={label} className="min-w-0 border-b border-r border-ink/25 bg-white px-3 py-2">
      <dt className="text-xs text-ink/70">{label}</dt><dd className="text-base sm:text-lg">{typeof value === "string" ? <strong>{value}</strong> : <SheetMoney value={value} />}</dd></div>)}</dl>
    <div className="my-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-ink/70">Totales de los {shown.length} productos que estás viendo, solo con unidades en stock. Lo comprado en los dos lados cuenta una vez.</p>
      {valid && shown.length > 0 && <SheetDownload sheet="rentabilidad" params={{ q: query, ver: mode, objetivo: target, descuento: discount, riesgo: String(goals.risk) }} />}</div>
    <Table origin="samurai" title="Comprado en Samurai" intro="Lo que pagaste a Samurai ya incluye el producto, el envío y los impuestos hasta Estados Unidos. Después solo se suma el envío a Argentina, por kilo: hasta que cargues el despacho es aproximado, y ahí pasa a ser el exacto." rows={views.samurai} {...shared}><KiloRateInput key={kiloCents} cents={kiloCents} /></Table>
    <Table origin="resto" title="El resto" intro="Precio de compra, comisión, envío e impuestos por separado. También figura acá lo que todavía no tiene compras cargadas." rows={views.resto} {...shared} />
    {valid && !views.samurai.length && !views.resto.length && <p className="border border-ink/15 bg-white p-5 text-sm">{mode === "riesgo" ? "Sin productos con margen calculable por debajo del límite para esta búsqueda." : "Sin resultados. Probá elegir «Todos»."}</p>}
    <p className="mt-3 max-w-4xl text-xs text-ink/70">El piso cubre el costo antes de comisiones. El descuento máximo se calcula desde el precio vigente para conservar el margen objetivo. El costo es el promedio de tus compras, según la cantidad de cada una, cuando tiene todos los importes; si no, el que cargaste a mano. En Samurai, el envío a Argentina que todavía no pagaste se estima con tu tarifa por kilo y un peso aproximado según el tamaño de cada producto (una caja de 30 sobres, unos 0,38 kg). En dólares usa la cotización con la que pagaste, y el precio usa la de hoy{rate ? ` (${formatRate(rate)})` : ""}. La ganancia es antes de lo que cobra cada medio de pago. El sugerido redondea hacia arriba al dólar entero.</p>
  </section>;
}
