import Link from "next/link";
import type { ReactNode } from "react";
import { getDb } from "@/db/client";
import { currentAccountingMonth } from "@/features/contabilidad/period";
import { businessKpis, shiftMonth } from "@/features/ventas/kpis";
import { wantedProducts } from "@/features/asistente/servicio";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

const num = (n: number, digits = 0) => n.toLocaleString("es-AR", { maximumFractionDigits: digits });
const pct = (n: number, digits = 0) => `${num(n, digits)} %`;
const count = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
const date = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-AR", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

/** `better`: true/false = mejor o peor; null = igual, o un cambio que no es ni bueno ni malo. */
type Change = { text: string; better: boolean | null };
function change(now: number | null, before: number | null, show: (n: number) => string, goodWhen: "sube" | "baja" | null = "sube"): Change | null {
  if (now === null || before === null) return null;
  const up = now > before, same = show(now) === show(before);
  return { text: same ? "igual que antes" : `${up ? "▲" : "▼"} antes ${show(before)}${!goodWhen ? "" : up === (goodWhen === "sube") ? " · mejor" : " · peor"}`, better: same || !goodWhen ? null : up === (goodWhen === "sube") };
}

function Tile({ id, title, value, delta, children, href, wide }: { id: string; title: string; value: string; delta?: Change | null; children: ReactNode; href: string; wide?: boolean }) {
  return <Link data-testid={`kpi-${id}`} href={href} prefetch={false} className={`block rounded-xl border border-ink/15 bg-white p-3 hover:border-emerald ${wide ? "col-span-2" : ""}`}>
    <h2 className="text-xs font-semibold text-ink/75">{title}</h2>
    <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2"><span className={`font-bold tracking-tight ${wide ? "text-2xl sm:text-3xl" : "text-xl sm:text-2xl"}`}>{value}</span>
      {delta && <span className={`text-xs font-semibold ${delta.better === null ? "text-ink/70" : delta.better ? "text-emerald" : "text-vermilion"}`}>{delta.text}</span>}</p>
    <div className="mt-1 text-xs text-ink/75">{children}</div>
  </Link>;
}

export default async function KpisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/kpis");
  const { month: thisMonth } = currentAccountingMonth();
  const { mes } = await searchParams;
  const month = typeof mes === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(mes) && mes <= thisMonth ? mes : thisMonth;
  const k = await businessKpis(getDb(), month);
  const wanted = (await wantedProducts(getDb(), Date.parse(`${month}-01T00:00:00-03:00`), Date.parse(`${shiftMonth(month, 1)}-01T00:00:00-03:00`))).slice(0, 5);
  const { now: s, before } = k.sales;
  const prev = k.hasPrevious ? before : null;
  const name = date(`${month}-01`, { month: "long", year: "numeric" });
  const versus = k.current ? `los mismos días de ${date(k.previous.from, { month: "long" })}` : date(k.previous.from, { month: "long" });
  const arrow = "inline-flex min-h-11 items-center rounded-lg border border-ink/20 bg-white px-3 text-sm font-semibold hover:border-emerald";
  const money = (n: number) => formatARS(n);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Cómo va el negocio</h1>
        <p className="text-sm text-ink/75"><span className="inline-block font-semibold text-ink first-letter:uppercase">{name}</span>{k.hasPrevious ? `, comparado con ${versus}` : ", sin ventas anteriores para comparar"}.</p></div>
      <nav aria-label="Cambiar de mes" className="flex gap-2">
        {month > k.firstMonth && <Link className={arrow} prefetch={false} href={`/admin/kpis?mes=${shiftMonth(month, -1)}`}>← Mes anterior</Link>}
        {!k.current && <Link className={arrow} prefetch={false} href={`/admin/kpis?mes=${shiftMonth(month, 1)}`}>Mes siguiente →</Link>}
      </nav>
    </div>
    <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
      <Tile id="ganancia" wide title="Ganancia" value={s.profit === null ? "Pendiente" : money(s.profit)} delta={change(s.profit, prev?.profit ?? null, money)} href="/admin/contabilidad">
        Facturaste {money(s.billed)} y esos productos te costaron {money(s.spent)}, con envío e impuestos{s.estimatedCost > 0 && ` (${money(s.estimatedCost)} es aproximado)`}.
        {s.pendingCost > 0 && <b className="text-vermilion"> {money(s.pendingCost)} vendidos no entran: falta el costo de compra.</b>}
      </Tile>
      <Tile id="cobrado" title="Ya cobrado de lo vendido" value={s.collectedShare === null ? "Sin ventas" : pct(s.collectedShare)} delta={change(s.collectedShare, prev?.collectedShare ?? null, pct)} href="/admin/ventas/todas">
        Faltan {money(s.billed - s.collected)}
      </Tile>
      <Tile id="mercaderia" title="Plata en mercadería, hoy" value={money(k.goods.incomingMinor)} href="/admin/productos/en-camino">
        {count(k.goods.incomingUnits, "unidad", "unidades")} en camino{k.goods.days !== null && `, compradas hace ${count(k.goods.days, "día", "días")}`}{k.goods.incomplete && ". Faltan costos"}. En la tienda: {money(k.goods.stockSaleMinor)} a precio de venta
      </Tile>
      <Tile id="entrega" title="Demora en entregar por mayor" value={k.delivery.now.average === null ? "Sin entregas" : count(Math.round(k.delivery.now.average), "día", "días")}
        delta={change(k.delivery.now.average, k.delivery.before.average, (n) => count(Math.round(n), "día", "días"), "baja")} href="/admin/pedidos?tipo=mayorista">
        {k.delivery.open > 0 ? `${num(k.delivery.open)} sin entregar; el más viejo, hace ${count(k.delivery.oldest!, "día", "días")}` : "Nada sin entregar"}
      </Tile>
      <Tile id="cliente" title="Peso de tu mayor cliente" value={s.top ? pct(s.top.share) : "Sin datos"} delta={change(s.top?.share ?? null, prev?.top?.share ?? null, pct, "baja")} href={s.top ? `/admin/clientes/${s.top.id}` : "/admin/clientes"}>
        {s.top ? `${k.sales.topName ?? "Un cliente"}: ${money(s.top.minor)}` : "Ninguna venta tiene cliente cargado"}
      </Tile>
      <Tile id="vuelven" title="Clientes que vuelven" value={s.returningShare === null ? "Sin datos" : pct(s.returningShare)} delta={change(s.returningShare, prev?.returningShare ?? null, pct)} href="/admin/clientes">
        {s.customers ? `${num(s.returning)} de ${count(s.customers, "cliente", "clientes")}` : "Ninguna venta tiene cliente cargado"}
      </Tile>
      <Tile id="visitas" title="Visitas que terminan en pedido" value={k.visits.now.share === null ? "Sin datos" : pct(k.visits.now.share, 1)} delta={change(k.visits.now.share, k.visits.before.share, (n) => pct(n, 1))} href="/admin/marketing/metricas">
        {count(k.visits.now.visits, "visita", "visitas")} → {num(k.visits.now.carts)} al carrito → {count(k.visits.now.orders, "pedido", "pedidos")}
      </Tile>
    </div>
    {wanted.length > 0 && <p className="mt-3 text-sm" data-testid="kpi-buscados">En el chat buscaron y no tenés: {wanted.map((w) => `${w.name} (${w.people})`).join(", ")}. <Link href="/admin/marketing/asistente" prefetch={false} className="font-semibold underline">Ver</Link></p>}
    <details className="mt-2 text-sm"><summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4">Cómo se calcula</summary>
      <ul className="max-w-3xl list-disc space-y-1 pl-5 pb-4 text-ink/80">
        <li>Ganancia: facturado menos lo que te costaron los productos vendidos (compra, envío e impuestos) y los gastos generales o de publicidad pagados con tarjeta.</li>
        <li>Mercadería: lo que ya pusiste en unidades propias en camino{k.goods.stockWithoutPrice > 0 && `; en la tienda hay ${count(k.goods.stockWithoutPrice, "producto", "productos")} sin precio que no suman`}. Es siempre la foto de hoy.</li>
        <li>Demora: días corridos desde que se creó el pedido hasta que lo marcaste entregado. Este período: {count(k.delivery.now.count, "entrega", "entregas")}.</li>
        <li>Clientes: solo ventas con cliente cargado. {s.withoutCustomer > 0 ? `Hay ${count(s.withoutCustomer, "venta", "ventas")} sin cliente.` : ""} «Vuelven» son los que ya te habían comprado otro día.</li>
        <li>Visitas: solo quienes aceptan las métricas{k.visits.since && `, desde el ${date(k.visits.since, { day: "numeric", month: "long" })}`}. Una persona cuenta una vez por día.</li>
      </ul></details>
  </div>;
}
