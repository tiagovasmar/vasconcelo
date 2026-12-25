"use client";
import { Fragment, useState } from "react";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import "@/components/admin-sheet.css";
import { formatUSD } from "@/features/fx/convert";
import type { InvestRow } from "@/features/ventas/inversion";
import { BASES, basisPrice, DEFAULT_AMOUNT, investPlan, ORDERS, priceResult, priceSteps, sortInvest, type InvestOrder, type PriceBasis } from "@/features/ventas/inversion-model";
import { formatARS } from "@/lib/format";

const field = "mt-1 block min-h-11 w-full rounded-md border border-ink/40 bg-white px-3 text-base";
const num = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 1 });
const pct = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 0 })} %`;
const units = (n: number) => `${n.toLocaleString("es-AR")} ${n === 1 ? "unidad" : "unidades"}`;
const time = (weeks: number | null) => weeks === null ? "—" : weeks < 1 ? "Menos de 1 semana" : weeks < 1.5 ? "1 semana" : `${Math.round(weeks)} semanas`;
/** Pesos sin centavos a partir de lo que se escribe («1.000.000» o «1000000»). */
const digits = (text: string) => text.replace(/\D/g, "").slice(0, 11);
const shown = (text: string) => text && Number(text).toLocaleString("es-AR");
const tone = (minor: number) => minor < 0 ? "bad" as const : minor > 0 ? "good" as const : undefined;

export function InvestBoard({ rows, rate }: { rows: InvestRow[]; rate: number | null }) {
  const [text, setText] = useState(String(DEFAULT_AMOUNT / 100));
  const [basis, setBasis] = useState<PriceBasis>("mayor");
  const [order, setOrder] = useState<InvestOrder>("semana");
  const [open, setOpen] = useState<string | null>(null);
  const amount = Number(text) * 100, money = formatARS(amount);
  return <>
    <div className="mt-4 grid gap-3 text-sm font-semibold sm:grid-cols-3">
      <label>¿Cuánto querés invertir? (pesos)<input className={field} inputMode="numeric" value={shown(text)} onChange={(e) => setText(digits(e.target.value))} placeholder="1.000.000" /></label>
      <label>Vendiendo a<select className={field} value={basis} onChange={(e) => setBasis(e.target.value as PriceBasis)}>{Object.entries(BASES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Ordenar por<select className={field} value={order} onChange={(e) => setOrder(e.target.value as InvestOrder)}>{Object.entries(ORDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
    </div>
    <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Montos rápidos">{[500_000, 1_000_000, 2_000_000, 5_000_000].map((n) => <button key={n} type="button" aria-pressed={Number(text) === n} onClick={() => setText(String(n))}
      className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${Number(text) === n ? "border-emerald bg-emerald text-paper" : "border-ink/25 bg-white"}`}>{formatARS(n * 100)}</button>)}</div>
    <div className="sheet-wrap mt-4" tabIndex={0} role="region" aria-label="Planilla de inversión por producto"><table className="sheet">
      <thead><tr>{["Producto", "Costo c/u", "Venta c/u", "Ganancia c/u", "% de ganancia", "Se venden por semana", `Con ${money} comprás`, "Ganás", "Tardás en venderlo"].map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
      <tbody>{sortInvest(rows, order, basis, amount).map((r, i) => {
        const price = basisPrice(r, basis), result = price === null ? null : priceResult(r.costMinor, price), plan = price === null ? null : investPlan(amount, r, price);
        const expanded = open === r.productId;
        return <Fragment key={r.productId}><tr data-testid="inversion-fila" data-open={expanded || undefined}>
          <th scope="row"><div className="sheet-head">
            <button type="button" className="sheet-toggle" aria-expanded={expanded} aria-label={`${expanded ? "Cerrar" : "Probar"} precios de ${r.title}`} onClick={() => setOpen(expanded ? null : r.productId)}>{expanded ? "−" : "+"}</button>
            <AdminOrderProductPhoto src={r.image ?? undefined} title={r.title} size={36} /><div>
              <span className="font-semibold">{i + 1}. {r.title}</span>
              <small>{r.stock === null ? "Stock sin cargar" : `${r.stock} en stock`} · {r.incoming} en camino</small>
              {r.buy > 0 && r.profitMinor > 0 && <small><b>Comprar {r.buy} para 30 días</b></small>}
              {r.sold < 3 && <small><em>Pocas ventas todavía</em></small>}
            </div></div></th>
          <td data-label="Costo c/u" data-tone="cost"><strong>{formatARS(r.costMinor)}</strong></td>
          <td data-label="Venta c/u"><strong>{price === null ? "Sin precio" : formatARS(price)}</strong></td>
          <td data-label="Ganancia c/u" data-tone={result ? tone(result.profitMinor) : undefined}><strong>{result ? formatARS(result.profitMinor) : "—"}</strong></td>
          <td data-label="% de ganancia" data-tone={result ? tone(result.profitMinor) : undefined}><strong>{result ? pct(result.onCost) : "—"}</strong>{result && <small>margen {pct(result.margin)}</small>}</td>
          <td data-label="Se venden por semana"><strong>{num(r.perWeek)}</strong>{result && <small>{formatARS(result.profitMinor * r.perWeek)} por semana</small>}</td>
          <td data-label={`Con ${money} comprás`}>{plan && plan.units > 0 ? <><strong>{units(plan.units)}</strong><small>gastás {formatARS(plan.spentMinor)}</small></> : <span className="sheet-empty">{!plan ? "—" : amount ? "No alcanza para una" : "Poné un monto"}</span>}</td>
          <td data-label="Ganás" data-tone={plan ? tone(plan.profitMinor) : undefined}>{plan && plan.units > 0 ? <><strong className="text-base">{formatARS(plan.profitMinor)}</strong><small>te vuelven {formatARS(plan.backMinor)}</small></> : <span className="sheet-empty">—</span>}</td>
          <td data-label="Tardás en venderlo"><strong>{time(plan?.weeks ?? null)}</strong></td>
        </tr>
        {expanded && <tr className="sheet-detail"><td colSpan={9}><div><PriceTable r={r} amount={amount} money={money} rate={rate} />
          <p className="max-w-xs text-sm">Costo {formatARS(r.costMinor)}: mercadería {formatARS(r.merchMinor!)}, envío {formatARS(r.freightMinor!)} e impuestos {formatARS(r.customsMinor!)}. Sale de {r.complete === r.units ? units(r.units) : `${r.complete} de ${units(r.units)}`} de pedidos con compras asignadas.</p></div></td></tr>}
        </Fragment>;
      })}</tbody></table></div>
    <p className="mt-3 max-w-4xl text-xs text-ink/70">El % de ganancia es sobre lo que pagaste; el margen es sobre el precio de venta, igual que en Precios y rentabilidad. El tiempo cuenta también lo que ya tenés en stock y en camino, al ritmo al que vendés hoy: con otro precio puede cambiar. Es una estimación antes de descuentos y de lo que cobra cada medio de pago. Nada de esto cambia tus precios.</p>
  </>;
}

function PriceTable({ r, amount, money, rate }: { r: InvestRow; amount: number; money: string; rate: number | null }) {
  const [own, setOwn] = useState("");
  const line = (label: React.ReactNode, priceMinor: number | null, current: boolean, key: string) => {
    const result = priceMinor ? priceResult(r.costMinor, priceMinor) : null, plan = priceMinor ? investPlan(amount, r, priceMinor) : null;
    const color = result ? tone(result.profitMinor) : undefined;
    return <tr key={key} className={current ? "sheet-sum" : ""}><th scope="row">{label}</th>
      <td>{priceMinor ? <><strong>{formatARS(priceMinor)}</strong>{rate !== null && <small>{formatUSD(Math.round(priceMinor * 10_000 / rate))}</small>}</> : "—"}</td>
      <td data-tone={color} className="max-sm:hidden">{result ? <strong>{formatARS(result.profitMinor)}</strong> : "—"}</td>
      <td data-tone={color}>{result ? <><strong>{pct(result.onCost)}</strong><small className="max-sm:hidden">margen {pct(result.margin)}</small></> : "—"}</td>
      <td data-tone={color}>{plan && plan.units > 0 ? <strong>{formatARS(plan.profitMinor)}</strong> : "—"}</td></tr>;
  };
  return <table className="sheet-mini max-sm:text-xs" data-testid="inversion-precios"><caption>¿Y si lo vendés a otro precio?</caption>
    <thead><tr><th scope="col">Precio</th><th scope="col">Venta c/u</th><th scope="col" className="max-sm:hidden">Ganás c/u</th><th scope="col">% de ganancia</th><th scope="col">Con {money} ganás</th></tr></thead>
    <tbody>{priceSteps(r).map((s) => line(s.label, s.priceMinor, s.current, s.label))}
      {line(<label>Tu precio en pesos<input className="mt-1 block min-h-11 w-full max-w-32 rounded-md border border-ink/40 bg-white px-2 text-base" inputMode="numeric" value={shown(own)} onChange={(e) => setOwn(digits(e.target.value))} placeholder="Probá uno" /></label>, own ? Number(own) * 100 : null, false, "propio")}
    </tbody></table>;
}
