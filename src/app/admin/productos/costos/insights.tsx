"use client";
import { useState, type ReactNode } from "react";
import { groupInventory, inventory, confirmedCost, type realized } from "@/features/costos/insights";
import type { ProfitRow } from "@/features/costos/profit";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

const controls = "rounded-md border border-ink/20 bg-white px-3 min-h-10 text-sm font-semibold aria-pressed:bg-emerald aria-pressed:text-white";
const pct = (v:number|null) => v === null ? "—" : v.toLocaleString("es-AR",{maximumFractionDigits:2})+" %";
function Table({headers, data}:{headers:string[];data:ReactNode[][]}) {
  if (!data.length) return <p className="p-4 text-sm">Sin datos para esta selección.</p>;
  return <div className="mt-3 max-h-96 overflow-auto rounded-lg border border-ink/15"><table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
    <thead className="sticky top-0 bg-emerald text-white"><tr>{headers.map(h=><th className="p-2 first:text-left" key={h}>{h}</th>)}</tr></thead>
    <tbody>{data.map((cells,i)=><tr className="border-t border-ink/10 even:bg-cream/50" key={i}>{cells.map((c,j)=><td key={j} className="px-2 py-1.5 first:text-left">{c}</td>)}</tr>)}</tbody>
  </table></div>;
}
function Results({summary:s}:{summary:ReturnType<typeof inventory>}) {
  return <>
    <div className="my-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{[
      ["Costo conocido",s.units && s.uncosted===s.units?"Sin costo cargado":formatUSD(s.cost)],["Recuperás",s.unpriced?"—":formatUSD(s.sales)],["Ganancia bruta",s.profit===null?"—":formatUSD(s.profit)],["Margen",pct(s.margin)]
    ].map(([label,value])=><div key={label} className="rounded-lg bg-emerald/5 p-3"><div className="text-xs">{label}</div><strong>{value}</strong></div>)}</div>
    <p>{s.units} unidades · {s.partial} con costo manual o parcial · {s.unpriced} sin precio · {s.uncosted} sin costo · <strong className={s.losses?"text-vermilion":""}>{s.losses} en pérdida</strong></p>
  </>;
}
const tabs = ["Planilla","Stock inmovilizado","Por colección","Histórico","Liquidación"];
export function Insights({rows,history}:{rows:ProfitRow[];history:ReturnType<typeof realized>}) {
  const [tab,open] = useState(0), [days,setDays] = useState(30), [by,group] = useState<"group"|"collection">("group");
  const [query,search] = useState(""), [discount,change] = useState("10"), [picked,select] = useState<string[]>([]);
  const [month,choose] = useState("");
  const stock = rows.filter(r=>(r.stock??0)>0&&!r.incoming);
  const idle = stock.filter(r=>r.idle!=null&&r.idle>=days).sort((a,b)=>b.idle!-a.idle!);
  const chosen = stock.filter(r=>picked.includes(r.id));
  const off = Number(discount.replace(",","."));
  const valid = discount.trim()!==""&&off>=0&&off<=100;
  const options = stock.filter(r=>(r.title+" "+r.sku).toLowerCase().includes(query.trim().toLowerCase()));
  const periods = history.filter(r=>!month||r.month===month);
  const total = periods.reduce((a,r)=>({sales:a.sales+r.sales,profit:a.profit+r.profit,count:a.count+r.count,pending:a.pending+r.pending}),{sales:0,profit:0,count:0,pending:0});
  return <section className="my-4 text-sm">
    <div className="flex flex-wrap gap-2">{tabs.map((name,i)=><button type="button" key={name} className={controls} aria-pressed={tab===i} onClick={()=>open(i)}>{name}</button>)}</div>
    {tab>0&&<div className="mt-2 rounded-xl border border-ink/15 bg-white p-4">
      {tab===1&&<>
        <div className="flex flex-wrap items-center gap-2"><strong>Sin ventas hace al menos</strong>{[30,60,90].map(d=><button type="button" className={controls} key={d} aria-pressed={days===d} onClick={()=>setDays(d)}>{d} días</button>)}</div>
        <Results summary={inventory(idle)}/>
        <p className="mt-2 text-xs">Desde la última venta registrada o la última entrada desde stock cero. Se excluyen {stock.filter(r=>r.idle==null).length} productos sin fecha y los que siguen en camino.</p>
        <button type="button" className={controls+" mt-3"} disabled={!idle.length} onClick={()=>{select(idle.map(r=>r.id));search("");open(4)}}>Simular liquidación de este stock →</button>
        <Table headers={["Producto","Días","Unidades","Capital","Costo"]} data={idle.map(r=>[r.title,r.idle,r.stock,r.cost?.usd!=null?formatUSD(r.cost.usd*r.stock!):"—",confirmedCost(r)?"Completo":r.cost?"Manual o parcial":"Pendiente"])}/>
      </>}
      {tab===2&&<>
        <button className={controls} type="button" aria-pressed={by==="group"} onClick={()=>group("group")}>Por juego y singles</button>{" "}
        <button className={controls} type="button" aria-pressed={by==="collection"} onClick={()=>group("collection")}>Por expansión</button>
        <p className="mt-2">Proyección de stock disponible al precio vigente. El margen incluye solo las unidades con precio y costo. Si faltan datos se indica cuántas entraron en el cálculo.</p>
        <Table headers={["Grupo","Unidades","Costo conocido","Venta","Ganancia","Margen","Manual o parcial","Sin datos"]} data={groupInventory(stock,by).map(g=>[g.label,g.units,g.uncosted===g.units?"—":formatUSD(g.cost),g.unpriced?"—":formatUSD(g.sales),g.profit===null?"—":formatUSD(g.profit),g.missing ? pct(g.knownMargin)+" ("+(g.units-g.missing)+"/"+g.units+")" : pct(g.margin),g.partial,g.missing])}/>
      </>}
      {tab===3&&<>
        <label>Mes de la operación <select className={controls} value={month} onChange={e=>choose(e.target.value)}><option value="">Todos los meses</option>{[...new Set(history.map(r=>r.month))].map(m=><option key={m}>{m}</option>)}</select></label>
        <p className="my-3 font-semibold">{total.count} operaciones saldadas · Venta {formatARS(total.sales)} · Ganancia {formatARS(total.profit)} · Margen {pct(total.sales?total.profit/total.sales*100:null)}</p>
        <p>En pesos, con los descuentos y las comisiones registrados. Se excluyen {total.pending} operaciones con cobro o costo pendiente. No incluye gastos generales ni pérdidas de paquetes registradas aparte.</p>
        <Table headers={["Mes","Canal","Operaciones","Venta neta","Descuentos registrados","Ganancia","Margen","Excluidas"]} data={periods.map(r=>[r.month,r.channel,r.count,formatARS(r.sales),formatARS(r.discounts),formatARS(r.profit),pct(r.sales?r.profit/r.sales*100:null),r.pending])}/>
      </>}
      {tab===4&&<>
        <p className="mb-3">Todo el stock disponible de cada producto elegido. El descuento se aplica al precio vigente, incluso si ya está en oferta. No modifica la tienda.</p>
        <div className="flex flex-wrap items-center gap-2"><label>Descuento adicional (%) <input className={controls+" w-20"} inputMode="decimal" value={discount} onChange={e=>change(e.target.value)}/></label>
        <input aria-label="Buscar para liquidar" type="search" placeholder="Producto o SKU" className={controls+" min-w-0 max-w-full"} value={query} onChange={e=>search(e.target.value)}/>
        <button type="button" className={controls} onClick={()=>select([...new Set([...picked,...options.map(r=>r.id)])])}>Sumar los {options.length} visibles</button>
        <button type="button" className={controls} onClick={()=>select([])}>Limpiar ({picked.length})</button></div>
        {valid?<Results summary={inventory(chosen,off)}/>:<p role="alert">Ingresá un descuento de 0 a 100 %.</p>}
        <Table headers={["Producto","Unidades","Vigente","Con descuento","Ganancia por unidad","Costo"]} data={options.map(r=>{
          const price = valid&&r.price?.usd!=null?Math.round(r.price.usd*(100-off)/100):null;
          const profit = price!=null&&r.cost?.usd!=null?price-r.cost.usd:null;
          return [<label key={r.id} className="inline-flex min-h-9 items-center gap-2"><input type="checkbox" className="size-5 accent-emerald" checked={picked.includes(r.id)} onChange={e=>select(e.target.checked?[...picked,r.id]:picked.filter(id=>id!==r.id))}/>{r.title}</label>,r.stock,r.price?.usd!=null?formatUSD(r.price.usd):"—",price!=null?formatUSD(price):"—",profit!=null?<strong key="profit" className={profit<0?"text-vermilion":"text-emerald"}>{formatUSD(profit)}</strong>:"—",confirmedCost(r)?"Completo":r.cost?"Manual o parcial":"Pendiente"];
        })}/>
      </>}
      <button className="mt-3 min-h-9 font-semibold underline" type="button" onClick={()=>open(0)}>Cerrar análisis</button>
    </div>}
  </section>;
}