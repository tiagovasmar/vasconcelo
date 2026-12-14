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
  return clean.length > 18 ? `${clean.slice(0, 17)}…` : clean;
};
const money = (currency: string, minor: number) => currency === "ARS" ? formatARS(minor) : quoteAmount(minor, currency === "USD" || currency === "JPY" ? currency : "RMB");
const RATE = 10_000;

function Thumb({ item, title, image }: { item: Item; title: string; image?: string }) {
  return <li className="w-16 shrink-0 text-center" title={`${item.quantity} × ${title}`}>
    <span className="relative mx-auto block w-fit">
      <AdminOrderProductPhoto src={image} title={title} size={48} />
      <span className="absolute -right-1.5 -top-1.5 rounded-full bg-ink px-1.5 text-[0.7rem] font-bold tabular-nums leading-5 text-paper" data-testid="miniatura-cantidad">×{item.quantity}</span>
    </span>
    <span className="mt-0.5 block truncate text-[0.68rem] leading-tight text-ink/80">{short(title)}</span>
  </li>;
}

/**
 * Vista previa compacta de una compra en la lista: número, proveedor, fecha, unidades, productos con miniatura y cantidad (hasta seis, el resto se despliega),
 * costo total en la moneda original con su equivalente en USD (si hay cotización), estado y unidades asignadas y despachadas. Solo lectura.
 */
export function AdminPurchasePreview({ p, titles, images, units, stage, costsClosed, actions }: {
  p: PurchasePreviewData; titles: ReadonlyMap<string, string>; images: ReadonlyMap<string, string | undefined>;
  units: PurchaseUnits; stage: string; costsClosed: boolean; actions: ReactNode;
}) {
  const totalUnits = p.items.reduce((n, i) => n + i.quantity, 0);
  const products = new Set(p.items.map((i) => i.productId)).size;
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
  const shown = p.items.slice(0, 6);
  const rest = p.items.slice(6);
  const assignedTone = units.customers + units.stock + units.personal >= units.units ? "text-emerald" : "text-ink";
  return <li className="grid gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto]" data-testid="compra-preview" data-numero={p.number}>
    <div className="min-w-0">
      <p className="break-words">
        <Link href={`/admin/compras/${p.id}`} className="font-semibold underline underline-offset-4"><span className="tabular-nums">#{p.number}</span> · {p.purchaseName || p.supplier}</Link>{p.purchaseName && <span className="ml-2 text-sm text-ink/70">{p.supplier}</span>}
        {p.reference && <span className="ml-1 text-sm text-ink/75">· {p.reference}</span>}
      </p>
      <p className="text-xs text-ink/75">{dateOf(p.purchasedAt)} · {totalUnits} {totalUnits === 1 ? "unidad" : "unidades"} · {products} {products === 1 ? "producto" : "productos"} · <span className="font-mono">{p.id}</span></p>
      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Productos de la compra">
        {shown.map((item) => <Thumb key={item.id} item={item} title={titles.get(item.productId) ?? item.productId} image={images.get(item.productId)} />)}
        {rest.length > 0 && <li className="self-center"><details><summary className="cursor-pointer rounded-md bg-paper-2 px-2 py-1 text-xs font-semibold" data-testid="mas-productos">+{rest.length} más</summary>
          <ul className="mt-1 flex flex-wrap gap-1.5">{rest.map((item) => <Thumb key={item.id} item={item} title={titles.get(item.productId) ?? item.productId} image={images.get(item.productId)} />)}</ul>
        </details></li>}
      </ul>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs" data-testid="compra-unidades">
        <span className={`font-semibold ${assignedTone}`}>Asignadas {units.customers}/{units.units}</span>
        {units.stock > 0 && <span>Stock propio {units.stock}</span>}
        {units.personal > 0 && <span>Uso personal {units.personal}</span>}
        {units.unassigned > 0 && <span className="font-semibold">Sin asignar {units.unassigned}</span>}
        <span className={`font-semibold ${units.dispatched >= units.units ? "text-emerald" : ""}`}>Despachadas {units.dispatched}/{units.units}</span>
        {units.dispatched < units.units && <span>Faltan despachar {units.units - units.dispatched}</span>}
      </p>
    </div>
    <div className="flex flex-col items-start gap-1 text-sm sm:items-end sm:text-right">
      <p className="text-base font-bold tabular-nums" data-testid="compra-total">{chargesOriginal !== null ? money(p.currency, subtotal + chargesOriginal) : `${money(p.currency, subtotal)} + ${formatARS(known.reduce((n, e) => n + e.amountMinor!, 0))}`}</p>
      <p className="text-xs text-ink/75">{p.currency === "USD" && chargesOriginal !== null ? "" : usd !== null ? `≈ ${formatUSD(usd)}` : "Sin cotización en USD"}{pendingCharges && " · hay gastos pendientes"}</p>
      <span className="rounded-full bg-paper-2 px-2.5 py-0.5 text-xs">{stage} · {costsClosed ? "Costos cerrados" : "Costos abiertos"}</span>
      {actions}
    </div>
  </li>;
}
