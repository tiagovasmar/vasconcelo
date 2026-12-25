"use client";
import Link from "next/link";
import { useState } from "react";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { SheetBreakdown, SheetCell, SheetCostCells, SheetDownload, SheetMoney, usedParts } from "@/components/admin-sheet";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { direction, type CostChange } from "@/features/costos/cost-history";
import { PART_LABEL } from "@/features/costos/cost-lines";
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
    {r.bought && <SheetBreakdown title={r.bought.complete ? "Costo por unidad" : "Cargado hasta ahora"} lines={r.bought.lines} total={r.bought.total} complete={r.bought.complete} units={1} />}
    {a && a.history.entries.length > 0 && <table className="sheet-mini"><caption>{r.single ? "De qué compras sale" : "Historial de costo"}</caption>
      <thead><tr><th scope="col">Compra</th><th scope="col">Precio de compra</th><th scope="col">Costo c/u</th>{!r.single && <th scope="col">Cambio</th>}</tr></thead>
      <tbody>{a.history.entries.map((p) => <tr key={p.id}><th scope="row"><Link href={`/admin/compras/${p.id}`} prefetch={false} className="font-semibold underline underline-offset-2">{p.title}</Link><small>{day.format(p.at)} · {p.units} u.</small></th>
        <td>{p.goods ? <SheetMoney value={p.goods} /> : <em>Falta cotización</em>}</td>
        <td>{p.goods ? <SheetMoney value={p.total} note={p.complete ? undefined : a.completeUnits ? "incompleta: no entra" : "hasta ahora"} /> : "—"}</td>
        {!r.single && <td>{p.change ? <><Change change={p.change} /><small>{p.change.basis === "total" ? "costo final" : "precio de compra"}</small></> : "—"}</td>}</tr>)}</tbody></table>}
    {review && <p className="max-w-xs border border-ink/20 bg-white p-3 text-[13px]"><strong>Precio para revisar. </strong>La última compra salió más cara. A tu precio de hoy te deja {review.complete ? "" : "como mucho "}{review.margin.toFixed(0)} % de margen y tu objetivo es 57 %. {review.suggestedUsdMinor ? `Sugerido: ${formatUSD(review.suggestedUsdMinor)}.` : "Completá los importes de esa compra para ver el precio sugerido."}</p>}
    {a?.manual && r.bought && <p className="text-[13px]">Costo cargado a mano: <SheetMoney value={a.manual} /> No entra en el promedio.</p>}
    {!r.bought && <p className="text-[13px]">Todavía no hay compras cargadas de este producto.</p>}
    {!r.single && (!a || a.group === "sellados") && <Link href={`/admin/costos-productos?q=${encodeURIComponent(r.sku)}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline underline-offset-4">Editar el costo a mano</Link>}
  </>;
}

export function Prices({ rows, rate, initialQuery, initialMode }: { rows: ProfitRow[]; rate: number | null; initialQuery: string; initialMode: ProfitMode }) {
  const [query, setQuery] = useState(initialQuery);
  const [target, setTarget] = useState("57");
  const [mode, setMode] = useState<ProfitMode>(initialMode);
  const [discount, setDiscount] = useState("0");
  const [limit, setLimit] = useState(40);
  const goals = profitGoal(target, discount), { goal, off, valid } = goals;
  const shown = profitView(rows, { q: query, mode, ...goals });
  const sum = (f: (r: (typeof shown)[number]) => Pair | null) => shown.reduce((n, r) => { const v = f(r); return v && (r.stock ?? 0) > 0 ? addPairs(n, timesPair(v, r.stock!)) : n; }, { ars: 0, usd: 0 } as Pair);
  const cards: [string, Pair | string][] = [["Costo del stock", sum((r) => r.cost)], ["Ganancia si vendés ese stock", valid ? sum((r) => r.profit) : "—"], ["Sin costo o sin precio", String(shown.filter((r) => !r.cost || !r.price).length)]];
  const parts = usedParts(shown.flatMap((r) => r.bought ?? [])), review = rows.filter((r) => r.average?.history.review).length;
  return <section aria-labelledby="planilla-titulo" className="mt-6">
    <h2 id="planilla-titulo" className="text-lg font-semibold">Costo, precio y ganancia por producto</h2>
    <p className="max-w-3xl text-sm text-ink/75">Probá un margen o un descuento: es solo una cuenta, no cambia los precios de la tienda.</p>
    {review > 0 && mode !== "revisar" && <p className="mt-3 border border-gold bg-gold/15 px-3 py-1 text-sm">{review === 1 ? "1 producto subió" : `${review} productos subieron`} de costo y el precio de venta quedó por debajo del 57 % de margen. <button type="button" onClick={() => setMode("revisar")} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 lg:min-h-8">Ver para revisar</button></p>}
    <div className="mt-3 grid grid-cols-2 gap-3 text-sm font-semibold md:grid-cols-4">
      <label>Producto o SKU<input type="search" className={field} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <label>Mostrar<select className={field} value={mode} onChange={(e) => setMode(e.target.value as ProfitMode)}>{Object.entries(PROFIT_VIEWS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Margen objetivo (%)<input className={field} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <label>Descuento a probar (%)<input className={field} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
    </div>
    {!valid && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">El margen debe ser mayor a 0 y menor a 100. Usá un descuento entre 0 y menos de 100.</p>}
    <dl className="sheet-totals mt-4 grid grid-cols-2 border-l border-t border-ink/25 lg:grid-cols-3" data-testid="rentabilidad-totales">{cards.map(([label, value]) => <div key={label} className="min-w-0 border-b border-r border-ink/25 bg-white px-3 py-2">
      <dt className="text-xs text-ink/70">{label}</dt><dd className="text-base sm:text-lg">{typeof value === "string" ? <strong>{value}</strong> : <SheetMoney value={value} />}</dd></div>)}</dl>
    <div className="my-2 flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-ink/70">Totales de los {shown.length} productos que estás viendo, solo con unidades en stock.</p>
      {valid && shown.length > 0 && <SheetDownload sheet="rentabilidad" params={{ q: query, ver: mode, objetivo: target, descuento: discount }} />}</div>
    {shown.length > 0 && <div className="sheet-wrap" tabIndex={0} role="region" aria-label="Planilla de costos y rentabilidad"><table className="sheet">
      <thead><tr>{["Producto", "Stock", ...parts.map((part) => PART_LABEL[part]), "Costo promedio c/u", off > 0 && valid ? `Venta con ${discount} % menos` : "Precio de venta", "Ganancia c/u", "Margen", "Precio sugerido"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{shown.slice(0, limit).map((r) => {
        const tone = r.margin === null ? undefined : r.margin < 0 ? "bad" as const : r.margin >= goal ? "good" as const : undefined;
        const change = r.single ? null : r.average?.history.entries[0]?.change;
        return <AdminSheetRow key={r.id} name={r.title} columns={parts.length + 7} testId={`rentabilidad-${r.id}`} detail={<Detail r={r} />}
          head={<div className="flex items-center gap-2"><AdminOrderProductPhoto src={r.image ?? undefined} title={r.title} size={36} /><div className="min-w-0">
            <Link href={r.href} prefetch={false} className="font-semibold hover:underline">{r.title}</Link>{r.incoming && <small>Todavía no llegó</small>}
            {r.stock !== null && <span className="flex gap-3 text-xs text-emerald underline underline-offset-2"><a className="inline-flex min-h-8 items-center lg:min-h-0" href={r.single ? r.href : `/admin/productos?q=${encodeURIComponent(r.sku)}`}>Editar</a><a className="inline-flex min-h-8 items-center lg:min-h-0" href={`/admin/ventas/presupuesto?producto=${encodeURIComponent(r.id)}`}>Cotizar</a></span>}
          </div></div>}
          cells={<>
            <td data-label="Stock"><strong>{r.stock ?? "—"}</strong></td>
            {r.bought ? <SheetCostCells lines={r.bought.lines} parts={parts} /> : parts.map((part) => <SheetCell key={part} wide label={PART_LABEL[part]} value={null} />)}
            <SheetCell label="Costo promedio c/u" tone="cost" value={r.cost} note={<>{r.basis && costNote(r)}{change && <span className="block"><Change change={change} /></span>}</>} empty={<em>{r.missing.length ? `Falta ${list.format(r.missing)}` : "Sin costo"}</em>} />
            <SheetCell label="Precio de venta" value={r.price} empty={<em>Sin precio</em>} note={r.average?.history.review ? <em>para revisar</em> : undefined} />
            <SheetCell label="Ganancia c/u" value={r.profit} tone={tone} />
            <td data-label="Margen" data-tone={tone}><strong>{r.margin === null ? "—" : `${r.margin.toFixed(0)} %`}</strong>{r.margin !== null && r.margin >= 0 && r.margin < goal && <small><em>bajo el objetivo</em></small>}</td>
            <td data-label="Precio sugerido">{r.suggested ? <strong>{formatUSD(r.suggested)}</strong> : <span className="sheet-empty">—</span>}</td>
          </>} />;
      })}</tbody></table></div>}
    {!shown.length && <p className="border border-ink/15 bg-white p-5 text-sm">Sin resultados. Probá elegir «Todos».</p>}
    {shown.length > limit && <button type="button" className="mt-3 min-h-11 w-full border border-ink/40 bg-white font-semibold" onClick={() => setLimit((n) => n + 40)}>Ver más</button>}
    <p className="mt-3 max-w-4xl text-xs text-ink/70">El costo es el promedio de tus compras, según la cantidad de cada una, cuando tiene todos los importes; si no, el que cargaste a mano. En dólares usa la cotización con la que pagaste, y el precio usa la de hoy{rate ? ` (${formatRate(rate)})` : ""}. La ganancia es antes de lo que cobra cada medio de pago. El sugerido redondea hacia arriba al dólar entero.</p>
  </section>;
}
