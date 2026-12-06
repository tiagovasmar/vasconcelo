import Link from "next/link";
import { Channel, ddmm, money, rowTone, STATE, ToCollectList } from "@/components/to-collect-list";
import { getDb } from "@/db/client";
import { currentAccountingMonth, parseAccountingPeriod } from "@/features/contabilidad/period";
import { formatUSD } from "@/features/fx/convert";
import { salesListing } from "@/features/ventas/listado";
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
  const { rows, toCollect, totals } = await salesListing(getDb(), period, { canal, cobro, q });
  const link = (patch: Record<string, string>) => `/admin/ventas/todas?${new URLSearchParams({ mes, canal, cobro, ...(q ? { q } : {}), ...patch })}`;
  const tab = (active: boolean) => `inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold ${active ? "border-ink bg-ink text-paper" : "border-ink/20 bg-white hover:border-emerald"}`;

  return <div className="mx-auto max-w-[1240px] px-4 py-6 sm:px-8 sm:py-8">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="eyebrow text-emerald">Ventas</p><h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Todas las ventas</h1></div>
      <Link href="/admin/ventas#registrar-title" prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper hover:bg-emerald">+ Registrar venta</Link>
    </div>

    <section className="mt-5 rounded-xl border-2 border-vermilion/30 bg-white p-4" aria-labelledby="h-a-cobrar" data-testid="ventas-a-cobrar">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="h-a-cobrar" className="text-lg font-bold">A cobrar <span className="text-sm font-semibold text-ink/60">({toCollect.length})</span></h2>
        <p className="text-sm">
          <b className="tabular-nums text-vermilion" data-testid="a-cobrar-ars">{formatARS(totals.toCollectArs)}</b>
          {totals.toCollectUsd > 0 && <> · <b className="tabular-nums text-vermilion" data-testid="a-cobrar-usd">{formatUSD(totals.toCollectUsd)}</b></>}
        </p>
      </div>
      <p className="mt-1 text-xs text-ink/70">Ventas ya organizadas que todavía no se cobraron del todo: con saldo pendiente, agendadas o compras web esperando la transferencia. Las más viejas primero. No depende del mes elegido.</p>
      {toCollect.length === 0 ? <p className="mt-3 text-sm text-emerald">No hay nada pendiente de cobro.</p> :
        <ToCollectList rows={toCollect} />}
    </section>

    <form action="/admin/ventas/todas" className="mt-6 flex flex-wrap items-end gap-3" aria-label="Filtrar ventas">
      <input type="hidden" name="canal" value={canal} /><input type="hidden" name="cobro" value={cobro} />
      <label className="grid gap-1 text-sm font-semibold">Mes<select name="mes" defaultValue={mes} className="min-h-11 rounded border border-ink/30 bg-white px-3"><option value="todo">Todo el historial</option>{months.map((m) => <option key={m} value={m}>{monthLabel.format(new Date(`${m}-01T00:00:00Z`))}</option>)}</select></label>
      <label className="grid min-w-[12rem] flex-1 gap-1 text-sm font-semibold">Buscar<input name="q" defaultValue={q} placeholder="Cliente, producto o referencia" className="min-h-11 rounded border border-ink/30 bg-white px-3 font-normal" /></label>
      <button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver</button>
    </form>
    <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Canal">
      <Link href={link({ canal: "todos" })} className={tab(canal === "todos")}>Todas ({totals.count})</Link>
      <Link href={link({ canal: "mayorista" })} className={tab(canal === "mayorista")}>Por mayor</Link>
      <Link href={link({ canal: "minorista" })} className={tab(canal === "minorista")}>Por menor</Link>
      <span className="mx-1 w-px shrink-0 bg-ink/15" aria-hidden="true" />
      <Link href={link({ cobro: "todas" })} className={tab(cobro === "todas")}>Todo cobro</Link>
      <Link href={link({ cobro: "pendientes" })} className={tab(cobro === "pendientes")}>Pendientes</Link>
      <Link href={link({ cobro: "cobradas" })} className={tab(cobro === "cobradas")}>Cobradas</Link>
    </div>

    <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="ventas-resumen">
      <div className="rounded-xl border border-ink/15 bg-white p-3"><dt className="text-xs text-ink/70">Ventas</dt><dd className="text-xl font-bold tabular-nums">{totals.count}</dd><dd className="text-xs text-ink/70">{totals.mayoristas} por mayor · {totals.minoristas} por menor</dd></div>
      <div className="rounded-xl border border-ink/15 bg-white p-3"><dt className="text-xs text-ink/70">Vendido en pesos</dt><dd className="text-xl font-bold tabular-nums" data-testid="total-ars">{formatARS(totals.ars)}</dd></div>
      <div className="rounded-xl border border-ink/15 bg-white p-3"><dt className="text-xs text-ink/70">Vendido en dólares</dt><dd className="text-xl font-bold tabular-nums" data-testid="total-usd">{formatUSD(totals.usd)}</dd></div>
      <div className="rounded-xl border border-ink/15 bg-white p-3"><dt className="text-xs text-ink/70">Falta cobrar (todo)</dt><dd className="text-xl font-bold tabular-nums text-vermilion">{formatARS(totals.toCollectArsEquivalent)}</dd><dd className="text-xs text-ink/70">equivalente en pesos</dd></div>
    </dl>
    <p className="mt-2 text-xs text-ink/65">Cada venta se suma en su moneda: pesos y dólares no se mezclan. Los pedidos sin importe confirmado no figuran hasta que se acuerda el importe.</p>

    {rows.length === 0 ? <p className="mt-6 text-sm text-ink/70">No hay ventas con estos filtros.</p> : <>
      <div className="mt-4 hidden overflow-hidden rounded-xl border border-ink/15 bg-white md:block">
        <table className="w-full text-sm" data-testid="tabla-ventas">
          <thead className="bg-paper-2 text-left text-xs uppercase tracking-wide text-ink/70"><tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Venta</th><th className="px-3 py-2">Cliente</th><th className="px-3 py-2">Canal</th><th className="px-3 py-2">Productos</th><th className="px-3 py-2">Cobro</th><th className="px-3 py-2 text-right">Subtotal</th></tr></thead>
          <tbody className="divide-y divide-ink/10">{rows.map((r) => <tr key={r.ref} className={rowTone(r.channel)} data-testid={`fila-venta-${r.ref}`} data-canal={r.channel}>
            <td className="whitespace-nowrap px-3 py-2.5">{ddmm(r.day)}</td>
            <td className="whitespace-nowrap px-3 py-2.5"><Link href={r.href} prefetch={false} className="font-semibold underline">{r.ref}</Link></td>
            <td className="max-w-[12rem] truncate px-3 py-2.5">{r.customer || "—"}</td>
            <td className="px-3 py-2.5"><Channel c={r.channel} /></td>
            <td className="max-w-[20rem] truncate px-3 py-2.5 text-ink/80" title={r.items}>{r.items}</td>
            <td className="px-3 py-2.5"><span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span>{r.state !== "cobrada" && <span className="ml-1 text-xs text-ink/70">falta {money(r.outstanding, r.currency)}</span>}</td>
            <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums">{money(r.subtotal, r.currency)}<span className="ml-1 text-[.65rem] font-normal text-ink/60">{r.currency}</span></td>
          </tr>)}</tbody>
        </table>
      </div>
      <ul className="mt-4 grid gap-2 md:hidden" data-testid="lista-ventas-celular">{rows.map((r) => <li key={r.ref} className={`rounded-lg border border-ink/15 bg-white p-3 ${rowTone(r.channel)}`}>
        <div className="flex items-start justify-between gap-2"><div><p className="text-xs text-ink/60">{ddmm(r.day)} · <Link href={r.href} prefetch={false} className="underline">{r.ref}</Link></p><p className="font-semibold">{r.customer || "Sin cliente"}</p></div><p className="text-right font-bold tabular-nums">{money(r.subtotal, r.currency)}<span className="block text-[.65rem] font-normal text-ink/60">{r.currency}</span></p></div>
        <p className="mt-1 truncate text-xs text-ink/70">{r.items}</p>
        <p className="mt-2 flex flex-wrap items-center gap-2"><Channel c={r.channel} /><span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${STATE[r.state].cls}`}>{STATE[r.state].label}</span>{r.state !== "cobrada" && <span className="text-xs text-ink/70">falta {money(r.outstanding, r.currency)}</span>}</p>
      </li>)}</ul>
    </>}
  </div>;
}
