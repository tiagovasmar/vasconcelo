import { SalesSummary } from "@/components/sales-summary";
import Link from "next/link";
import { CollectAction, ddmm, money, STATE } from "@/components/to-collect-list";
import { getDb } from "@/db/client";
import { currentAccountingMonth, parseAccountingPeriod } from "@/features/contabilidad/period";
import { formatUSD } from "@/features/fx/convert";
import { RemoveWebInquiry } from "@/components/remove-web-inquiry";
import { salesListing, type SaleListRow } from "@/features/ventas/listado";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function TodasLasVentas({ searchParams }: { searchParams: Search }) {
  await requireAdmin("/admin/ventas/todas");
  const sp = await searchParams;
  const { month: currentMonth } = currentAccountingMonth();
  const mes = one(sp.mes) ?? currentMonth;
  const canal = one(sp.canal) ?? "todos";
  const cobro = one(sp.cobro) ?? "todas";
  const q = one(sp.q) ?? "";
  let period = {};
  if (mes !== "todo" && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
    const end = new Date(`${mes}-01T00:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1, 0);
    period = parseAccountingPeriod(`${mes}-01`, end.toISOString().slice(0, 10)).period;
  }
  const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(`${currentMonth}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
  const { rows, toCollect, totals, webInquiries } = await salesListing(getDb(), period, { canal, cobro, q });
  const link = (patch: Record<string, string>) => `/admin/ventas/todas?${new URLSearchParams({ mes, canal, cobro, ...(q ? { q } : {}), ...patch })}`;
  const tab = (active: boolean) => `inline-flex min-h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full border px-1 text-xs sm:px-4 sm:text-sm font-semibold ${active ? "border-ink bg-ink text-paper" : "border-ink/20 bg-white hover:border-emerald"}`;

  return <div className="mx-auto min-w-0 max-w-[1240px] px-4 py-6 sm:px-8 sm:py-8">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="eyebrow text-emerald">Ventas</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Todas las ventas</h1></div>
      <Link href="/admin/ventas#registrar-title" prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper hover:bg-emerald">+ Registrar venta</Link>
    </div>

    <form action="/admin/ventas/todas" className="mt-4 flex flex-wrap items-end gap-3" aria-label="Filtrar ventas">
      <input type="hidden" name="canal" value={canal} /><input type="hidden" name="cobro" value={cobro} />
      <label className="grid gap-1 text-sm font-semibold">Mes<select name="mes" defaultValue={mes} className="min-h-11 rounded border border-ink/30 bg-white px-3"><option value="todo">Todo el historial</option>{months.map((m) => <option key={m} value={m}>{monthLabel.format(new Date(`${m}-01T00:00:00Z`))}</option>)}</select></label>
      <label className="grid min-w-[12rem] flex-1 gap-1 text-sm font-semibold">Buscar<input name="q" defaultValue={q} placeholder="Cliente, producto o referencia" className="min-h-11 rounded border border-ink/30 bg-white px-3 font-normal" /></label>
      <button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver</button>
    </form>
    <div className="mt-3 grid grid-cols-3 gap-1 pb-1 sm:flex sm:flex-wrap sm:gap-2" role="group" aria-label="Canal">
      <Link href={link({ canal: "todos" })} className={tab(canal === "todos")}>Todas ({totals.count})</Link>
      <Link href={link({ canal: "mayorista" })} className={tab(canal === "mayorista")}>Por mayor</Link>
      <Link href={link({ canal: "minorista" })} className={tab(canal === "minorista")}>Por menor</Link>
      <span className="hidden sm:block mx-1 w-px shrink-0 bg-ink/15" aria-hidden="true" />
      <Link href={link({ cobro: "todas" })} className={tab(cobro === "todas")}>Todo cobro</Link>
      <Link href={link({ cobro: "pendientes" })} className={tab(cobro === "pendientes")}>Pendientes</Link>
      <Link href={link({ cobro: "cobradas" })} className={tab(cobro === "cobradas")}>Cobradas</Link>
    </div>

    <SalesSummary amount={formatARS(totals.toCollectArsEquivalent)} detail={<>
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 bg-emerald/5 px-3 py-2 text-sm">
        <span className="font-bold text-emerald">Ventas por cobrar ({toCollect.length})</span>
        <span className="text-xs font-semibold tabular-nums"><span data-testid="a-cobrar-ars">{formatARS(totals.toCollectArs)}</span>{totals.toCollectUsd > 0 && <> + <span data-testid="a-cobrar-usd">{formatUSD(totals.toCollectUsd)}</span></>}</span>
      </div>
      {toCollect.length ? <>
        <p className="px-3 py-2 text-xs text-ink/70">Todos los meses · Con los filtros de canal y búsqueda. Los saldos en pesos usan la cotización de cada operación.</p>
        <SalesSheet rows={toCollect} pending />
        <div className="flex justify-between bg-paper-2 px-3 py-2 text-sm font-bold"><span>Total por cobrar en pesos</span><span className="text-vermilion">{formatARS(totals.toCollectArsEquivalent)}</span></div>
      </> : <p className="p-3 text-sm">No hay saldos pendientes.</p>}
    </>}>
      <dl className="min-w-0 rounded-lg border border-ink/15 bg-white p-2 sm:p-3"><dt className="text-xs text-ink/70">Ventas</dt><dd className="break-words text-base sm:text-xl font-bold tabular-nums">{totals.count}</dd><dd className="text-xs text-ink/70">{totals.mayoristas} por mayor · {totals.minoristas} por menor</dd></dl>
      <dl className="min-w-0 rounded-lg border border-ink/15 bg-white p-2 sm:p-3"><dt className="text-xs text-ink/70">Vendido en pesos</dt><dd className="break-words text-base sm:text-xl font-bold tabular-nums" data-testid="total-ars">{formatARS(totals.ars)}</dd></dl>
      <dl className="min-w-0 rounded-lg border border-ink/15 bg-white p-2 sm:p-3"><dt className="text-xs text-ink/70">Vendido en dólares</dt><dd className="break-words text-base sm:text-xl font-bold tabular-nums" data-testid="total-usd">{formatUSD(totals.usd)}</dd></dl>
    </SalesSummary>

    <div className="mt-4 overflow-hidden rounded-lg border border-ink/15 bg-white">
      {rows.length ? <SalesSheet rows={rows} /> : <p className="p-3 text-sm">No hay ventas con estos filtros.</p>}
    </div>
    {webInquiries.length > 0 && <details className="mt-4 rounded-lg border border-ink/15 bg-white text-sm">
      <summary className="cursor-pointer p-3 font-semibold">Consultas web sin pago ({webInquiries.length}) · Fuera de los totales</summary>
      {webInquiries.map(r => <div key={r.ref} className="grid grid-cols-[1fr_auto] items-center gap-2 border-t border-ink/10 px-3 text-xs sm:grid-cols-[6rem_12rem_1fr_auto_auto]">
        <span>{ddmm(r.day)}</span><Link href={r.href} prefetch={false} className="font-semibold underline">{r.customer || r.ref}</Link>
        <span className="truncate" title={r.items}>{r.items}</span><b>{money(r.subtotal,r.currency)}</b>
        <RemoveWebInquiry id={r.ref} />
      </div>)}
    </details>}
  </div>;
}

function SalesSheet({ rows, pending = false }: { rows: SaleListRow[]; pending?: boolean }) {
  const equivalents = pending && rows.some(r => r.currency === "USD");
  return <div className="sm:max-h-[68vh] sm:overflow-auto">
    <table className="w-full border-separate border-spacing-0 text-left text-xs tabular-nums max-sm:block" data-testid={pending ? "tabla-saldos" : "tabla-ventas"}>
      <thead className="sticky top-0 z-10 bg-emerald text-white max-sm:hidden">
        <tr className="whitespace-nowrap [&>th]:px-2 [&>th]:py-2">
          <th>Fecha</th><th>Venta</th><th>Cliente</th><th>Canal</th><th>Productos</th><th>Cobro</th>
          <th className="text-right">Subtotal</th><th className="text-right">Saldo</th>
          {equivalents && <th className="text-right">Saldo en ARS</th>}{pending && <th>Acción</th>}
        </tr>
      </thead>
      <tbody className="max-sm:block">{rows.map(r =>
        <tr key={r.ref} data-testid={pending ? "saldo-"+r.ref : "fila-venta-"+r.ref} data-canal={r.channel}
          className="even:bg-paper/50 hover:bg-emerald/5 max-sm:grid max-sm:grid-cols-2 max-sm:gap-1 max-sm:border-b max-sm:border-ink/15 max-sm:p-2 sm:[&>td]:whitespace-nowrap sm:[&>td]:border-b sm:[&>td]:border-r sm:[&>td]:border-ink/10 sm:[&>td]:px-2 sm:[&>td]:py-2">
          <td>{ddmm(r.day)}</td>
          <td className="max-sm:text-right"><Link href={r.href} prefetch={false} className="font-semibold text-emerald underline">{r.ref}</Link></td>
          <td className="truncate font-semibold sm:max-w-40" title={r.customer ?? ""}>{r.customer || "—"}</td>
          <td className="max-sm:text-right">{r.channel === "mayorista" ? "Mayorista" : "Minorista"}</td>
          <td className="col-span-2 truncate text-ink/75 sm:max-w-44 xl:max-w-64" title={r.items}>{r.items}</td>
          <td className="max-sm:col-span-2"><span className={`rounded px-1.5 py-0.5 font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span></td>
          <td className="font-semibold sm:text-right"><span className="block text-ink/60 sm:hidden">Subtotal</span>{money(r.subtotal,r.currency)}</td>
          <td className={`text-right font-bold ${r.outstandingArs ? "text-vermilion" : "text-emerald"}`}><span className="block text-ink/60 sm:hidden">Saldo</span>{r.outstandingArs ? money(r.outstanding,r.currency) : "—"}</td>
          {equivalents && <td className="self-center font-bold sm:text-right"><span className="block text-ink/60 sm:hidden">Saldo en ARS</span>{formatARS(r.outstandingArs)}</td>}
            {pending && <td className="text-right max-sm:col-span-2 sm:!whitespace-normal"><CollectAction r={r} /></td>}
        </tr>)}</tbody>
    </table>
  </div>;
}
