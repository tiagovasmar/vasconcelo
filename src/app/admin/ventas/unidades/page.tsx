import Link from "next/link";
import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { currentAccountingMonth } from "@/features/contabilidad/period";
import { soldUnits } from "@/features/sales/service";

export default async function Units({searchParams}:{searchParams:Promise<{mes?:string;q?:string}>}) {
  await requireAdmin("/admin/ventas/unidades");
  const {mes,q} = await searchParams;
  const month = typeof mes==="string" && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(mes) ? mes : currentAccountingMonth().month;
  const from = month+"-01";
  const end = new Date(from+"T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const search = typeof q==="string" ? q.trim().toLowerCase() : "";
  const rows = (await soldUnits(getDb(),{from,to:end.toISOString().slice(0,10)})).filter(r=>(r.title+" "+r.sku).toLowerCase().includes(search));
  const label = new Intl.DateTimeFormat("es-AR",{month:"short",year:"numeric",timeZone:"UTC"}).format(end);
  return <section className="mx-auto max-w-5xl p-4 sm:p-8">
    <Link href="/admin/ventas" className="underline">← Ventas</Link>
    <h1 className="my-4 text-2xl font-bold">Unidades vendidas por producto</h1>
    <p className="text-sm">Ventas concretadas según la fecha de venta. Excluye reservas y anulaciones. Cada pack vendido cuenta como una unidad.</p>
    <form className="my-5 flex flex-wrap items-end gap-2">
      <label>Mes<input type="month" name="mes" defaultValue={month} className="block min-h-11 rounded-lg border bg-white px-2"/></label>
      <label className="grow">Producto o SKU<input type="search" name="q" defaultValue={search} className="block min-h-11 w-full rounded-lg border bg-white px-2"/></label>
      <button className="min-h-11 rounded-lg bg-emerald px-5 text-white">Ver unidades</button>
    </form>
    <table className="w-full bg-white text-right text-sm tabular-nums">
      <thead className="sticky top-0 bg-emerald text-white"><tr><th className="p-3 text-left">Producto</th><th className="p-2">{label}</th><th className="p-2">Histórico</th></tr></thead>
      <tbody><tr className="bg-gold/25 font-bold"><td className="p-3 text-left">{search?"Total filtrado":"Total"}</td><td className="p-2">{rows.reduce((a,r)=>a+r.selected,0)}</td><td className="p-2">{rows.reduce((a,r)=>a+r.units,0)}</td></tr>
      {rows.map(r=><tr key={r.productId} className="border-b border-ink/10 even:bg-paper/40"><td className="break-words p-2 text-left">{r.title}<small className="block text-ink/70">{r.sku}</small></td><td className="p-2 font-bold">{r.selected}</td><td className="p-2">{r.units}</td></tr>)}</tbody>
    </table>
    {!rows.length && <p className="p-4">Sin ventas concretadas para esta búsqueda.</p>}
  </section>;
}
