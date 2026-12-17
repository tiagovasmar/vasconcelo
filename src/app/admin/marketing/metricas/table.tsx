"use client";
import { useState } from "react";
import type { MetricsReport } from "@/features/metricas/report";
import { formatARS } from "@/lib/format";

const columns = [["clicks","Clics"],["clickers","Hicieron clic"],["impressions","Apariciones"],["views","Vistas de ficha"],["viewers","Abrieron ficha"],["carts","Agregaron"],["adds","Acciones de agregar"],["units","Unidades agregadas"],["checkouts","Llegaron al carrito"],["submitted","Enviaron"],["pending","Sin enviar"],["sold","Unidades vendidas"],["amount","Ventas ARS"],["favs","Favoritos"],["alerts","Avisos de stock"]] as const;
type Key = typeof columns[number][0];
export function MetricsTable({rows}:{rows:MetricsReport["rows"]}) {
  const [sort,setSort]=useState<Key>("clicks");
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("all");
  const [chosen,setChosen]=useState(new Set<string>());
  const singles=[...chosen].filter(id=>id.startsWith("single-")).map(id=>id.slice(7));
  const products=[...chosen].filter(id=>!id.startsWith("single-"));
  const link="/admin/marketing/historias?"+new URLSearchParams({singles:singles.join(","),productos:products.join(",")}).toString();
  const [limit,setLimit]=useState(30);
  const list=rows.filter(r=>(r.title+" "+r.id).toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter==="all" || (filter==="miss" ? r.clicks>0 && !r.carts : filter==="pending" ? r.pending>0 : filter==="alerts" ? r.alerts>0 : r.id.startsWith("single-"))))
    .sort((a,b)=>b[sort]-a[sort] || b.clicks-a.clicks || a.title.localeCompare(b.title,"es"));
  const field="min-h-11 rounded-lg border border-ink/20 bg-white px-3 text-sm";
  return <section className="min-w-0">
    <h2 className="text-xl font-bold">Rendimiento por producto ({list.length})</h2>
    <div className="my-3 flex flex-wrap gap-2">
      <input className={field} type="search" placeholder="Buscar producto" aria-label="Buscar producto" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select className={field} aria-label="Filtrar productos" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Todos con actividad</option><option value="miss">Clics sin agregados</option><option value="pending">Carritos sin enviar</option><option value="alerts">Piden reposición</option><option value="singles">Singles</option></select>
      <select className={field} aria-label="Ordenar por" value={sort} onChange={e=>setSort(e.target.value as Key)}>{columns.map(([k,label])=><option key={k} value={k}>Más · {label}</option>)}</select>
    </div>
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      {chosen.size>0?<><a href={link} className="rounded-lg bg-emerald px-4 py-3 font-semibold text-white">Crear historias o collage ({chosen.size})</a><button className="underline" onClick={()=>setChosen(new Set())}>Limpiar selección</button></>:<p>Marcá hasta nueve productos para armar una historia o un collage con los más consultados.</p>}
    </div>
    <div className="overflow-auto rounded-xl border border-ink/10 bg-white">
      <table className="w-full text-right text-sm tabular-nums"><thead><tr className="bg-ink text-white"><th className="sticky left-0 z-10 bg-ink p-3 text-left">Producto</th>{columns.map(([k,label])=><th key={k} className="p-3"><button onClick={()=>setSort(k)} className={sort===k?"text-gold":""}>{label}{sort===k?" ↓":""}</button></th>)}</tr></thead>
      <tbody>{list.slice(0,limit).map(r=><tr key={r.id} className="border-t border-ink/10">
        <td className="sticky left-0 min-w-36 max-w-48 bg-white p-3 text-left sm:min-w-60"><label className="flex items-start gap-2"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-emerald" checked={chosen.has(r.id)} disabled={chosen.size>=9&&!chosen.has(r.id)} onChange={()=>{const next=new Set(chosen); if(next.has(r.id))next.delete(r.id);else next.add(r.id);setChosen(next);}}/><b>{r.title}</b></label><div className="mt-1 flex gap-3 text-xs font-semibold text-emerald underline">
        <a href={"/admin/marketing/historias?"+(r.id.startsWith("single-")?"singles="+encodeURIComponent(r.id.slice(7)):"productos="+encodeURIComponent(r.id))}>Crear historia</a>
        <a href={"/admin/ventas/presupuesto?producto="+encodeURIComponent(r.id)}>Cotizar</a></div></td>
        {columns.map(([k])=><td key={k} className={"whitespace-nowrap px-4 py-3 "+(sort===k?"bg-gold/15 font-bold":"")}>{k==="amount"?formatARS(r[k]):r[k]}</td>)}</tr>)}</tbody></table>
      {!list.length && <p className="p-4">Sin productos para esta selección.</p>}
    </div>
    {list.length>limit && <button className={field} onClick={()=>setLimit(n=>n+30)}>Ver más</button>}
    <p className="mt-3 text-xs leading-5 text-ink/75">Aparición = al menos la mitad de un enlace visible, una vez por producto y página. Una visita directa a la ficha suma una vista sin clic. «Comprar ya» suma al carrito. «Enviaron» requiere confirmación del servidor. Ventas y unidades vendidas incluyen todos los canales con ventas registradas, sin atribuirlas a los clics. Favoritos y alertas activos creados en el período.</p>
  </section>;
}
