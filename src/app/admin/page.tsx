import { Suspense } from "react";
import { profitProducts } from "@/features/costos/profit";
import { profitView, profitGoal } from "@/features/costos/sheet-views";
import { DispatchDates } from "@/components/dispatch-dates";
import { dispatchDates } from "@/features/importaciones/dispatch-eta";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { localDay } from "@/features/metricas/model";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrivalCounts } from "@/components/arrival-count";
import { pendingCounts } from "@/features/importaciones/ingreso-stock";
import { AdminMonthPicker } from "@/components/admin-month-picker";
import { getDb } from "@/db/client";
import { adminAttention } from "@/features/admin/attention";
import { AdminUnboughtOrders } from "@/components/admin-unbought-orders";
import { operationalAlerts, unboughtOrders } from "@/features/admin/pendientes";
import { currentAccountingMonth, monthPeriod, monthsSince } from "@/features/contabilidad/period";
import { profitReport } from "@/features/costos/service";
import { GeneralProfitNote } from "@/components/admin-accounting-summary";
import { generalProfit, otherCardExpenses, productUnitCosts } from "@/features/contabilidad/ganancia";
import { salesListing } from "@/features/ventas/listado";
import { topProducts } from "@/features/ventas/mas-vendidos";
import { TopProducts } from "@/components/top-products";
import { requireAdmin } from "@/server/admin";
import { AdminIcon, type AdminIconName } from "@/components/admin-icon";
import { adminHref, adminSections } from "@/features/admin/navigation";

export const dynamic = "force-dynamic";

function todayKey() {
  return localDay(Date.now());
}

async function LossAlert() {
  const {rows} = await profitProducts(getDb());
  const losses = profitView(rows, {q:"",mode:"perdida",...profitGoal("57","0")}).filter(r => (r.stock ?? 0)>0 && !r.incoming);
  if (!losses.length) return null;
  const confirmed = losses.filter(r => r.confirmed).length;
  return <Link href="/admin/productos/costos?ver=perdida" prefetch={false} className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
    <span><strong>Riesgo de pérdida en stock · {losses.length}</strong> · {confirmed} con costo completo · {losses.length-confirmed} por verificar<br/>{losses[0].title} · {formatUSD(-losses[0].profit!.usd!)} de pérdida por unidad</span>
    <strong className="underline">Revisar márgenes →</strong>
  </Link>;
}

export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const legacy = new URLSearchParams();
  for (const key of ["q", "estado", "idioma", "formato", "coleccion"]) {
    if (typeof params[key] === "string") legacy.set(key, params[key]);
  }
  if (legacy.size) redirect(`/admin/productos?${legacy}`);
  await requireAdmin("/admin");
  const db = getDb();
  const { month: currentMonth } = currentAccountingMonth();
  const history = await profitReport(db);
  const months = monthsSince(history.rows.reduce<string | undefined>((min, r) => !min || r.day < min ? r.day : min, undefined), currentMonth);
  const month = typeof params.mes === "string" && months.includes(params.mes) ? params.mes : currentMonth;
  const isCurrent = month === currentMonth, period = monthPeriod(month);
  const today = todayKey();
  const [dates, counts, attention, report, alerts, unbought, unitCosts, otherSpent, top, { toCollect, totals: owed }] = await Promise.all([dispatchDates(db), pendingCounts(db), adminAttention(db), profitReport(db, period), operationalAlerts(db), unboughtOrders(db), productUnitCosts(db), otherCardExpenses(db, period), topProducts(db, history, today), salesListing(db, {}, {}, history)]);
  const gain = generalProfit(report.rows, unitCosts, otherSpent);
  const { receipt, ready, purchase, failed } = attention;
  const todayRows = history.rows.filter(r => r.day === today);
  // Ventas y pedidos por mayor, igual que la ganancia. «Hoy» no depende del mes elegido.
  const todaySales = todayRows.filter(r=>r.kind==="venta"||r.kind==="pedido");
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));
  const total = todaySales.reduce((sum,r)=>sum+r.revenueMinor,0);
  const sales = report.rows.filter(r=>r.kind==="venta"||r.kind==="pedido");
  const amountOf = (from: number, to: number) => sales.filter(r => { const d = Number(r.day.slice(-2)); return d >= from && d <= to; }).reduce((sum,r)=>sum+r.revenueMinor,0);
  // Mes actual: los últimos 7 días. Meses anteriores: por semana, para que entre el mes entero.
  const last = Number(period.to.slice(-2)), now = Number(today.slice(-2));
  const bars = isCurrent ? Array.from({length: Math.min(7,now)}, (_,i)=>now-Math.min(7,now)+1+i).map(d=>({label:String(d), title:`Día ${d}`, amount:amountOf(d,d)}))
    : [1,8,15,22,29].filter(d=>d<=last).map(d=>{ const to = Math.min(d+6,last); return {label:`${d}`, title:d===to?`Día ${d}`:`Del ${d} al ${to}`, amount:amountOf(d,to)}; });
  const peak = Math.max(1,...bars.map(d=>d.amount));
  const pending = [
    { icon: "wholesale", label: "Solicitud de pedido mayorista", n: null, action: "Revisar solicitudes", href: "/admin/mayoristas/solicitud-de-pedido" },
    { icon: "receipt", label: "Comprobantes por revisar", n: receipt?.n ?? 0, action: "Revisar comprobantes", href: receipt ? `/admin/pedidos/${receipt.id}#comprobantes` : "/admin/facturacion#comprobantes" },
    { icon: "delivery", label: "Pedidos listos para entregar", n: ready?.n ?? 0, action: "Ver entrega", href: ready ? `/admin/pedidos/${ready.id}#entrega` : "/admin/consultas" },
    { icon: "truck", label: "Compras por recibir", n: purchase?.n ?? 0, action: "Ver recepción", href: purchase ? `/admin/compras/${purchase.id}#recepcion` : "/admin/compras" },
    { icon: "bell", label: "Avisos fallidos", n: failed?.n ?? 0, action: "Ver avisos", href: `/admin/avisos?estado=fallido${failed ? `#aviso-${failed.id}` : ""}` },
  ];
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div><p className="text-xs font-semibold first-letter:uppercase text-emerald">{new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(today+"T12:00:00Z"))}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Mi tienda</h1></div>
        <div className="max-sm:order-last max-sm:w-full sm:ml-auto"><AdminMonthPicker month={month} months={months} path="/admin" /></div>
        <Link href="/admin/ventas" prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald px-3 text-sm font-bold text-white shadow-sm hover:bg-ink sm:px-5"><span aria-hidden className="text-xl">+</span>Registrar venta</Link>
      </div>
      <Suspense fallback={null}><LossAlert /></Suspense>
      <ArrivalCounts dispatches={counts} />
      <DispatchDates rows={dates} today={today}/>
      <section aria-label="Resumen de ventas" className="mt-4 grid gap-3 md:grid-cols-[1.1fr_1fr]">
        <Link href={`/admin/ventas/todas?mes=${month}`} prefetch={false} className="flex items-end justify-between gap-4 rounded-xl bg-gradient-to-br from-emerald to-[#062e26] p-5 text-white sm:p-6">
          <div className="my-auto">
            <h2 className="text-sm font-semibold text-[#edd397]">Ventas de {monthLabel.split(" ")[0]} ↗</h2>
            <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums lg:text-3xl">{formatARS(report.totals.billedMinor)}</p>
            <p className="mt-1 text-xs text-white/80">{sales.length} {sales.length===1?"venta o pedido":"ventas y pedidos"} · Por menor y por mayor{!isCurrent && " · Barras por semana"}</p>
          </div>
          <div className="my-auto flex w-[38%] max-w-48 justify-end gap-1 sm:gap-2" aria-label={isCurrent?"Importe por día":"Importe por semana"}>
            {bars.map(d=><div key={d.label} title={d.title+" · "+formatARS(d.amount)} className="flex min-w-0 flex-1 flex-col items-center gap-1 whitespace-nowrap text-[10px] text-white/80">
              <span className="flex h-16 w-full max-w-4 items-end rounded-sm bg-white/10"><span className="w-full rounded-sm bg-[#e2c37e]" style={{height:100*d.amount/peak+"%"}}/></span>
              {d.label}<span className="sr-only">{formatARS(d.amount)}</span>
            </div>)}
          </div>
        </Link>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10 tabular-nums" data-testid="inicio-resumen">
          <Link prefetch={false} href="/admin/ventas/todas" className="bg-white px-3 py-2.5 hover:bg-[#f1f8f5] sm:px-4">
            <span className="block text-xs text-ink/70">Vendido hoy</span><b className="block text-lg tracking-tight text-emerald">{formatARS(total)}</b>
            <span className="block text-xs text-ink/70">{todaySales.length} {todaySales.length===1?"venta":"ventas"}</span>
          </Link>
          <Link prefetch={false} href="/admin/ventas/todas?mes=todo&cobro=pendientes" className="bg-white px-3 py-2.5 hover:bg-[#f1f8f5] sm:px-4" data-testid="inicio-falta-cobrar">
            <span className="block text-xs text-ink/70">Falta cobrar (todos los meses)</span><b className={`block text-lg tracking-tight ${toCollect.length?"text-vermilion":"text-emerald"}`}>{formatARS(owed.toCollectArsEquivalent)}</b>
            <span className="block text-xs text-ink/70">{toCollect.length ? `${toCollect.length} ${toCollect.length===1?"venta":"ventas"}${owed.toCollectUsd>0?` · incluye ${formatUSD(owed.toCollectUsd)}`:""}` : "Nada pendiente"}</span>
          </Link>
          <div className="col-span-2 bg-white px-3 py-2.5 sm:px-4" data-testid="inicio-ganancia">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
              <p><span className="block text-xs text-ink/70">Ganancia de {monthLabel.split(" ")[0]}</span><b className="text-xl tracking-tight text-emerald">{gain.profitMinor === null ? "Pendiente" : formatARS(gain.profitMinor)}</b></p>
              <dl className="grid grid-cols-[auto_auto] gap-x-4 text-xs [&>dd]:text-right [&>dd]:font-semibold">
                <dt>Vendido</dt><dd>{formatARS(report.totals.billedMinor)}</dd>
                <dt><Link prefetch={false} href="/admin/productos/costos" className="underline underline-offset-2">Costo de lo vendido</Link></dt><dd>− {formatARS(gain.costMinor)}</dd>
                {gain.otherMinor>0&&<><dt>Otros gastos de tarjeta</dt><dd>− {formatARS(gain.otherMinor)}</dd></>}
                {gain.pendingMinor>0&&<><dt>Vendido sin costo cargado</dt><dd>− {formatARS(gain.pendingMinor)}</dd></>}
              </dl>
            </div>
            <p className="mt-1 text-xs text-ink/70">De lo vendido {isCurrent ? "este mes" : "ese mes"}, cobraste <b className="text-emerald">{formatARS(report.totals.collectedMinor)}</b> y te falta cobrar <b className={report.totals.outstandingMinor>0?"text-vermilion":"text-emerald"}>{formatARS(report.totals.outstandingMinor)}</b>.</p>
            <GeneralProfitNote general={gain} />
          </div>
        </div>
      </section>
      <nav aria-label="Accesos rápidos" className="mt-3 flex flex-wrap gap-2">
        {[["Presupuesto rápido","ventas/presupuesto","receipt"],["Costos y rentabilidad","productos/costos","accounting"],["Métricas","marketing/metricas","operations"],["Historias y collages","marketing/historias","promotions"]].map(([title,url,icon])=><Link prefetch={false} key={url} href={"/admin/"+url} className="inline-flex min-h-11 grow items-center justify-center gap-2 rounded-lg border border-emerald/15 bg-white px-2 text-xs font-semibold text-emerald hover:border-emerald sm:text-sm"><AdminIcon name={icon as AdminIconName}/>{title}</Link>)}
      </nav>
      <section className="mt-5 grid gap-2" aria-labelledby="h-colgado" data-testid="avisos-pendientes">
        <h2 id="h-colgado" className="text-lg font-bold tracking-tight">Qué necesita atención</h2>
        <AdminUnboughtOrders orders={unbought} />
        {alerts.map((a) => <article key={a.id} data-testid={`aviso-${a.id}`} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 bg-white p-3 sm:p-4 ${a.tone === "alerta" ? "border-vermilion/70" : "border-gold"}`}>
          <div className="min-w-0 flex-1"><p className="font-semibold"><span className="mr-2 inline-grid min-w-7 place-items-center rounded-full bg-ink px-2 text-sm text-paper tabular-nums">{a.n}</span>{a.title}</p><p className="mt-1 text-sm text-ink/75">{a.detail}</p></div>
          <Link href={a.href} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-emerald/10 px-4 text-sm font-semibold text-emerald hover:bg-emerald hover:text-white">{a.action} →</Link>
        </article>)}
      </section>
      <TopProducts rows={top} />
      {/* En la compu ya están en el menú de la izquierda. */}
      <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:hidden" aria-label="Secciones del administrador">
        {adminSections.filter((section) => section.label !== "Inicio").map((section) => <Link key={section.label} href={adminHref(section.links[0][0])} prefetch={false} className="rounded-xl border border-ink/15 bg-white p-4 hover:border-emerald/50"><span className="flex items-center gap-2 font-semibold text-emerald"><AdminIcon name={section.icon} />{section.label}</span><p className="mt-2 text-sm text-ink/75">{section.description}</p></Link>)}
      </section>
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
        {pending.map((item) => (
          <article key={item.label} className="flex min-w-0 flex-col rounded-xl border border-ink/15 bg-white p-3 transition-colors hover:border-emerald/40 sm:p-4">
            <Link href={item.href} prefetch={false} className="group grid flex-1 content-start gap-2 rounded-sm text-left hover:text-emerald">
              <span className="flex items-center justify-between gap-2"><span className="grid h-9 w-9 place-items-center rounded-lg bg-emerald/10 text-emerald"><AdminIcon name={item.icon as AdminIconName} /></span>{item.n !== null && <strong className="text-3xl font-bold leading-none tabular-nums sm:text-4xl">{item.n}</strong>}</span>
              <span className="text-sm font-semibold">{item.label}</span>
              <span className="text-xs text-ink/75 group-hover:underline">{item.n === 0 ? "Ver sección" : item.action} ↗</span>
            </Link>
            {(item.n ?? 0) > 1 && item.label === "Comprobantes por revisar" && <Link href="/admin/facturacion#comprobantes" prefetch={false} className="mt-2 text-xs underline">Ver todos</Link>}
            {(item.n ?? 0) > 1 && item.label === "Compras por recibir" && <Link href="/admin/compras?recepcion=pendiente" prefetch={false} className="mt-2 text-xs underline">Ver todas</Link>}
          </article>
        ))}
      </div>
    </div>
  );
}
