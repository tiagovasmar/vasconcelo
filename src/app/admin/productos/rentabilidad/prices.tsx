"use client";
import { useState } from "react";
import type { profitProducts } from "@/features/admin/operations";
import { formatARS } from "@/lib/format";
import { arsMinorToUsdMinor, formatUSD } from "@/features/fx/convert";
import { suggestedPrice } from "@/features/singles/modelo";
const field="min-h-11 w-full rounded-lg border border-ink/20 bg-white px-3";
export function Prices({rows,rate}:Awaited<ReturnType<typeof profitProducts>>) {
  const [query,setQuery]=useState("");
  const [target,setTarget]=useState("57");
  const [mode,setMode]=useState("stock");
  const [discount,setDiscount]=useState("0");
  const [limit,setLimit]=useState(40);
  const goal=Number(target.replace(",",".")),off=Number(discount.replace(",","."));
  const valid=goal>0&&goal<100&&off>=0&&off<100;
  const computed=rows.map(r=>{
    const price=r.ars===null||!valid?null:Math.round(r.ars*(100-off)/100);
    const profit=price!==null&&r.cost!==null?price-r.cost:null;
    const margin=profit!==null&&price?profit/price*100:null;
    const suggested=valid&&r.cost!==null&&rate?suggestedPrice(arsMinorToUsdMinor(r.cost,rate),goal/100):null;
    return {...r,price,profit,margin,suggested};
  });
  const list=computed.filter(r=>(r.title+" "+r.sku).toLowerCase().includes(query.toLowerCase().trim())&&
    (mode==="todos"|| (mode==="stock"?(r.stock??0)>0:mode==="bajo"?r.margin!==null&&r.margin<goal:mode==="perdida"?r.profit!==null&&r.profit<0:mode==="pendiente"?r.cost===null:r.cost!==null)))
    .sort((a,b)=>(a.margin??Infinity)-(b.margin??Infinity));
  const valued=list.filter(r=>r.cost!==null&&(r.stock??0)>0);
  const total=valued.reduce((sum,r)=>sum+r.cost!*r.stock!,0);
  const potential=valued.reduce((sum,r)=>sum+(r.profit??0)*r.stock!,0);
  return <div className="mx-auto max-w-[1680px] space-y-4 px-4 py-6">
    <h1 className="text-3xl font-bold">Precios y rentabilidad</h1>
    <p className="text-sm">Simulá un descuento y revisá el margen sobre la venta. Los precios de la tienda se mantienen hasta que vos los edites. El sugerido en USD usa el costo sin descuento y redondea hacia arriba al dólar entero.</p>
    <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
      <label>Nombre o SKU<input type="search" className={field} value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <label>Mostrar<select className={field} value={mode} onChange={e=>setMode(e.target.value)}><option value="stock">Con stock</option><option value="todos">Todos</option><option value="costo">Con costo</option><option value="bajo">Bajo el objetivo</option><option value="perdida">Con pérdida</option><option value="pendiente">Sin costo</option></select></label>
      <label>Margen objetivo (%)<input className={field} inputMode="decimal" value={target} onChange={e=>setTarget(e.target.value)}/></label>
      <label>Descuento simulado (%)<input className={field} inputMode="decimal" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
    </div>
    {!valid&&<p role="alert">El margen debe ser mayor a 0 y menor a 100. Usá un descuento entre 0 y menos de 100.</p>}
    <div className="grid gap-3 sm:grid-cols-3">{[["Stock con costo conocido",formatARS(total)],["Ganancia bruta potencial",valid?formatARS(potential):"—"],["Sin costo o precio",list.filter(r=>r.cost===null||r.price===null).length]].map(([title,value])=><div key={title} className="rounded-xl bg-emerald p-4 text-white"><p className="text-sm">{title}</p><strong className="text-2xl">{value}</strong></div>)}</div>
    <p className="text-xs">Totales del filtro. La ganancia incluye solo unidades en stock con precio y costo, antes de comisiones de venta y otros gastos. Usa costos provisionales cuando están indicados. <a href="/admin/costos" className="underline">Ver ganancia de ventas reales</a></p>
    <div className="overflow-auto rounded-xl bg-white"><table className="w-full text-right text-sm tabular-nums"><thead><tr className="bg-ink text-white">{["Producto","Stock","Costo unitario","Venta simulada","Ganancia unitaria","Margen","Sugerido USD"].map(t=><th key={t} className="p-3">{t}</th>)}</tr></thead>
      <tbody>{list.slice(0,limit).map(r=><tr key={r.id} className="border-b border-ink/10"><td className="sticky left-0 min-w-36 max-w-52 bg-white p-3 text-left"><b>{r.title}</b>
        <div className="mt-1 flex flex-wrap gap-2 text-xs text-emerald underline"><a href={r.single?"/admin/singles/"+r.id.slice(7):"/admin/productos?q="+encodeURIComponent(r.sku)}>Editar</a><a href={"/admin/ventas/presupuesto?producto="+encodeURIComponent(r.id)}>Cotizar</a></div></td>
        <td className="p-3">{r.stock??"—"}</td><td className="whitespace-nowrap p-3">{r.cost===null?"—":formatARS(r.cost)}<small className="block">{r.basis}</small></td>
        <td className="whitespace-nowrap p-3">{r.price===null?"—":formatARS(r.price)}</td><td className="whitespace-nowrap p-3">{r.profit===null?"—":formatARS(r.profit)}</td>
        <td className={"p-3 font-bold "+(r.margin===null?"":r.margin<0?"bg-vermilion/15 text-vermilion":r.margin<goal?"bg-gold/30":"bg-emerald/10 text-emerald")}>{r.margin===null?"—":r.margin.toFixed(1)+" %"}</td><td className="whitespace-nowrap p-3">{r.suggested?formatUSD(r.suggested):"—"}</td></tr>)}</tbody></table></div>
    {!list.length&&<p>Sin resultados. Probá elegir «Todos».</p>}
    {list.length>limit&&<button className={field} onClick={()=>setLimit(n=>n+40)}>Ver más</button>}
  </div>;
}
