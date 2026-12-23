"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { inventory } from "@/features/admin/inventory";

type Rows=Awaited<ReturnType<typeof inventory>>;
const field="w-full min-h-11 rounded-lg border border-ink/25 bg-white px-3";
function CountRow({row,update}:{row:Rows[number];update:(saved:NonNullable<Rows[number]["last"]>)=>void}) {
  const router=useRouter();
  const [location,setLocation]=useState(row.last?.location??"");
  const [count,setCount]=useState("");
  const [busy,setBusy]=useState(false);
  const [msg,setMsg]=useState("");
  const save=async()=>{
    if(busy || !/^\d+$/.test(count) || Number(count)>1000000) return;
    setBusy(true);
    try {
      const r=await fetch("/api/admin/inventario",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:crypto.randomUUID(),productId:row.id,counted:Number(count),expected:row.stock,location})});
      if(!r.ok){setMsg(r.status===409?"El stock cambió. Recargá antes de contar.":"No se pudo guardar. Revisá el conteo.");return;}
      update(await r.json()); setCount("");setMsg(""); router.refresh();
    } catch {setMsg("Revisá tu conexión y recargá para confirmar el conteo.");} finally {setBusy(false);}
  };
  const last=row.last;
  const diff=last&&last.expected!==null?last.counted-last.expected:null;
  return <article className="grid grid-cols-[1fr_6rem] items-center gap-2 rounded-xl border border-ink/10 bg-white p-3 lg:grid-cols-[1fr_13rem_7rem_10rem]">
    <div className="col-span-full lg:col-span-1"><h2 className="font-bold">{row.title}</h2><p className="text-sm">{row.sku} · Stock actual <b>{row.stock??"pendiente"}</b></p>
    {last && <div className="mt-1 text-sm"><span className={row.stock===last.counted?"text-emerald":"font-semibold text-vermilion"}>{new Date(last.createdAt).toLocaleDateString("es-AR",{timeZone:"America/Argentina/Buenos_Aires"})} · Contado {last.counted} · Esperado {last.expected??"sin dato"} · Diferencia {diff===null?"pendiente":diff>0?"+"+diff:diff}</span>
      {row.stock!==last.counted && <p>El stock actual difiere del último conteo.</p>}
      {row.stock!==last.counted && <a className="ml-2 underline" href={row.single?"/admin/singles/"+row.id.slice(7):"/admin/productos?q="+encodeURIComponent(row.sku)}>Revisar ficha</a>}</div>}
      {msg&&<p role="status" className="text-sm">{msg}</p>}</div>
    {row.single ? <a className="col-span-full lg:col-span-3 underline" href={"/admin/singles/"+row.id.slice(7)}>Gestionar ejemplar en Singles</a> : <>
    <label className="text-sm">Ubicación<input className={field} maxLength={100} value={location} disabled={busy} placeholder="Estante o caja" onChange={e=>setLocation(e.target.value)}/></label>
    <label className="text-sm">Contado<input type="number" inputMode="numeric" max="1000000" min="0" step="1" className={field} value={count} disabled={busy} onChange={e=>setCount(e.target.value)}/></label>
    <button disabled={busy||Number(count)>1000000||!/^\d+$/.test(count)} onClick={save} className="col-span-full min-h-11 rounded-lg bg-emerald px-2 text-sm font-semibold text-white disabled:opacity-40 lg:col-span-1 lg:mt-5">{busy?"Guardando…":count!==""&&Number(count)===row.stock?"Confirmar conteo":"Actualizar stock"}</button></>}
  </article>;
}
export function Counts({initial}:{initial:Rows}) {
  const [notice,setNotice]=useState("");
  useEffect(()=>{
    if(!notice) return;
    const timer=setTimeout(()=>setNotice(""),4000);
    return ()=>clearTimeout(timer);
  },[notice]);
  const [rows,setRows]=useState(initial);
  const [query,setQuery]=useState("");
  const [mode,setMode]=useState("todos");
  const [limit,setLimit]=useState(30);
  const mismatches=rows.filter(r=>r.last&&r.last.counted!==r.stock);
  const list=rows.filter(r=>(r.title+" "+r.sku+" "+(r.last?.location??"")).toLowerCase().includes(query.trim().toLowerCase())&&
    (mode==="todos"|| (mode==="pendientes"?!r.single && !r.last:mode==="stock"?(r.stock??0)>0:mismatches.includes(r)))).sort((a,b)=>(b.stock??-1)-(a.stock??-1));
  return <div className="mx-auto max-w-[1680px] space-y-3 px-4 py-6">
    <h1 className="text-3xl font-bold">Control físico</h1><p>Ingresá el total disponible para vender, sin reservas ni mercadería en camino. Al guardar, reemplazás el stock actual. Usá 0 si se agotó.</p>
    <p role="status" className="sticky top-16 z-10 rounded-lg bg-emerald px-3 py-2 text-sm text-white empty:hidden">{notice}</p>
    <div className="grid gap-2 sm:grid-cols-2"><input className={field} type="search" aria-label="Buscar producto o ubicación" placeholder="Producto, SKU o ubicación" value={query} onChange={e=>{setNotice("");setQuery(e.target.value)}}/>
    <select className={field} aria-label="Filtrar conteos" value={mode} onChange={e=>setMode(e.target.value)}><option value="todos">Todos ({rows.length})</option><option value="stock">Con stock</option><option value="pendientes">Sin contar</option><option value="diferencias">Stock distinto al conteo ({mismatches.length})</option></select></div>
    {!list.length&&<p>Sin productos para esta selección.</p>}
    {list.slice(0,limit).map(row=><CountRow key={row.id} row={row} update={last=>{setNotice(row.title+" · Stock confirmado: "+last.counted+" u.");setRows(all=>all.map(r=>r.id===row.id?{...r,last,stock:last.counted}:r))}}/>)}
    {list.length>limit&&<button className={field} onClick={()=>setLimit(limit+30)}>Ver más</button>}
  </div>;
}
