import Link from "next/link";
import { PENDING_RULES, type UnboughtOrder } from "@/features/admin/pendientes";

const LIST = "/admin/mayoristas/lista-de-compra";
const listFor = (orders: UnboughtOrder[]) => `${LIST}?${orders.map((o) => `pedido=${encodeURIComponent(o.inquiryId)}`).join("&")}`;
const VISIBLE = 6;

/** Inicio del panel: lo que pidieron los clientes y todavía no se compró. Lleva a «Armar lista» con esos pedidos ya elegidos. Los que no tienen la seña registrada quedan plegados: no se compra sin seña. */
export function AdminUnboughtOrders({ orders: all }: { orders: UnboughtOrder[] }) {
  const orders = all.filter((o) => o.deposit), unpaid = all.filter((o) => !o.deposit);
  const units = orders.reduce((n, o) => n + o.units, 0);
  const row = (o: UnboughtOrder) => <li key={o.inquiryId} data-testid={`sin-comprar-${o.inquiryId}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 sm:px-4">
    <div className="min-w-0 flex-1 basis-60 text-sm">
      <p><Link href={`/admin/pedidos/${o.inquiryId}`} prefetch={false} className="font-semibold underline-offset-2 hover:underline">{o.name ?? "Sin nombre"}</Link>
        <span className="text-xs text-ink/70"> · {o.kind === "mayorista" ? "Mayorista" : "Encargo"} · {o.inquiryId}</span></p>
      <p className="text-ink/80">{o.products.slice(0, 3).map((p) => `${p.missing} × ${p.title}`).join(" · ")}{o.products.length > 3 && ` · y ${o.products.length - 3} más`}</p>
    </div>
    <p className="text-xs">{o.deposit ? <b className="text-vermilion">Seña paga hace {o.days} días</b> : <span className="text-ink/75">Pedido hace {o.days} días · sin seña registrada</span>}</p>
    <Link href={listFor([o])} prefetch={false} aria-label={`Comprar lo que falta de ${o.name ?? o.inquiryId}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline underline-offset-2">Comprar</Link>
  </li>;
  const rest = unpaid.length > 0 && <details className="rounded-xl bg-white text-sm" data-testid="sin-comprar-sin-sena"><summary className="min-h-11 cursor-pointer px-4 py-3 text-ink/75">{unpaid.length === 1 ? "1 pedido más sin comprar no tiene" : `${unpaid.length} pedidos más sin comprar no tienen`} la seña registrada</summary><ul className="divide-y divide-ink/10 border-t border-ink/10">{unpaid.map(row)}</ul></details>;
  if (!orders.length) return <><p className="rounded-xl bg-white p-4 text-sm text-emerald" data-testid="sin-comprar-vacio">No hay productos señados sin comprar desde hace {PENDING_RULES.buyDays} días o más.</p>{rest}</>;
  return <><article className="overflow-hidden rounded-xl border-l-4 border-vermilion/70 bg-white" data-testid="aviso-sin-comprar">
    <div className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
      <p className="min-w-0 flex-1 basis-60 font-semibold"><span className="mr-2 inline-grid min-w-7 place-items-center rounded-full bg-ink px-2 text-sm text-paper tabular-nums">{units}</span>{units === 1 ? "Unidad" : "Unidades"} de clientes para comprar: seña paga hace {PENDING_RULES.buyDays} días o más</p>
      <Link href={listFor(orders)} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-bold text-white hover:bg-ink">Armar lista con todo →</Link>
    </div>
    <ul className="divide-y divide-ink/10 border-t border-ink/10">{orders.slice(0, VISIBLE).map(row)}</ul>
    {orders.length > VISIBLE && <details className="border-t border-ink/10"><summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold">Ver {orders.length - VISIBLE} más</summary><ul className="divide-y divide-ink/10 border-t border-ink/10">{orders.slice(VISIBLE).map(row)}</ul></details>}
  </article>{rest}</>;
}
