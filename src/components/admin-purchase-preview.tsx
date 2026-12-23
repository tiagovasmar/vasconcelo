import Link from "next/link";
import type { ReactNode } from "react";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { quoteAmount } from "@/lib/taobao-quote";

type Item = { id: number; productId: string; quantity: number; unitPriceOriginalMinor: number };
type Expense = { amountMinor: number | null; currency: string; amountOriginalMinor: number | null; certainty: string };
export type PurchasePreviewData = {
  id: string; number: number; purchaseName?: string; supplier: string; reference: string | null; purchasedAt: number; currency: string;
  rateToArs10k: number | null; usdToArs10k: number | null; items: Item[]; expenses: Expense[];
};
export type PurchaseUnits = { units: number; customers: number; stock: number; personal: number; unassigned: number; dispatched: number };

const dateOf = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short" }).format(ms);
const short = (title: string) => {
  const clean = title.replace(/\s*\((Carta individual|Accesorio|Otro artículo), no se publica\)$/, "").replace(/^Pokémon( TCG)?\s*/i, "");
  return clean.length > 26 ? `${clean.slice(0, 25)}…` : clean;
};
const money = (currency: string, minor: number) => currency === "ARS" ? formatARS(minor) : quoteAmount(minor, currency === "USD" || currency === "JPY" ? currency : "RMB");
const RATE = 10_000;

function Thumb({ item, title, image }: { item: Item; title: string; image?: string }) {
  return <li className="relative shrink-0" title={`${item.quantity} × ${title}`}>
    <AdminOrderProductPhoto src={image} title={title} size={40} />
    <span className="absolute -right-1.5 -top-1.5 rounded-full bg-ink px-1.5 text-[0.7rem] font-bold tabular-nums leading-5 text-paper" data-testid="miniatura-cantidad">×{item.quantity}</span>
  </li>;
}

/**
 * Una compra en una fila: miniaturas (hasta dos), número, proveedor, productos, avance de asignadas y despachadas, estado, costo total, un botón principal y el resto en «Más».
 * El costo va en la moneda original con su equivalente en USD (si hay cotización), estado y unidades asignadas y despachadas. Solo lectura.
 */
export function AdminPurchasePreview({ p, titles, images, units, stage, costsClosed, main, more }: {
  p: PurchasePreviewData; titles: ReadonlyMap<string, string>; images: ReadonlyMap<string, string | undefined>;
  units: PurchaseUnits; stage: string; costsClosed: boolean; main: { href: string; label: string }; more: ReactNode;
}) {
  const subtotal = p.items.reduce((n, i) => n + i.unitPriceOriginalMinor * i.quantity, 0);
  const known = p.expenses.filter((e) => e.amountMinor !== null);
  const pendingCharges = p.expenses.some((e) => e.amountMinor === null);
  const sameCurrency = known.every((e) => e.currency === p.currency && e.amountOriginalMinor !== null);
  const chargesOriginal = sameCurrency ? known.reduce((n, e) => n + e.amountOriginalMinor!, 0) : null;
  // Pesos de la compra: mercadería a la cotización de la compra + gastos (ya guardados en pesos). Equivalente en USD con el dólar de la compra.
  const merchArs = p.currency === "ARS" ? subtotal : p.rateToArs10k ? Math.round((subtotal * p.rateToArs10k) / RATE) : null;
  const totalArs = merchArs === null ? null : merchArs + known.reduce((n, e) => n + e.amountMinor!, 0);
  const usdRate = p.currency === "USD" ? p.rateToArs10k : p.usdToArs10k;
  const usd = p.currency === "USD" && chargesOriginal !== null ? subtotal + chargesOriginal : totalArs !== null && usdRate ? Math.round((totalArs * RATE) / usdRate) : null;
  const shown = p.items.slice(0, 2);
  const rest = p.items.length - shown.length;
  const assigned = units.customers + units.stock + units.personal;
  const detail = [`Clientes ${units.customers}`, units.stock > 0 && `stock propio ${units.stock}`, units.personal > 0 && `uso personal ${units.personal}`, units.unassigned > 0 && `sin asignar ${units.unassigned}`].filter(Boolean).join(" · ");
  const progress = (label: string, n: number) => <p className={n >= units.units ? "text-emerald" : ""}><b className="tabular-nums">{n}/{units.units}</b> {label}</p>;
  return <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 py-3 xl:grid-cols-[8rem_minmax(0,1fr)_7.5rem_11rem_8.5rem_auto] xl:items-center" data-testid="compra-preview" data-numero={p.number}>
    <ul className="flex items-center gap-3 pt-1.5 xl:pt-0" aria-label="Productos de la compra">
      {shown.map((item) => <Thumb key={item.id} item={item} title={titles.get(item.productId) ?? item.productId} image={images.get(item.productId)} />)}
      {rest > 0 && <li className="text-xs font-semibold" data-testid="mas-productos">+{rest}</li>}
    </ul>
    <div className="min-w-0">
      <p className="break-words"><Link href={`/admin/compras/${p.id}`} className="font-semibold underline decoration-ink/30 underline-offset-4 hover:decoration-emerald"><span className="tabular-nums">#{p.number}</span> · {p.purchaseName || p.supplier}</Link>{p.reference && <span className="ml-1 text-sm text-ink/75">· {p.reference}</span>}</p>
      <p className="truncate text-xs text-ink/75">{dateOf(p.purchasedAt)}{p.purchaseName && ` · ${p.supplier}`} · {p.items.map((i) => `${i.quantity} × ${short(titles.get(i.productId) ?? i.productId)}`).join(", ")}</p>
    </div>
    <div className="col-span-2 flex flex-wrap gap-x-4 text-xs xl:col-span-1 xl:block" data-testid="compra-unidades" title={detail}>{progress("asignadas", assigned)}{progress("despachadas", units.dispatched)}</div>
    <p className="col-span-2 text-xs xl:col-span-1"><span className="rounded-full bg-paper-2 px-2.5 py-1 font-semibold">{stage}</span><span className="ml-2 text-ink/70 xl:ml-0 xl:mt-1.5 xl:block xl:pl-2.5">{costsClosed ? "Costos cerrados" : "Costos abiertos"}{pendingCharges && ", faltan gastos"}</span></p>
    <div className="col-span-2 flex items-baseline gap-2 xl:col-span-1 xl:block xl:text-right">
      <p className="font-bold tabular-nums" data-testid="compra-total">{chargesOriginal !== null ? money(p.currency, subtotal + chargesOriginal) : `${money(p.currency, subtotal)} + ${formatARS(known.reduce((n, e) => n + e.amountMinor!, 0))}`}</p>
      {!(p.currency === "USD" && chargesOriginal !== null) && <p className="text-xs text-ink/75">{usd !== null ? `≈ ${formatUSD(usd)}` : "Sin cotización en USD"}</p>}
    </div>
    <div className="col-span-2 flex items-start gap-2 text-sm xl:col-span-1">
      <Link href={main.href} className="inline-flex min-h-11 grow items-center justify-center whitespace-nowrap rounded-lg bg-emerald/10 px-3 font-semibold text-emerald hover:bg-emerald hover:text-white xl:w-38">{main.label}</Link>
      <details name="compra-mas" className="relative"><summary className="flex min-h-11 cursor-pointer list-none items-center rounded-lg border border-ink/25 px-3 font-semibold [&::-webkit-details-marker]:hidden" aria-label={`Más opciones de la compra #${p.number}`}>Más ▾</summary>
        <div className="absolute right-0 z-20 mt-1 grid w-72 max-w-[calc(100vw-3rem)] gap-1 rounded-lg border border-ink/20 bg-white p-3 shadow-lg">{more}</div>
      </details>
    </div>
  </li>;
}
