"use client";
import Link from "next/link";
import { useState } from "react";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { SheetCell, SheetMoney } from "@/components/admin-sheet";
import { addPairs, timesPair, type Pair } from "@/features/costos/pairs";
import type { profitProducts, ProfitRow } from "@/features/costos/profit";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { suggestedPrice } from "@/features/singles/modelo";

const field = "mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
const VIEWS = { stock: "Con stock", todos: "Todos", costo: "Con costo", bajo: "Bajo el objetivo", perdida: "Con pérdida", pendiente: "Sin costo" } as const;
const number = (text: string) => text.trim() ? Number(text.replace(",", ".")) : NaN;
const list = new Intl.ListFormat("es");
const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const costNote = (r: ProfitRow) => r.basis === "promedio" ? r.single ? "según su compra" : "promedio de compras" : r.basis === "manual" ? "cargado a mano" : `hasta ahora, falta ${list.format(r.missing)}`;

export function Prices({ rows, rate }: Awaited<ReturnType<typeof profitProducts>>) {
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("57");
  const [mode, setMode] = useState<keyof typeof VIEWS>("stock");
  const [discount, setDiscount] = useState("0");
  const [limit, setLimit] = useState(40);
  const goal = number(target), off = number(discount);
  const valid = goal > 0 && goal < 100 && off >= 0 && off < 100;
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const shown = rows.map((r) => {
    const price = r.price && valid ? timesPair(r.price, (100 - off) / 100) : null;
    const profit: Pair | null = price && r.cost ? addPairs(price, timesPair(r.cost, -1)) : null;
    return { ...r, price, profit, margin: profit?.usd != null && price?.usd ? profit.usd / price.usd * 100 : null,
      suggested: valid && r.cost?.usd ? suggestedPrice(Math.round(r.cost.usd), goal / 100) : null };
  }).filter((r) => terms.every((t) => normalize(`${r.title} ${r.sku}`).includes(t)) && (mode === "todos" || (mode === "stock" ? (r.stock ?? 0) > 0 : mode === "bajo" ? r.margin !== null && r.margin < goal
    : mode === "perdida" ? r.margin !== null && r.margin < 0 : mode === "pendiente" ? r.cost === null : r.cost !== null)))
    .sort((a, b) => (a.margin ?? Infinity) - (b.margin ?? Infinity));
  const sum = (f: (r: (typeof shown)[number]) => Pair | null) => shown.reduce((n, r) => { const v = f(r); return v && (r.stock ?? 0) > 0 ? addPairs(n, timesPair(v, r.stock!)) : n; }, { ars: 0, usd: 0 } as Pair);
  const cards: [string, Pair | string][] = [["Costo del stock", sum((r) => r.cost)], ["Ganancia si vendés ese stock", valid ? sum((r) => r.profit) : "—"], ["Sin costo o sin precio", String(shown.filter((r) => !r.cost || !r.price).length)]];
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Precios y rentabilidad</h1>
    <p className="max-w-3xl text-sm text-ink/75">Fijate si cada precio te deja el margen que buscás y probá un descuento. Nada de esto cambia los precios de la tienda.</p>
    <div className="mt-3 grid grid-cols-2 gap-3 text-sm font-semibold md:grid-cols-4">
      <label>Producto o SKU<input type="search" className={field} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      <label>Mostrar<select className={field} value={mode} onChange={(e) => setMode(e.target.value as keyof typeof VIEWS)}>{Object.entries(VIEWS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Margen objetivo (%)<input className={field} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
      <label>Descuento a probar (%)<input className={field} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
    </div>
    {!valid && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">El margen debe ser mayor a 0 y menor a 100. Usá un descuento entre 0 y menos de 100.</p>}
    <dl className="sheet-totals mt-4 grid grid-cols-2 border-l border-t border-ink/25 lg:grid-cols-3" data-testid="rentabilidad-totales">{cards.map(([label, value]) => <div key={label} className="min-w-0 border-b border-r border-ink/25 bg-white px-3 py-2">
      <dt className="text-xs text-ink/70">{label}</dt><dd className="text-base sm:text-lg">{typeof value === "string" ? <strong>{value}</strong> : <SheetMoney value={value} />}</dd></div>)}</dl>
    <p className="mb-2 mt-2 text-xs text-ink/70">Totales de los {shown.length} productos que estás viendo, solo con unidades en stock.</p>
    {shown.length > 0 && <div className="sheet-wrap" tabIndex={0} role="region" aria-label="Planilla de precios y rentabilidad"><table className="sheet">
      <thead><tr>{["Producto", "Stock", "Costo c/u", off > 0 && valid ? `Venta con ${discount} % menos` : "Precio de venta", "Ganancia c/u", "Margen", "Precio sugerido"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{shown.slice(0, limit).map((r) => {
        const tone = r.margin === null ? undefined : r.margin < 0 ? "bad" as const : r.margin >= goal ? "good" as const : undefined;
        return <tr key={r.id} data-testid={`rentabilidad-${r.id}`}>
          <th scope="row"><div className="sheet-head"><AdminOrderProductPhoto src={r.image ?? undefined} title={r.title} size={36} /><div>
            <span className="font-semibold">{r.title}</span>{r.incoming && <small>Todavía no llegó</small>}
            <span className="flex gap-3 text-xs text-emerald underline underline-offset-2"><a className="inline-flex min-h-8 items-center lg:min-h-0" href={r.single ? `/admin/singles/${r.id.slice(7)}` : `/admin/productos?q=${encodeURIComponent(r.sku)}`}>Editar</a><a className="inline-flex min-h-8 items-center lg:min-h-0" href={`/admin/ventas/presupuesto?producto=${encodeURIComponent(r.id)}`}>Cotizar</a></span>
          </div></div></th>
          <td data-label="Stock"><strong>{r.stock ?? "—"}</strong></td>
          <SheetCell label="Costo c/u" tone="cost" value={r.cost} note={r.basis && costNote(r)} empty={<em>{r.missing.length ? `Falta ${list.format(r.missing)}` : "Sin costo"}</em>} />
          <SheetCell label="Precio de venta" value={r.price} empty={<em>Sin precio</em>} />
          <SheetCell label="Ganancia c/u" value={r.profit} tone={tone} />
          <td data-label="Margen" data-tone={tone}><strong>{r.margin === null ? "—" : `${r.margin.toFixed(0)} %`}</strong>{r.margin !== null && r.margin >= 0 && r.margin < goal && <small><em>bajo el objetivo</em></small>}</td>
          <td data-label="Precio sugerido">{r.suggested ? <strong>{formatUSD(r.suggested)}</strong> : <span className="sheet-empty">—</span>}</td>
        </tr>;
      })}</tbody></table></div>}
    {!shown.length && <p className="border border-ink/15 bg-white p-5 text-sm">Sin resultados. Probá elegir «Todos».</p>}
    {shown.length > limit && <button type="button" className="mt-3 min-h-11 w-full border border-ink/40 bg-white font-semibold" onClick={() => setLimit((n) => n + 40)}>Ver más</button>}
    <p className="mt-3 max-w-4xl text-xs text-ink/70">El costo es el promedio de <Link href="/admin/productos/costos" prefetch={false} className="underline underline-offset-2">Costos</Link> cuando tiene todos los importes; si no, el que cargaste a mano. En dólares usa la cotización con la que pagaste, y el precio usa la de hoy{rate ? ` (${formatRate(rate)})` : ""}. La ganancia es antes de lo que cobra cada medio de pago. El sugerido redondea hacia arriba al dólar entero.</p>
  </div>;
}
