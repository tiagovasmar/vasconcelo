import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { metricsReport } from "@/features/metricas/report";
import { MetricsTable } from "./table";

export const dynamic = "force-dynamic";
export default async function Metrics({ searchParams }: { searchParams: Promise<{dias?:string}> }) {
  await requireAdmin("/admin/marketing/metricas");
  const { total, rows, trend, days, sources } = await metricsReport(getDb(),Number((await searchParams).dias));
  const peak = Math.max(1,...trend.map(r=>r.clicks));
  const top = [...rows].sort((a,b)=>b.clicks-a.clicks)[0];
  const cards = [["Visitas diarias sumadas",total.visitors],["Clics en productos",total.clicks],["Abrieron fichas",total.viewers],["Agregaron al carrito",total.carts],["Llegaron al carrito",total.checkouts],["Enviaron pedido o consulta",total.submitted]] as const;
  return <main className="mx-auto max-w-[1680px] space-y-5 px-4 py-6 sm:px-7">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="eyebrow text-emerald">Marketing y contenido</p><h1 className="text-3xl font-bold">Métricas de la tienda</h1></div>
      <div className="flex gap-1">{[1,7,30,90].map(n=><a key={n} href={"?dias="+n} className={"rounded-lg px-3 py-3 text-sm font-semibold "+(days===n?"bg-emerald text-white":"bg-white")}>{n===1?"Hoy":n+" días"}</a>)}</div>
    </div>
    {process.env.ENTORNO_DESCARTABLE === "1" && <p className="rounded-lg bg-gold/20 p-2 text-sm">Demostración con datos ficticios</p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{cards.map(([label,value])=><div key={label} className="rounded-xl border border-ink/10 bg-white p-4"><div className="text-3xl font-bold tabular-nums text-emerald">{value.toLocaleString("es-AR")}</div><div className="mt-1 text-sm">{label}</div></div>)}</div>
    <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
      <section className="min-w-0 rounded-2xl bg-emerald p-5 text-white">
        <h2 className="font-semibold">Clics por día</h2>
        <p className="mt-1 truncate text-sm text-white/85">{top?.clicks ? "Más clics · "+top.title+" ("+top.clicks+")" : "Todavía no hay clics registrados."}</p>
        <div className="mt-4 flex h-28 items-end gap-0.5">{trend.map(d=><div key={d.day} title={d.day+" · "+d.clicks+" clics · "+d.visits+" visitas · "+d.carts+" carritos"} className="flex h-full min-w-0 flex-1 items-end justify-center"><div className="w-full max-w-16 rounded-t bg-gold text-center text-xs font-semibold text-ink" style={{height: Math.max(2,100*d.clicks/peak)+"%"}}>{days<=7&&d.clicks>0?d.clicks:""}</div></div>)}</div>
        <div className="mt-2 flex justify-between text-xs">{(days<=7?trend:[trend[0],trend[days-1]]).map(d=><span className="flex-1 text-center" key={d.day}>{d.day.slice(5).split("-").reverse().join("/")}</span>)}</div>
      </section>
      <section className="rounded-2xl bg-white p-5"><h2 className="font-semibold">Dónde hicieron clic</h2>
        {!sources.length && <p className="my-3 text-sm">Sin actividad en este período.</p>}
        {sources.map(s=><div key={s.name} className="mt-2 flex justify-between text-sm"><span className="capitalize">{s.name}</span><b>{s.clicks}</b></div>)}
        <p className="mt-4 border-t border-ink/10 pt-3 text-sm"><b>{total.pending}</b> agregaron productos sin enviar un pedido o consulta ese mismo día.</p>
      </section>
    </div>
    <p className="text-xs text-ink/75">Actividad web de quienes aceptaron la medición. Cada navegador cuenta una vez por día en cada etapa, excepto clics, vistas, apariciones y acciones repetidas. Un mismo visitante puede volver otro día. Horario de Buenos Aires.</p>
    <MetricsTable rows={rows}/>
  </main>;
}
