import Link from "next/link";
import { ago, CollectAction, ddmm, money, STATE } from "@/components/to-collect-list";
import type { SaleListRow } from "@/features/ventas/listado";
import { groupPending } from "@/features/ventas/saldos";
import { formatARS } from "@/lib/format";

/** «Falta cobrar» explicado: quién debe, de qué pedido viene cada saldo, qué productos lleva y cuánto ya pagó. */
export function PendingByCustomer({ rows, total }: { rows: SaleListRow[]; total: number }) {
  return <ul data-testid="saldos-por-cliente">{groupPending(rows).map((g) => <li key={g.key} data-testid="saldo-cliente" className="border-t-4 border-paper-2">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 pb-1 pt-3">
      <h3 className="min-w-0 text-base font-bold">
        {g.customerId ? <Link href={`/admin/clientes/${g.customerId}`} prefetch={false} className="hover:underline">{g.name ?? "Sin nombre"}</Link> : g.name ?? "Sin cliente asignado"}
        {!g.customerId && g.name && <span className="ml-2 text-xs font-normal text-ink/70">sin ficha de cliente</span>}
        {g.rows.length > 1 && <span className="ml-2 text-xs font-normal text-ink/70">{g.rows.length} pedidos</span>}
      </h3>
      <p className="text-sm tabular-nums"><span className="text-ink/70">Debe </span><b className="text-base text-vermilion">{[g.usd > 0 && money(g.usd, "USD"), g.ars > 0 && money(g.ars, "ARS")].filter(Boolean).join(" + ")}</b>
        <span className="text-xs text-ink/70">{g.usd > 0 && ` · ${formatARS(g.arsEquivalent)}`}{total > 0 && ` · ${Math.round((g.arsEquivalent / total) * 100)} % del total`}</span></p>
    </div>
    {g.rows.map((r) => <PendingOrder key={r.ref} r={r} />)}
  </li>)}</ul>;
}

function PendingOrder({ r }: { r: SaleListRow }) {
  const paid = Math.max(0, r.subtotal - r.outstanding);
  const products = r.items.split(/, (?=\d+ × )/);
  return <article data-testid={`saldo-${r.ref}`} data-canal={r.channel} className="grid gap-x-6 gap-y-2 px-3 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_15rem_9rem] sm:items-start [&+article]:border-t [&+article]:border-ink/10">
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/70">
        <Link href={r.href} prefetch={false} className="text-sm font-semibold text-emerald underline">{r.source === "pedido" ? "Pedido" : "Venta"} {r.ref}</Link>
        <span>{ddmm(r.day)} ({ago(r.day)})</span><span>{r.channel === "mayorista" ? "Por mayor" : "Por menor"}</span>
        <span className={`rounded px-1.5 py-0.5 font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span>
      </p>
      <ul className="mt-1.5 grid gap-0.5">{products.map((p, i) => <li key={i} className="break-words">{p}</li>)}</ul>
    </div>
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 tabular-nums [&>dd]:text-right [&>dt]:text-ink/70">
      <dt>Total</dt><dd>{money(r.subtotal, r.currency)}</dd>
      <dt>Ya pagó</dt><dd>{money(paid, r.currency)}</dd>
      <dt className="font-semibold">Falta</dt><dd className="font-bold text-vermilion">{money(r.outstanding, r.currency)}</dd>
      {r.currency === "USD" && <><dt className="text-xs">En pesos</dt><dd className="text-xs text-ink/70">{formatARS(r.outstandingArs)}</dd></>}
    </dl>
    <div className="sm:text-right"><CollectAction r={r} /></div>
  </article>;
}
