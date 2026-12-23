"use client";
import { MoneyField } from "@/components/money-field";
import { useState } from "react";
import type { AdminProduct } from "@/features/admin/operations";
import { quote } from "@/features/admin/quote";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";

const field="min-h-11 min-w-0 w-full rounded-lg border border-ink/25 bg-white p-2 text-base";
const minor=(v:string)=>/^\d+([.,]\d{1,2})?$/.test(v.trim())?Math.round(Number(v.replace(",","."))*100):NaN;
const display=(v:number|null)=>v===null?"":(v/100).toFixed(2).replace(".",",");
const line=(p:AdminProduct)=>({id:p.id,title:p.title,quantity:"1",usd:display(p.usd),ars:display(p.ars),stock:p.stock,active:p.active});
export function QuoteEditor({products,customers,initial,customer}:{products:AdminProduct[];customers:{id:string;name:string}[];initial?:string;customer?:string}) {
  const [name,setName]=useState(customers.find(c=>c.id===customer)?.name??"");
  const [q,setQ]=useState("");
  const [rows,setRows]=useState(()=>products.filter(p=>p.id===initial).map(line));
  const [mode,setMode]=useState<"ars"|"usd">("ars");
  const [discount,setDiscount]=useState("0");
  const [shipping,setShipping]=useState({ars:"0",usd:"0"});
  const [copied,setCopied]=useState("");
  const preview=quote(rows.map(r=>({title:r.title,quantity:Number(r.quantity),unit:minor(r[mode])})),mode==="ars"?"ARS":"USD",name,minor(discount||"0"),minor(shipping[mode]||"0"));
  const change=(id:string,patch:Partial<ReturnType<typeof line>>)=>setRows(all=>all.map(r=>r.id===id?{...r,...patch}:r));
  const money=mode==="ars"?formatARS:formatUSD;
  const results=products.filter(p=>!rows.some(r=>r.id===p.id) && (p.title+" "+p.sku).toLowerCase().includes(q.trim().toLowerCase())).sort((a,b)=>Number((b.stock??0)>0)-Number((a.stock??0)>0)).slice(0,12);
  return <div className="mx-auto max-w-[1680px] px-4 py-6">
    <p className="eyebrow text-emerald">Ventas · Clientes</p><h1 className="mt-1 text-3xl font-bold">Presupuesto rápido</h1>
    <p className="mb-5 mt-1 text-sm">Podés ajustar los importes solo para este mensaje. No se registra una venta ni se reserva stock.</p>
    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
      <section className="space-y-4 rounded-2xl bg-white p-4">
        <div className="grid grid-cols-[1fr_7rem] gap-2"><label className="text-sm font-semibold">Cliente<input className={field} list="clientes" value={name} onChange={e=>setName(e.target.value)} placeholder="Nombre opcional"/></label>
          <datalist id="clientes">{customers.map(c=><option key={c.id} value={c.name}/>)}</datalist>
          <label className="text-sm font-semibold">Moneda<select className={field} value={mode} onChange={e=>setMode(e.target.value as "ars"|"usd")}><option value="ars">ARS</option><option value="usd">USD</option></select></label></div>
        <label className="block text-sm font-semibold">Agregar productos<input className={field} type="search" placeholder="Nombre o SKU" value={q} onChange={e=>setQ(e.target.value)}/></label>
        <div className="max-h-40 overflow-auto rounded-lg bg-paper p-2">{results.map(p=><button key={p.id} className="flex min-h-11 w-full items-center justify-between gap-2 border-b border-ink/10 text-left text-sm" onClick={()=>{setRows([...rows,line(p)]);setQ("");}}><span>＋ {p.title}</span><strong className="whitespace-nowrap">{p[mode]===null?"A cotizar":money(p[mode])}</strong></button>)}{!results.length && "Sin coincidencias"}</div>
        {rows.map(r=><div key={r.id} className="border-b border-ink/15 pb-3">
          <p className="font-semibold">{r.title}</p>
          <div className="mt-1 grid grid-cols-[5rem_1fr_auto] items-end gap-2">
            <label className="text-xs">Cantidad<input type="number" min="1" className={field} value={r.quantity} onChange={e=>change(r.id,{quantity:e.target.value})}/></label>
            <label className="text-xs">Precio unitario ({mode.toUpperCase()})<MoneyField currency={mode.toUpperCase()}><input className={field} inputMode="decimal" value={r[mode]} onChange={e=>change(r.id,{[mode]:e.target.value})}/></MoneyField></label>
            <button className="min-h-11 text-sm underline" onClick={()=>setRows(rows.filter(x=>x.id!==r.id))}>Quitar</button>
          </div>
          {(!r.active || r.stock===null || r.stock<Number(r.quantity)) && <p className="text-sm text-vermilion">Revisá disponibilidad antes de ofrecerlo. Stock indicado · {r.stock??"pendiente"}</p>}
        </div>)}
        <div className="grid grid-cols-2 gap-3"><label className="text-sm">Descuento (%)<input className={field} inputMode="decimal" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>
          <label className="text-sm">Envío ({mode.toUpperCase()})<MoneyField currency={mode.toUpperCase()}><input className={field} inputMode="decimal" value={shipping[mode]} onChange={e=>setShipping({...shipping,[mode]:e.target.value})}/></MoneyField></label></div>
      </section>
      <section className="self-start rounded-2xl bg-emerald p-5 text-white">
        <h2 className="mb-3 text-xl font-bold">Mensaje para el cliente</h2>
        {preview?<><textarea className="min-h-80 w-full resize-y rounded-xl bg-white p-4 text-sm leading-6 text-ink" aria-label="Mensaje para el cliente" readOnly value={preview.text} onFocus={e=>e.target.select()}/>
          <p className="my-3 text-2xl font-bold">{money(preview.total)}</p>
          <button className="min-h-12 w-full rounded-lg bg-gold font-bold text-ink" onClick={async()=>{try{await navigator.clipboard.writeText(preview.text);setCopied(preview.text);}catch{setCopied("error");}}}>{copied===preview.text?"Mensaje copiado":"Copiar presupuesto"}</button>
          {copied==="error"&&<p>Seleccioná el mensaje para copiarlo a mano.</p>}</>:<p>{rows.length?"Revisá que cada producto tenga precio y cantidad, el descuento sea de 0 a 100 y el envío sea válido.":"Agregá un producto para ver el total y los datos de transferencia."}</p>}
      </section>
    </div>
  </div>;
}
