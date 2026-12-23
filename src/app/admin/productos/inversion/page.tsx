import Image from "next/image";
import Link from "next/link";
import { getDb } from "@/db/client";
import { investRanking, ORDERS, type InvestOrder, type InvestRow } from "@/features/ventas/inversion";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

const num = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
const Photo = ({ src }: { src: string | null }) => <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-paper-2">
  {src && <Image src={src} alt="" width={56} height={56} className="size-full object-contain" />}</span>;

function Row({ r, n }: { r: InvestRow; n: number }) {
  const loses = r.profitMinor < 0;
  return <li className="p-3 sm:p-4" data-testid="inversion-fila">
    <div className="flex items-start gap-3">
      <span className="w-6 shrink-0 pt-1 text-right text-lg font-semibold tabular-nums text-ink/60">{n}</span><Photo src={r.image} />
      <div className="min-w-0 flex-1">
        <h3 className="font-semibold leading-snug">{r.title}</h3>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm lg:grid-cols-4">
          {[["Ganás por unidad", formatARS(r.profitMinor)], ["Por cada $100 puestos", `${loses ? "−" : ""}$${num(Math.abs(r.yield))}`],
            ["Se venden por semana", num(r.perWeek)], ["Ganancia por semana", formatARS(r.weeklyProfitMinor)]].map(([label, value], i) => <div key={label}>
            <dt className="text-xs text-ink/65">{label}</dt><dd className={`font-semibold tabular-nums ${loses && i !== 2 ? "text-vermilion" : i === 3 ? "text-emerald" : ""}`}>{value}</dd></div>)}
        </dl>
        <p className="mt-2 text-xs text-ink/70">{r.stock === null ? "Stock sin cargar" : `${r.stock} en stock`} · {r.incoming} en camino{r.buy > 0 && !loses && <b className="text-ink"> · Comprar {r.buy} para 30 días</b>}{r.sold < 3 && " · Pocas ventas todavía"}</p>
        <details className="text-sm"><summary className="flex min-h-11 cursor-pointer items-center underline underline-offset-4">Ver costo: {formatARS(r.costMinor)}</summary>
          <p className="pb-1 text-ink/80">Mercadería {formatARS(r.merchMinor!)} · envío {formatARS(r.freightMinor!)} · impuestos {formatARS(r.customsMinor!)}. Precio por mayor {formatARS(r.unitPriceMinor!)}.{" "}
            Sale de {r.complete === r.units ? `${r.units} ${r.units === 1 ? "unidad" : "unidades"}` : `${r.complete} de ${r.units} unidades`} de pedidos con compras asignadas.</p></details>
      </div>
    </div>
  </li>;
}

export default async function InvestPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/productos/inversion");
  const { orden } = await searchParams;
  const order: InvestOrder = typeof orden === "string" && Object.hasOwn(ORDERS, orden) ? orden as InvestOrder : "semana";
  const { since, rows, pending } = await investRanking(getDb(), order);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">En qué invertir</h1>
    <p className="max-w-2xl text-sm text-ink/75">Tus productos ordenados por lo que dejan. {since !== null && <>Usa solo costos de compras asignadas a pedidos por mayor, desde el {day.format(since)}. La velocidad suma ventas por mayor y por menor.</>}</p>
    {since === null ? <p className="mt-6 rounded-xl border border-ink/15 bg-white p-5 text-sm">Todavía no hay pedidos por mayor con compras asignadas. Asigná las unidades de una compra desde el pedido y aparecen acá.</p> : <>
      <nav aria-label="Ordenar por" className="mt-4 flex flex-wrap gap-2">{(Object.keys(ORDERS) as InvestOrder[]).map((k) => <Link key={k} href={`/admin/productos/inversion?orden=${k}`} prefetch={false} aria-current={k === order ? "true" : undefined}
        className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${k === order ? "border-emerald bg-emerald text-paper" : "border-ink/25 bg-white"}`}>{ORDERS[k]}</Link>)}</nav>
      {rows.length ? <ol className="mt-4 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white">{rows.map((r, i) => <Row key={r.productId} r={r} n={i + 1} />)}</ol>
        : <p className="mt-4 rounded-xl border border-ink/15 bg-white p-4 text-sm">Ningún producto tiene el costo completo todavía. Abajo está lo que falta cargar.</p>}
      {pending.length > 0 && <section className="mt-6" aria-labelledby="faltan">
        <h2 id="faltan" className="text-lg font-semibold">Falta un dato para sumarlos ({pending.length})</h2>
        <ul className="mt-2 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white">{pending.map((p) => <li key={p.productId} className="flex items-start gap-3 p-3" data-testid="inversion-pendiente"><Photo src={p.image} />
          <div className="min-w-0 text-sm"><h3 className="font-semibold">{p.title}</h3>
            {p.beforeTaxMinor !== null && <p className="text-ink/75">Antes de impuestos te deja <b className="text-ink">{formatARS(p.beforeTaxMinor)}</b> por unidad.</p>}
            <ul>{p.missing.map((m) => <li key={m.what + m.href}><Link href={m.href} prefetch={false} className="inline-flex min-h-8 items-center text-emerald underline underline-offset-2">{m.what === "despacho" ? `Sin despachar en la ${m.where}` : `Falta ${m.what === "precio" ? "el precio" : m.what} en ${m.where}`}</Link></li>)}</ul></div></li>)}</ul>
      </section>}
    </>}
  </div>;
}
