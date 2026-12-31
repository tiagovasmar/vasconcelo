"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import type {Basis,Suggestion} from "@/features/costos/dispatch-basis";

const number = (s:string)=>Number(s.replace(",","."));
const fields = ["Largo","Ancho","Alto","USD por unidad"];
export function DispatchBasisEditor({id,initial,suggestion,labels,version,locked,freight,usd}:{
  id:string;initial:Basis;suggestion?:Suggestion;automatic?:boolean;labels:string[];version:number;locked:boolean;freight:number|null;usd:number|null
}) {
  const router=useRouter();
  const [remember,setRemember]=useState(false);
  const [values,setValues]=useState(()=>initial.items.map(i=>[
    ...(i.dims?i.dims.map(n=>String(n/10)):["","",""]),i.declared?String(i.declared/100):""
  ]));
  const [total,setTotal]=useState(initial.total?String(initial.total/100):"");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const useVolume=values.some(v=>v.slice(0,3).some(Boolean));
  const useTaxes=!!total || values.some(v=>v[3]);
  const basis:Basis={total:useTaxes?Math.round(number(total)*100):null,items:initial.items.map((item,i)=>{
    const [l,w,h,d]=values[i].map(number);
    return {...item,dims:useVolume?[Math.round(l*10),Math.round(w*10),Math.round(h*10)]:null,declared:useTaxes?Math.round(d*100):null};
  })};
  const volumes=basis.items.map(i=>i.dims?i.units*i.dims[0]*i.dims[1]*i.dims[2]:0);
  const volume=volumes.reduce((a,b)=>a+b,0);
  const declared=basis.items.reduce((sum,i)=>sum+(i.declared??0)*i.units,0);
  const valid=(s:string,places:number)=>new RegExp("^[0-9]+([.,][0-9]{1,"+places+"})?$").test(s)&&number(s)>0;
  const measured=useVolume&&values.every(v=>v.slice(0,3).every(n=>valid(n,1)&&number(n)<=500));
  const mismatch=useTaxes&&(!valid(total,2)||values.some(v=>!valid(v[3],2))||declared!==basis.total);
  async function save(){
    setBusy(true);
    try {
      const res=await fetch("/api/admin/costos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"dispatch_basis",shipmentId:id,version,basis,remember})});
      const data=await res.json();
      if(!res.ok) return setMessage(data?.error?.message??"No se pudo guardar.");
      setMessage("Guardado.");
      router.refresh();
    } catch {setMessage("Error al guardar. Revisá la conexión.");}
    finally {setBusy(false);}
  }
  return <details className="rounded-lg border border-ink/20 bg-white p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Medidas y declaración {locked?"· Costos cerrados":""}</summary>
    <p className="my-2">Medí cada caja cerrada en cm. Completá las tres medidas de todos los productos para repartir el envío por volumen. Para impuestos, ingresá los USD declarados por unidad y el total del documento. Podés usar cada criterio por separado.</p>
    <fieldset disabled={locked||busy} className="min-w-0">
      {suggestion&&<div className="mb-3 flex flex-wrap gap-2">
        <button type="button" className="rounded border p-2" onClick={()=>{
          setValues(values.map((v,i)=>[...(suggestion.items[i].dims?.map(n=>String(n/10))??v.slice(0,3)),v[3]]));setMessage("");
        }}>Traer medidas de la biblioteca</button>
        {suggestion.items.some(i=>i.declared)&&<button type="button" className="rounded border p-2" onClick={()=>{
          setValues(values.map((v,i)=>[...v.slice(0,3),suggestion.items[i].declared?String(suggestion.items[i].declared!/100):v[3]]));if(suggestion.total)setTotal(String(suggestion.total/100));setMessage("");
        }}>Usar valores de referencia {suggestion.total?"· USD "+suggestion.total/100:"(parciales)"}</button>}
      </div>}
      <label>Total declarado en USD <input className="w-28 rounded border p-2" inputMode="decimal" value={total} onChange={e=>{setTotal(e.target.value);setMessage("");}}/></label>
      {values.map((v,i)=><div key={initial.items[i].productId} className="my-2 border-t border-ink/10 py-2">
        <strong>{initial.items[i].units} × {labels[i]}</strong>
        {suggestion?.items[i]?.dims && <p className="mb-1 text-xs">
          Biblioteca · {suggestion.items[i].dims?.map(mm=>mm/10).join(" × ")} cm · {suggestion.items[i].via
            ? <strong className="text-amber-900">Estimación por formato · {suggestion.items[i].via}</strong>
            : suggestion.items[i].url?"Medida publicada":"Medida personalizada"}
          {suggestion.items[i].url && <> · <a className="underline" href={suggestion.items[i].url} target="_blank" rel="noreferrer">Ver fuente</a></>}
        </p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{fields.map((field,j)=><label key={field} className="text-xs">{field}
          <input className="block w-full rounded border p-2 text-base" inputMode="decimal" value={v[j]} onChange={e=>{
            setValues(values.map((row,r)=>r===i?row.map((cell,c)=>c===j?e.target.value:cell):row));setMessage("");
          }}/></label>)}</div>
        {measured&&<p className="pt-1 text-xs">Envío del grupo · {(100*volumes[i]/volume).toFixed(2)}% {((usd??freight)!==null)&&<> · {usd!==null?"USD":"ARS"} {(((usd??freight)??0)*volumes[i]/volume/100).toFixed(2)}</>}</p>}
      </div>)}
      {useVolume&&!measured&&<p>Faltan medidas válidas en cm (hasta un decimal).</p>}
      {useTaxes&&<p>Detalle declarado · USD {Number.isFinite(declared)?(declared/100).toFixed(2):"—"} {mismatch&&"· Completá y verificá los importes."}</p>}
      {!locked&&measured&&<label className="block py-2"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Guardar las medidas corregidas en la biblioteca para futuros despachos</label>}
      {!locked&&<button type="button" disabled={busy||mismatch||(useVolume&&!measured)} className="mt-2 rounded bg-ink p-3 text-white disabled:opacity-40" onClick={save}>{busy?"Guardando…":"Guardar reparto del despacho"}</button>}
    </fieldset>
    <p role="status">{message}</p>
  </details>;
}
