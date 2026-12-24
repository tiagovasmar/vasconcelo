"use client";
import { MoneyField } from "@/components/money-field";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SaleView } from "@/features/sales/service";
import type { SaleProduct } from "./admin-sale-form";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";

const field = "block w-full min-w-0 rounded-md border border-ink/25 bg-white px-2 min-h-11";
export function ReservationEditor({sale,products}:{sale:SaleView;products:SaleProduct[]}) {
  const router=useRouter();
  const usd=sale.totalUsdMinor!=null;
  const [rows,setRows]=useState(()=>sale.lines.map(l=>({productId:l.productId,title:l.title,quantity:l.quantity,unitPriceMinor:l.unitPriceUsdMinor??l.unitPriceMinor,discountMinor:l.discountUsdMinor??l.discountMinor})));
  const [msg,setMsg]=useState("");
  const [busy,setBusy]=useState(false);
  const [search,setSearch]=useState("");
  const incoming=sale.stockFromImport;
  const step=usd?"0.01":"1";
  const money=usd?formatUSD:formatARS;
  const total=rows.reduce((n,r)=>n+r.unitPriceMinor*r.quantity-r.discountMinor,0);
  const change=(i:number,key:"quantity"|"unitPriceMinor"|"discountMinor",value:number)=>setRows(rows.map((r,j)=>i===j?{...r,[key]:value}:r));
  async function save(form:FormData){
    setBusy(true);setMsg("");
    try{
      const items=rows.map(({productId,quantity,unitPriceMinor,discountMinor})=>({productId,quantity,unitPriceMinor,discountMinor}));
      const res=await fetch("/api/admin/ventas/"+sale.id+"/editar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({items,revision:sale.revision,scheduledFor:form.get("day")||undefined,customerContact:form.get("contact"),note:form.get("note")})});
      const data=await res.json();
      if(!res.ok){setMsg(data.error?.message??"No se pudo editar la reserva.");return}
      setMsg("Reserva guardada.");router.refresh();
    }catch{setMsg("Revisá la conexión y actualizá antes de reintentar.")}finally{setBusy(false)}
  }
  return <details className="mt-3 rounded-lg bg-paper px-3 text-sm">
    <summary className="cursor-pointer py-3 font-bold text-emerald">Editar reserva</summary>
    <form onSubmit={e=>{e.preventDefault();void save(new FormData(e.currentTarget))}}>
      <fieldset disabled={busy} className="min-w-0 space-y-3 pb-3">
        <label className="block">Entrega<input className={field} type="date" name="day" defaultValue={sale.scheduledFor??""} required={!incoming}/></label>
        <label className="block">Contacto<input className={field} name="contact" defaultValue={sale.customerContact??""} maxLength={160}/></label>
        <p>{usd?"Precios en USD":"Precios en pesos"}. {incoming?"Las unidades en camino están vinculadas a su compra. Acá podés editar importes y datos de entrega.":"Al guardar, las unidades que quites vuelven al stock y las que agregues quedan reservadas."}</p>
        {rows.map((r,i)=><div className="border-t border-ink/20 pt-2" key={r.productId}>
          <b>{r.title}</b>
          <div className="grid grid-cols-[1fr_1.6fr_1.5fr] gap-1 text-xs">
            <label>Unidades<input className={field} type="number" required min={1} max={999} readOnly={incoming} defaultValue={r.quantity} onChange={e=>change(i,"quantity",Number(e.target.value))}/></label>
            <label>Precio c/u<MoneyField currency={usd ? "USD" : "ARS"}><input className={field} type="number" required step={step} min={step} defaultValue={r.unitPriceMinor/100||""} onChange={e=>change(i,"unitPriceMinor",Math.round(100*Number(e.target.value)))}/></MoneyField></label>
            <label>Descuento<MoneyField currency={usd ? "USD" : "ARS"}><input className={field} type="number" min={0} max={r.quantity*r.unitPriceMinor/100} step={step} defaultValue={r.discountMinor/100} onChange={e=>change(i,"discountMinor",Math.round(100*Number(e.target.value)))}/></MoneyField></label>
          </div>
          {!incoming && <button type="button" className="min-h-10 text-vermilion underline" onClick={()=>setRows(rows.filter(x=>x!==r))}>Quitar producto</button>}
        </div>)}
        {!incoming && <><input aria-label="Agregar producto" className={field} placeholder="Agregar por nombre o SKU" value={search} onChange={e=>setSearch(e.target.value)}/>
        {search.trim() && <div className="max-h-48 overflow-auto">{products.filter(p=>p.stock && p.stock>0 && !rows.some(r=>r.productId===p.id) && (p.title+" "+p.sku).toLowerCase().includes(search.trim().toLowerCase())).map(p=><button key={p.id} type="button" className="block min-h-11 w-full border-b p-1 text-left" onClick={()=>{setRows([...rows,{productId:p.id,title:p.title,quantity:1,unitPriceMinor:usd?0:p.priceMinor??0,discountMinor:0}]);setSearch("")}}>+ {p.title} · {p.sku} ({p.incoming ? "todavía no llegó" : `${p.stock} disponibles`})</button>)}</div>}</>}
        <label className="block">Nota<textarea className={field} name="note" maxLength={300} defaultValue={sale.note??""}/></label>
        <p className="font-bold">{rows.length?"Nuevo total "+money(total):"Agregá un producto o anulá la reserva completa."}</p>
        <button disabled={!rows.length||busy} className="rounded-md bg-emerald px-4 py-3 font-bold text-white disabled:opacity-50">{busy?"Guardando…":"Guardar reserva"}</button>
        <p role="status">{msg}</p>
      </fieldset>
    </form>
  </details>
}
