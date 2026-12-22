import Link from "next/link";
import { AdminSaleForm, type SaleProduct } from "@/components/admin-sale-form";
import { AdminSalesList } from "@/components/admin-sales-list";
import { catalog } from "@/content/catalog";
import { getDb } from "@/db/client";
import { getLowStock, isLowStock } from "@/features/admin/settings";
import { adminProducts } from "@/features/catalog/overrides";
import { currentRate } from "@/features/fx/service";
import { listSales } from "@/features/sales/service";
import { currentAccountingMonth, parseAccountingPeriod } from "@/features/contabilidad/period";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export default async function Ventas({ searchParams }: { searchParams: Promise<{ mes?: string | string[]; desde?: string | string[]; hasta?: string | string[] }> }) {
  await requireAdmin("/admin/ventas");
  const db = getDb(); const { mes, desde, hasta } = await searchParams;
  const { month: currentMonth } = currentAccountingMonth();
  const selectedMonth = mes ?? (desde || hasta ? undefined : currentMonth);
  const monthStart = typeof selectedMonth === "string" ? `${selectedMonth}-01` : undefined;
  const monthDate = monthStart && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(monthStart)
    ? new Date(`${monthStart}T00:00:00Z`)
    : undefined;
  monthDate?.setUTCMonth(monthDate.getUTCMonth() + 1, 0);
  const monthEnd = monthDate?.toISOString().slice(0, 10);
  const { period, error } = selectedMonth === "todo"
    ? parseAccountingPeriod(undefined, undefined)
    : selectedMonth !== undefined
      ? parseAccountingPeriod(monthStart ?? "inválido", monthEnd)
      : parseAccountingPeriod(desde, hasta);
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
  const months = Array.from({ length: 24 }, (_, index) => {
    const date = new Date(`${currentMonth}-01T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() - index);
    return date.toISOString().slice(0, 7);
  });
  if (typeof selectedMonth === "string" && monthEnd && !months.includes(selectedMonth)) months.push(selectedMonth);
  const filtered = Boolean(period.from || period.to);
  const [fx, low, sales, scheduled] = await Promise.all([currentRate(db), getLowStock(db), listSales(db, 30, period), listSales(db, 500, undefined, true)]);
  const products: SaleProduct[] = (await adminProducts(db, catalog.products, fx))
    .filter((a) => !catalog.products.find((x) => x.id === a.product.id)?.retired)
    .map((a) => ({ id: a.product.id, sku: a.product.sku, title: a.product.title, language: a.product.language, stock: a.product.stockQuantity, priceMinor: a.product.priceMinor, low: isLowStock(a.product.stockQuantity, Boolean(a.product.orderOnly), low.threshold), orderOnly: Boolean(a.product.orderOnly), packSize: a.product.packSize ?? null }));
  return <div className="mx-auto max-w-[1240px] px-4 py-3 sm:px-8 sm:py-8">
    <p className="hidden sm:block eyebrow text-emerald">Ventas</p><h1 className="hidden sm:block mt-2 text-2xl font-semibold sm:text-3xl">Registrar y gestionar ventas</h1>
    <p className="mt-2 hidden sm:block text-sm text-ink/75">Registrá ventas en pesos o USD, seleccioná el cliente o agendá una entrega. Los importes se reflejan en Facturación cuando corresponde.</p>

    <div className="my-2 flex flex-wrap gap-3 text-sm font-bold text-emerald"><Link className="rounded-lg border px-3 py-3" href="/admin/ventas/unidades">Unidades vendidas por producto →</Link><a className="py-3 underline" href="#entregas">Reservas ({scheduled.length})</a></div>
    <div className="hidden sm:block"><nav className="mt-4 flex flex-wrap gap-4 text-sm" aria-label="Gestión de ventas"><Link href="/admin/ventas/presupuesto" className="font-bold underline">Presupuesto rápido</Link><a href="#registrar-title" className="underline">Registrar venta</a><a href="#entregas" className="underline">Entregas agendadas</a><Link href="/admin/facturacion" className="underline">Ver facturación y cobros</Link></nav></div>
      <div className="mt-1 sm:mt-6 grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:items-start">
        <section aria-labelledby="registrar-title" className="min-w-0">
          <h2 id="registrar-title" className="sr-only sm:not-sr-only text-lg font-semibold">Registrar venta</h2>
          <div className="sm:mt-3"><AdminSaleForm products={products} defaultRate10k={fx.rate10k} /></div>
    <details className="mt-5 text-sm sm:hidden"><summary className="py-1">Presupuesto, entregas y cobros</summary><nav className="mt-4 flex flex-wrap gap-4 text-sm" aria-label="Gestión de ventas"><Link href="/admin/ventas/presupuesto" className="font-bold underline">Presupuesto rápido</Link><a href="#registrar-title" className="underline">Registrar venta</a><a href="#entregas" className="underline">Entregas agendadas</a><Link href="/admin/facturacion" className="underline">Ver facturación y cobros</Link></nav></details>
        </section>
        <section aria-labelledby="ultimas-title" className="min-w-0">
          <h2 id="ultimas-title" className="text-lg font-semibold">{filtered ? "Ventas del período" : "Últimas ventas"}</h2>
    <form action="/admin/ventas#ultimas-title" className="mt-4 flex flex-wrap items-end gap-3" aria-label="Filtrar ventas por mes"><label className="grid gap-1 text-sm font-semibold">Mes<select name="mes" defaultValue={selectedMonth === "todo" ? "todo" : months.includes(String(selectedMonth)) ? String(selectedMonth) : currentMonth} className="min-h-11 rounded border border-ink/30 bg-white px-3"><option value="todo">Todo el historial</option>{months.map((month) => <option key={month} value={month}>{monthLabel.format(new Date(`${month}-01T00:00:00Z`))}</option>)}</select></label><button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver mes</button></form>
    <form action="/admin/ventas#ultimas-title" className="mt-3 flex flex-wrap items-end gap-3" aria-label="Filtrar ventas por fecha"><label className="grid gap-1 text-sm">Desde<input type="date" name="desde" defaultValue={period.from} className="min-h-11 rounded border border-ink/30 bg-white px-3" /></label><label className="grid gap-1 text-sm">Hasta<input type="date" name="hasta" defaultValue={period.to} className="min-h-11 rounded border border-ink/30 bg-white px-3" /></label><button className="min-h-11 rounded bg-ink px-4 font-semibold text-white">Ver período</button></form>
    {error && <p role="alert" className="mt-2 text-vermilion">{error} Se muestra el historial completo.</p>}
          <p className="mt-1 text-xs text-ink/65">Las ventas concretadas no se editan ni se borran. Si te equivocaste, anulala: devuelve el stock y queda constancia.</p>
          <div className="mt-3">{filtered && sales.length === 0 ? <p className="text-sm text-ink/70">No hay ventas en este período.</p> : <AdminSalesList sales={sales} />}</div>
        </section>
      </div>
      <section id="entregas" className="mt-10 border-t border-ink/20 pt-6" aria-labelledby="entregas-title">
        <h2 id="entregas-title" className="mb-3 text-lg font-semibold">Entregas agendadas</h2>
        {scheduled.length ? <AdminSalesList sales={scheduled} products={products} /> : <p className="text-sm text-ink/70">No hay entregas pendientes.</p>}
      </section>
  </div>;
}
