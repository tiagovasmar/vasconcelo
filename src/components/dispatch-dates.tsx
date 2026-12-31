"use client";
import {useRouter} from "next/navigation";
import {useState} from "react";
type Row={id:string;label:string;leg:string;date:string;version:number|null};
function DateRow({row,today}:{row:Row;today:string}){
 const router=useRouter();
 const [status,setStatus]=useState("");
 return <form className="flex flex-wrap items-center gap-2 border-t border-ink/10 py-2" onSubmit={async e=>{
   e.preventDefault();
   const date=new FormData(e.currentTarget).get("date");
   setStatus("Guardando…");
   try{
    const res=await fetch("/api/admin/costos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"dispatch_eta",id:row.id,version:row.version,date})});
    if(!res.ok){setStatus((await res.json()).error?.message??"Revisá la fecha.");return;}
    setStatus("Guardado");router.refresh();
   }catch{setStatus("No se pudo conectar.");}
 }}>
 <span className="min-w-40 flex-1 font-semibold">{row.label} · {row.leg==="miami"?"Miami":"Argentina"} {row.date&&row.date<today?"· Vencida":""}</span>
 <input required name="date" type="date" className="min-h-11 rounded border p-2" aria-label={"Llegada de "+row.label} defaultValue={row.date} min={today}/>
 <button disabled={status==="Guardando…"} className="min-h-11 rounded bg-emerald px-4 font-bold text-white">Guardar</button><span role="status">{status}</span></form>;
}
export function DispatchDates({rows,today}:{rows:Row[];today:string}){
 const pending=rows.filter(r=>r.date<today), done=rows.filter(r=>r.date>=today);
 const render=(r:Row)=><DateRow key={r.id+r.version} row={r} today={today}/>;
 if(!rows.length)return null;
 return <section className="mt-4 rounded-xl border border-gold bg-white px-4 py-3 text-sm">
 {pending.length>0&&<><h2 className="text-base font-bold">Falta actualizar la llegada de {pending.length} {pending.length===1?"despacho":"despachos"}</h2>
 <p className="mb-2">Solo la llegada a Argentina se muestra en la tienda. Esta fecha no libera stock.</p>{pending.map(render)}</>}
 {done.length>0&&<details><summary className="cursor-pointer py-2 font-semibold">Editar fechas estimadas ({done.length})</summary>{done.map(render)}</details>}
 </section>;
}
