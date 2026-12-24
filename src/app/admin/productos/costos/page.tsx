import Link from "next/link";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { SheetBreakdown, SheetCell, SheetCostCells, SheetDownload, SheetMoney, usedParts } from "@/components/admin-sheet";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { getDb } from "@/db/client";
import { averageCostSheet, type AverageRow } from "@/features/costos/average-sheet";
import { PART_LABEL, type CostPart } from "@/features/costos/cost-lines";
import { direction, type CostChange } from "@/features/costos/cost-history";
import { COST_VIEWS, costParams, filterCosts } from "@/features/costos/sheet-views";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata = { title: "Costos" };

const path = "/admin/productos/costos";
const GROUPS = [["sellados", "Sellados y accesorios"], ["singles", "Singles"], ["internos", "Artículos internos"]] as const;
const day = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
const field = "mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
const list = new Intl.ListFormat("es");

function Change({ change }: { change: CostChange }) {
  const way = direction(change), size = `${Math.abs(change.pct).toFixed(0)} %`;
  return <span className={way === "up" ? "font-semibold text-vermilion" : way === "down" ? "font-semibold text-emerald" : undefined}>{way === "up" ? `▲ subió ${size}` : way === "down" ? `▼ bajó ${size}` : "sin cambios"}</span>;
}

function Row({ r, parts }: { r: AverageRow; parts: CostPart[] }) {
  const bought = r.purchases.length > 0;
  const tone = r.profit?.usd == null ? undefined : r.profit.usd < 0 ? "bad" as const : "good" as const;
  const { entries, review } = r.history, last = entries[0], single = r.group === "singles";
  const goodsOnly = last?.change ? last.change.basis === "goods" : !last?.complete;
  const from = !bought ? "Sin compras" : r.completeUnits && r.completeUnits < r.units ? `promedio de ${r.completeUnits} de ${r.units} u.` : r.complete ? undefined : "hasta ahora";
  return <AdminSheetRow name={r.title} columns={parts.length + 6} testId={`costo-${r.productId}`}
    head={<div className="flex items-center gap-2"><AdminOrderProductPhoto src={r.image ?? undefined} title={r.title} size={36} />
      <div className="min-w-0"><Link href={r.href} prefetch={false} className="font-semibold hover:underline">{r.title}</Link>
        <small>{bought ? `${r.purchases.length} ${r.purchases.length === 1 ? "compra" : "compras"}` : "Solo costo cargado a mano"}{r.missing.length > 0 && <em> · falta {list.format(r.missing)}</em>}</small></div></div>}
    cells={<>
      <td data-label="Unidades compradas"><strong>{r.units || "—"}</strong></td>
      {bought ? <SheetCostCells lines={r.lines} parts={parts} /> : parts.map((part) => <SheetCell key={part} wide label={PART_LABEL[part]} value={null} />)}
      <SheetCell label="Costo promedio c/u" tone="cost" value={bought && !r.lines.goods.missing ? r.total : bought ? null : r.manual} empty={<em>Falta cotización</em>} note={bought ? from : "cargado a mano"} />
      <SheetCell label="Última compra c/u" value={single || !last?.goods ? null : goodsOnly ? last.goods : last.total} empty={last && !last.goods ? <em>Falta cotización</em> : "—"}
        note={<>{last?.change ? <Change change={last.change} /> : "única compra"}{goodsOnly && <span className="block">solo precio de compra</span>}</>} />
      <SheetCell label="Precio de venta c/u" value={r.price} empty={<em>Sin precio</em>} note={review && <em>para revisar</em>} />
      <SheetCell label="Ganancia c/u" value={r.profit} tone={tone} empty={<em>{!r.price ? "Falta el precio" : bought ? "Falta costo" : "Sin compras"}</em>} note={r.margin === null ? undefined : `${r.margin.toFixed(0)} % de la venta`} />
    </>}
    detail={<>
      {bought && <SheetBreakdown title={r.complete ? "Promedio por unidad" : "Cargado hasta ahora"} lines={r.lines} total={r.total} complete={r.complete} units={1} />}
      {bought && <table className="sheet-mini"><caption>{single ? "De qué compras sale" : "Historial de costo"}</caption>
        <thead><tr><th scope="col">Compra</th><th scope="col">Precio de compra</th><th scope="col">Costo c/u</th>{!single && <th scope="col">Cambio</th>}</tr></thead>
        <tbody>{entries.map((p) => <tr key={p.id}><th scope="row"><Link href={`/admin/compras/${p.id}`} prefetch={false} className="font-semibold underline underline-offset-2">{p.title}</Link><small>{day.format(p.at)} · {p.units} u.</small></th>
          <td>{p.goods ? <SheetMoney value={p.goods} /> : <em>Falta cotización</em>}</td>
          <td>{p.goods ? <SheetMoney value={p.total} note={p.complete ? undefined : r.completeUnits ? "incompleta: no entra" : "hasta ahora"} /> : "—"}</td>
          {!single && <td>{p.change ? <><Change change={p.change} /><small>{p.change.basis === "total" ? "costo final" : "precio de compra"}</small></> : "—"}</td>}</tr>)}</tbody></table>}
      {review && <p className="max-w-xs border border-ink/20 bg-white p-3 text-[13px]"><strong>Precio para revisar</strong>La última compra salió más cara. A tu precio de hoy te deja {review.complete ? "" : "como mucho "}{review.margin.toFixed(0)} % de margen y tu objetivo es 57 %. {review.suggestedUsdMinor ? `Sugerido: ${formatUSD(review.suggestedUsdMinor)}.` : "Completá los importes de esa compra para ver el precio sugerido."}</p>}
      {r.manual && <p className="text-[13px]">Costo cargado a mano: <SheetMoney value={r.manual} /> No entra en el promedio.</p>}
      {r.group === "sellados" && <Link href={`/admin/costos-productos?q=${encodeURIComponent(r.sku)}`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline underline-offset-4">Editar el costo a mano</Link>}
    </>} />;
}

export default async function CostsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin(path);
  const params = await searchParams;
  const { q, view } = costParams(params);
  const { rows, rate10k } = await averageCostSheet(getDb());
  const shown = filterCosts(rows, { q, view }), review = rows.filter((r) => r.history.review).length;
  const groups = GROUPS.map(([id, title]) => ({ id, title, rows: shown.filter((r) => r.group === id) })).filter((g) => g.rows.length);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Costos</h1>
    <p className="max-w-3xl text-sm text-ink/75">Cuánto te cuesta en promedio cada producto, según la cantidad de cada compra. Si algunas unidades tienen todos los importes, el promedio sale solo de esas. Si ninguna los tiene, ves lo cargado hasta ahora.</p>
    <form action={path} role="search" className="mt-3 grid grid-cols-2 items-end gap-2 sm:flex">
      <label className="col-span-2 text-sm font-semibold sm:w-72">Producto o SKU<input name="q" type="search" defaultValue={q} maxLength={80} className={field} /></label>
      <label className="text-sm font-semibold">Mostrar<select name="ver" defaultValue={view} className={field}>{Object.entries(COST_VIEWS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <button className="min-h-11 rounded-md bg-ink px-5 text-sm font-semibold text-paper">Buscar</button>
      {(q || view !== "todos") && <Link href={path} className="inline-flex min-h-11 items-center text-sm underline">Limpiar</Link>}
      {shown.length > 0 && <SheetDownload sheet="costos" params={{ q, ver: view }} />}
    </form>
    {review > 0 && view !== "revisar" && <p className="mt-3 border border-gold bg-gold/15 px-3 py-1 text-sm">{review === 1 ? "1 producto subió" : `${review} productos subieron`} de costo y el precio de venta quedó por debajo del 57 % de margen. <Link href={`${path}?ver=revisar`} prefetch={false} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4 lg:min-h-8">Ver para revisar</Link></p>}
    {groups.length > 1 && <nav aria-label="Ir a" className="mt-3 flex flex-wrap gap-2">{groups.map((g) => <a key={g.id} href={`#${g.id}`} className="inline-flex min-h-11 items-center border border-ink/25 bg-white px-4 text-sm font-semibold hover:border-emerald">{g.title} ({g.rows.length})</a>)}</nav>}
    {!groups.length && <p className="mt-5 border border-ink/15 bg-white p-5 text-sm">{rows.length ? "Ningún producto coincide con la búsqueda." : "Todavía no hay compras cargadas."}</p>}
    {groups.map((g) => {
      const parts = usedParts(g.rows);
      return <section key={g.id} id={g.id} className="mt-5 scroll-mt-24" aria-labelledby={`${g.id}-titulo`} data-testid={`costos-${g.id}`}>
        <h2 id={`${g.id}-titulo`} className="mb-2 text-lg font-semibold">{g.title} <span className="text-sm font-normal text-ink/70">· {g.rows.length} {g.rows.length === 1 ? "producto" : "productos"}</span></h2>
        <div className="sheet-wrap" tabIndex={0} role="region" aria-label={`Planilla de ${g.title}`}><table className="sheet">
          <thead><tr>{["Producto", "Unid.", ...parts.map((part) => PART_LABEL[part]), "Costo promedio", "Última compra", "Precio de venta", "Ganancia c/u"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{g.rows.map((r) => <Row key={r.productId} r={r} parts={parts} />)}</tbody>
        </table></div>
      </section>;
    })}
    <p className="mt-3 max-w-4xl text-xs text-ink/70">Los costos en dólares usan la cotización con la que pagaste cada cosa; el precio de venta usa la de hoy{rate10k ? ` (${formatRate(rate10k)})` : ""}. La ganancia es antes de descuentos y de lo que cobra cada medio de pago. «En qué invertir» sigue usando solo las compras asignadas a pedidos por mayor.</p>
  </div>;
}
