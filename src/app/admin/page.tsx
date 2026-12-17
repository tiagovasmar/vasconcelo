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
  const [attention, report, alerts] = await Promise.all([adminAttention(db), profitReport(db, period), operationalAlerts(db)]);
  const { receipt, ready, purchase, failed } = attention;
  const today = todayKey();
  const todayRows = report.rows.filter(r => r.day === today);
  const todaySales = todayRows.filter(r=>r.kind==="venta");
  const pendingCosts = report.totals.pendingCostRows;
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${month}-01T00:00:00Z`));
  const pending = [
    { icon: "wholesale", label: "Solicitud de pedido mayorista", n: null, action: "Revisar solicitudes", href: "/admin/mayoristas/solicitud-de-pedido" },
    { icon: "receipt", label: "Comprobantes por revisar", n: receipt?.n ?? 0, action: "Revisar comprobantes", href: receipt ? `/admin/pedidos/${receipt.id}#comprobantes` : "/admin/facturacion#comprobantes" },
    { icon: "delivery", label: "Pedidos listos para entregar", n: ready?.n ?? 0, action: "Ver entrega", href: ready ? `/admin/pedidos/${ready.id}#entrega` : "/admin/consultas" },
    { icon: "truck", label: "Compras por recibir", n: purchase?.n ?? 0, action: "Ver recepción", href: purchase ? `/admin/compras/${purchase.id}#recepcion` : "/admin/compras" },
    { icon: "bell", label: "Avisos fallidos", n: failed?.n ?? 0, action: "Ver avisos", href: `/admin/avisos?estado=fallido${failed ? `#aviso-${failed.id}` : ""}` },
  ];
  return (
    <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-6 sm:py-8">
      <p className="eyebrow text-emerald">Centro de operaciones</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl">Qué necesita atención</h1>
      <p className="mt-2 text-sm text-ink/75">Accesos directos para resolver los pendientes de la tienda.</p>
      <section className="mt-4 rounded-2xl bg-emerald p-4 text-white sm:p-5">
        <h2 className="font-bold">Hoy · {today.split("-").reverse().join("/")}</h2>
        <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ["Ventas de hoy",String(todaySales.length),"/admin/ventas/todas"],
            ["Importe de ventas",formatARS(todaySales.reduce((n,r)=>n+r.revenueMinor,0)),"/admin/ventas/todas"],
            ["Ganancia con costo conocido",formatARS(todayRows.reduce((n,r)=>n+(r.costPending?0:r.profitMinor??0),0)),"/admin/costos"],
            ["Sin costo este mes",String(pendingCosts),"/admin/costos"],
          ].map(([label,value,href])=><Link key={label} prefetch={false} href={href} className="flex flex-col"><b className="text-xl tabular-nums sm:text-2xl">{value}</b><span className="text-xs text-white/85">{label} ↗</span></Link>)}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-white/20 pt-3">
          {[["Presupuesto rápido","ventas/presupuesto"],["Rentabilidad","productos/rentabilidad"],["Control físico","productos/control"],["Métricas","marketing/metricas"],["Historias y collages","marketing/historias"]].map(([title,url])=><Link prefetch={false} key={url} href={"/admin/"+url} className="rounded-lg bg-white px-3 py-3 text-sm font-semibold text-emerald">{title}</Link>)}
        </div>
      </section>
      {alerts.length > 0 && <section className="mt-5 grid gap-2" aria-labelledby="h-colgado" data-testid="avisos-pendientes">
        <h2 id="h-colgado" className="text-sm font-bold uppercase tracking-wide text-ink/70">Se está quedando colgado</h2>
        {alerts.map((a) => <article key={a.id} data-testid={`aviso-${a.id}`} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 sm:p-4 ${a.tone === "alerta" ? "border-vermilion/40 bg-vermilion/5" : "border-gold bg-gold/15"}`}>
          <div className="min-w-0 flex-1"><p className="font-semibold"><span className="mr-2 inline-grid min-w-7 place-items-center rounded-full bg-ink px-2 text-sm text-paper tabular-nums">{a.n}</span>{a.title}</p><p className="mt-1 text-sm text-ink/75">{a.detail}</p></div>
          <Link href={a.href} prefetch={false} className="inline-flex min-h-11 items-center rounded-lg bg-ink px-4 text-sm font-semibold text-paper hover:bg-emerald">{a.action} →</Link>
        </article>)}
      </section>}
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
      <section className="mt-4 rounded-lg border border-ink/15 bg-white p-3 sm:p-4">
        <h2 className="mb-3 text-sm font-bold first-letter:uppercase">{monthLabel}</h2>
        <AdminAccountingSummary report={report} />
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/admin/contabilidad" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">Ver contabilidad</Link>
          <Link href="/admin/productos" prefetch={false} className="inline-flex min-h-11 items-center rounded-md border border-ink/20 px-3 text-sm font-semibold hover:border-emerald">Editar precios y stock</Link>
        </div>
      </section>
    </div>
  );
}
