import { formatARS } from "@/lib/format";
import { localDay } from "@/features/metricas/model";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminAccountingSummary } from "@/components/admin-accounting-summary";
import { getDb } from "@/db/client";
import { adminAttention } from "@/features/admin/attention";
import { operationalAlerts } from "@/features/admin/pendientes";
import { currentAccountingMonth } from "@/features/contabilidad/period";
import { profitReport } from "@/features/costos/service";
import { cashSpending } from "@/features/contabilidad/ganancia";
import { topProducts } from "@/features/ventas/mas-vendidos";
import { TopProducts } from "@/components/top-products";
import { requireAdmin } from "@/server/admin";
import { AdminIcon, type AdminIconName } from "@/components/admin-icon";
import { adminHref, adminSections } from "@/features/admin/navigation";

export const dynamic = "force-dynamic";

function todayKey() {
  return localDay(Date.now());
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
  const { month, period } = currentAccountingMonth();
  const [attention, report, alerts, spending, history] = await Promise.all([adminAttention(db), profitReport(db, period), operationalAlerts(db), cashSpending(db, period), profitReport(db)]);
  const { receipt, ready, purchase, failed } = attention;
  const today = todayKey();
  const todayRows = report.rows.filter(r => r.day === today);
  // Ventas y pedidos por mayor, igual que la ganancia de abajo.
  const todaySales = todayRows.filter(r=>r.kind==="venta"||r.kind==="pedido");
  const top = await topProducts(db, history, today);
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));
  const total = todaySales.reduce((sum,r)=>sum+r.revenueMinor,0);
  const sales = report.rows.filter(r=>r.kind==="venta"||r.kind==="pedido");
  const days = Array.from({length: Math.min(7,Number(today.slice(-2)))}, (_,i)=>Number(today.slice(-2))-i).reverse().map(day=>{
    const key = month+"-"+String(day).padStart(2,"0");
    return {day, amount:sales.filter(r=>r.day===key).reduce((sum,r)=>sum+r.revenueMinor,0)};
  });
  const peak = Math.max(1,...days.map(d=>d.amount));
  const pending = [
    { icon: "wholesale", label: "Solicitud de pedido mayorista", n: null, action: "Revisar solicitudes", href: "/admin/mayoristas/solicitud-de-pedido" },
    { icon: "receipt", label: "Comprobantes por revisar", n: receipt?.n ?? 0, action: "Revisar comprobantes", href: receipt ? `/admin/pedidos/${receipt.id}#comprobantes` : "/admin/facturacion#comprobantes" },
    { icon: "delivery", label: "Pedidos listos para entregar", n: ready?.n ?? 0, action: "Ver entrega", href: ready ? `/admin/pedidos/${ready.id}#entrega` : "/admin/consultas" },
    { icon: "truck", label: "Compras por recibir", n: purchase?.n ?? 0, action: "Ver recepción", href: purchase ? `/admin/compras/${purchase.id}#recepcion` : "/admin/compras" },
    { icon: "bell", label: "Avisos fallidos", n: failed?.n ?? 0, action: "Ver avisos", href: `/admin/avisos?estado=fallido${failed ? `#aviso-${failed.id}` : ""}` },
  ];
  return (
    <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center justify-between gap-2">
        <div><p className="text-xs font-semibold first-letter:uppercase text-emerald">{new Intl.DateTimeFormat("es-AR",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}).format(new Date(today+"T12:00:00Z"))}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Mi tienda</h1></div>
        <Link href="/admin/ventas" prefetch={false} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-emerald px-3 text-sm font-bold text-white shadow-sm hover:bg-ink sm:px-5"><span aria-hidden className="text-xl">+</span>Registrar venta</Link>
      </div>
      <section aria-label="Resumen de ventas" className="mt-4 grid gap-3 md:grid-cols-[1.1fr_1fr]">
        <Link href="/admin/ventas/todas" prefetch={false} className="flex items-end justify-between gap-4 rounded-xl bg-gradient-to-br from-emerald to-[#062e26] p-5 text-white sm:p-6">
          <div className="my-auto">
            <h2 className="text-sm font-semibold text-[#edd397]">Ventas de {monthLabel.split(" ")[0]} ↗</h2>
            <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums lg:text-3xl">{formatARS(report.totals.billedMinor)}</p>
            <p className="mt-1 text-xs text-white/80">{sales.length} {sales.length===1?"venta o pedido":"ventas y pedidos"} · Por menor y por mayor</p>
          </div>
          <div className="my-auto flex w-[38%] max-w-48 justify-end gap-1 sm:gap-2" aria-label="Importe por día">
            {days.map(d=><div key={d.day} title={"Día "+d.day+" · "+formatARS(d.amount)} className="flex min-w-0 flex-1 flex-col items-center gap-1 text-[10px] text-white/80">
              <span className="flex h-16 w-full max-w-4 items-end rounded-sm bg-white/10"><span className="w-full rounded-sm bg-[#e2c37e]" style={{height:100*d.amount/peak+"%"}}/></span>
              {d.day}<span className="sr-only">{formatARS(d.amount)}</span>
            </div>)}
          </div>
        </Link>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink/10 bg-ink/10">
          {[
            ["Vendido hoy",formatARS(total),"/admin/ventas/todas"],
            ["Ventas de hoy",String(todaySales.length),"/admin/ventas/todas"],
            ["Gastos del mes",formatARS(spending.totalMinor),"/admin/contabilidad/movimientos"],
            ["Ganancia del mes",formatARS(report.totals.billedMinor-spending.totalMinor),"#ganancia"],
          ].map(([label,value,href])=><Link key={label} prefetch={false} href={href} className="flex flex-col justify-center bg-white px-3 py-2.5 hover:bg-[#f1f8f5] sm:px-4"><span className="text-xs text-ink/70">{label}</span><b className="text-lg tracking-tight text-emerald tabular-nums">{value}</b></Link>)}
        </div>
      </section>
      <nav aria-label="Accesos rápidos" className="mt-3 flex flex-wrap gap-2">
        {[["Control físico","productos/control","products"],["Presupuesto rápido","ventas/presupuesto","receipt"],["Rentabilidad","productos/rentabilidad","accounting"],["Métricas","marketing/metricas","operations"],["Historias y collages","marketing/historias","promotions"]].map(([title,url,icon])=><Link prefetch={false} key={url} href={"/admin/"+url} className="inline-flex min-h-11 grow items-center justify-center gap-2 rounded-lg border border-emerald/15 bg-white px-2 text-xs font-semibold text-emerald hover:border-emerald sm:text-sm"><AdminIcon name={icon as AdminIconName}/>{title}</Link>)}
      </nav>
      <section className="mt-5 grid gap-2" aria-labelledby="h-colgado" data-testid="avisos-pendientes">
        <h2 id="h-colgado" className="text-lg font-bold tracking-tight">Qué necesita atención</h2>
        {!alerts.length && <p className="text-sm text-emerald">Sin avisos prioritarios.</p>}
        {alerts.map((a) => <article key={a.id} data-testid={`aviso-${a.id}`} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-l-4 bg-white p-3 sm:p-4 ${a.tone === "alerta" ? "border-vermilion/70" : "border-gold"}`}>
          <div className="min-w-0 flex-1"><p className="font-semibold"><span className="mr-2 inline-grid min-w-7 place-items-center rounded-full bg-ink px-2 text-sm text-paper tabular-nums">{a.n}</span>{a.title}</p><p className="mt-1 text-sm text-ink/75">{a.detail}</p></div>
          <Link href={a.href} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-emerald/10 px-4 text-sm font-semibold text-emerald hover:bg-emerald hover:text-white">{a.action} →</Link>
        </article>)}
      </section>
      <TopProducts rows={top} />
      <section id="ganancia" className="mt-5 scroll-mt-4 rounded-lg border border-ink/15 bg-white p-3 sm:p-4">
        <h2 className="mb-3 text-base font-bold">Ganancia de {monthLabel}</h2>
        <AdminAccountingSummary report={report} spending={spending} />
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/contabilidad" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">Ver contabilidad</Link>
          <Link href="/admin/contabilidad/movimientos#registrar" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">+ Agregar gasto extra</Link>
          <Link href="/admin/contabilidad/tarjetas" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">Ver tarjeta</Link>
          <Link href="/admin/productos" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">Editar precios y stock</Link>
        </div>
      </section>
      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Secciones del administrador">
        {adminSections.filter((section) => section.label !== "Inicio").map((section) => <Link key={section.label} href={adminHref(section.links[0][0])} prefetch={false} className="rounded-xl border border-ink/15 bg-white p-4 hover:border-emerald/50"><span className="flex items-center gap-2 font-semibold text-emerald"><AdminIcon name={section.icon} />{section.label}</span><p className="mt-2 text-sm text-ink/75">{section.description}</p></Link>)}
      </section>
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-3">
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
