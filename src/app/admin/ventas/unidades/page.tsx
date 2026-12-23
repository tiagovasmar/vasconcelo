import Link from "next/link";
import { requireAdmin } from "@/server/admin";
import { getDb } from "@/db/client";
import { currentAccountingMonth } from "@/features/contabilidad/period";
import { profitReport } from "@/features/costos/service";
import { COVER_DAYS, topProducts } from "@/features/ventas/mas-vendidos";

export default async function Units({searchParams}:{searchParams:Promise<{mes?:string;q?:string}>}) {
  await requireAdmin("/admin/ventas/unidades");
  const {mes,q} = await searchParams;
  const month = typeof mes==="string" && /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(mes) ? mes : currentAccountingMonth().month;
  const from = month+"-01";
  const end = new Date(from+"T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth()+1,0);
  const search = typeof q==="string" ? q.trim().toLowerCase() : "";
  const db = getDb();
  const rows = (await topProducts(db, await profitReport(db), undefined, {from,to:end.toISOString().slice(0,10)})).filter(r=>r.title.toLowerCase().includes(search));
  const label = new Intl.DateTimeFormat("es-AR",{month:"short",year:"numeric",timeZone:"UTC"}).format(end);
  return <section className="mx-auto max-w-[1680px] p-4 sm:p-8">
    <Link href="/admin/ventas" className="underline">← Ventas</Link>
    <h1 className="my-4 text-2xl font-bold">Más vendidos y cuánto comprar</h1>
    <p className="text-sm">Por menor y por mayor, con los pedidos ya acordados. No cuenta reservas, anulaciones ni pedidos cancelados. Cada pack es una unidad. «Comprar» = lo que falta para tus pedidos + lo vendido en los últimos {COVER_DAYS} días − tu stock − lo que viene en camino sin dueño.</p>
    <form className="my-5 flex flex-wrap items-end gap-2">
      <label>Mes<input type="month" name="mes" defaultValue={month} className="block min-h-11 rounded-lg border bg-white px-2"/></label>
      <label className="grow">Producto<input type="search" name="q" defaultValue={search} className="block min-h-11 w-full rounded-lg border bg-white px-2"/></label>
      <button className="min-h-11 rounded-lg bg-emerald px-5 text-white">Ver unidades</button>
    </form>
    <div className="overflow-x-auto"><table className="w-full bg-white text-right text-sm tabular-nums">
      <thead className="bg-emerald text-white"><tr>{["Producto",label,"Histórico","Por menor","Por mayor","Stock","En camino","Falta en pedidos","Comprar"].map((h,i)=><th key={h} className={i?"p-2":"p-3 text-left"}>{h}</th>)}</tr></thead>
      <tbody><tr className="bg-gold/25 font-bold"><td className="p-3 text-left">{search?"Total filtrado":"Total"}</td>{(["selected","units","retail","wholesale"] as const).map(k=><td key={k} className="p-2">{rows.reduce((a,r)=>a+r[k],0)}</td>)}<td/><td className="p-2">{rows.reduce((a,r)=>a+r.incoming,0)}</td><td className="p-2">{rows.reduce((a,r)=>a+r.owed,0)}</td><td className="p-2">{rows.reduce((a,r)=>a+r.buy,0)}</td></tr>
      {rows.map(r=><tr key={r.productId} className="border-b border-ink/10 even:bg-paper/40"><td className="min-w-48 break-words p-2 text-left">{r.title}</td><td className="p-2">{r.selected}</td><td className="p-2 font-bold">{r.units}</td><td className="p-2">{r.retail}</td><td className="p-2">{r.wholesale}</td><td className="p-2">{r.stock??"Sin cargar"}</td><td className="p-2">{r.incoming}</td><td className="p-2">{r.owed}</td><td className="p-2 font-bold text-emerald">{r.buy||"—"}</td></tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="p-4">Sin ventas para esta búsqueda.</p>}
  </section>;
}
