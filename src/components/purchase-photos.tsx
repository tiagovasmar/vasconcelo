"use client";

import { useState } from "react";
import type { PhotoReview } from "@/features/importaciones/fotos";

const button = "min-h-11 rounded-lg bg-emerald px-4 text-sm font-semibold text-paper disabled:opacity-50";
const amount = (minor:number) => (minor/100).toLocaleString("es-AR",{minimumFractionDigits:2, maximumFractionDigits:2});

export function PurchasePhotos({disabled,occupied,onApply,onReading}:{
  disabled:boolean; occupied:boolean; onApply:(review:PhotoReview)=>void; onReading:(status:string|null)=>void;
}) {
  const [files,setFiles] = useState<File[]>([]);
  const [review,setReview] = useState<PhotoReview | null>(null);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(false);
  function add(batch:File[]) {
    if (!batch.length || disabled) return;
    const next = files.concat(batch);
    if (next.length > 6 || next.reduce((s,f)=>s+f.size,0)>4194304) {
      setError("No se agregaron esas fotos. Máximo 6 fotos y 4 MB en total."); return;
    }
    setFiles(next); setError(""); setReview(null);
  }
  async function read() {
    setLoading(true); onReading("Leyendo fotos…"); setError(""); setReview(null);
    try {
      const form = new FormData();
      files.forEach(file=>form.append("photos",file));
      const res = await fetch("/api/admin/compras/fotos",{method:"POST",body:form});
      const data = await res.json();
      if (res.ok) setReview(data);
      else setError(data?.error?.message ?? "No se pudieron leer las fotos.");
    } catch { setError("Falló la lectura. Reintentá con menos fotos."); }
    finally { setLoading(false); onReading(null); }
  }
  return <section className="space-y-2 rounded-lg border border-emerald/40 bg-emerald/5 p-3 text-sm"
    onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(Array.from(e.clipboardData.files));}}} tabIndex={0}>
    <h3 className="font-bold">Cargar compra desde fotos con IA</h3>
    <p>Elegí o pegá hasta 6 capturas en orden (4 MB en total). Al tocar «Leer con IA» se envían a Claude. Tapá datos personales o de tarjeta.</p>
    <input aria-label="Fotos de la compra" type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={disabled}
      className="block w-full file:mr-2 file:min-h-11 file:rounded-lg file:border file:px-3" onChange={e=>{add(Array.from(e.target.files ?? []));e.target.value="";}} />
    {files.map((file,i)=><div key={i} className="flex items-center gap-2"><span className="truncate">{i+1}. {file.name}</span>
      <button type="button" disabled={disabled} className="min-h-9 underline" onClick={()=>{setFiles(files.filter((_,k)=>i!==k));setReview(null);setError("");}}>Quitar</button></div>)}
    {!review && <button type="button" className={button} disabled={disabled || !files.length} onClick={read}>{loading?"Leyendo…":"Leer con IA"}</button>}
    {error && <p role="alert" className="text-vermilion">{error}</p>}
    {review && <div className="space-y-2 rounded-lg bg-paper p-3">
      <b>{review.supplier} · {review.date ?? "Sin fecha"} · {review.currency}</b>
      {review.references.length>0 && <p className="break-words text-xs">Pedidos · {review.references.join(", ")}</p>}
      {review.lines.map((l,i)=><div key={i} className="border-b border-ink/15 py-2">
        <p className="font-semibold">{l.name || l.original} {l.uncertain && <span className="text-vermilion">· Revisar</span>}</p>
        <p>{l.quantity ?? "?"} × {l.unitMinor ? amount(l.unitMinor) : "?"} {l.unitMinor && l.quantity ? " = "+amount(l.quantity*l.unitMinor) : ""}
          {!review.matches[i].productId && " · Elegí el producto abajo"}</p>
      </div>)}
      <p className="font-bold">{review.lines.reduce((s,l)=>s+(l.quantity??0),0)} u. · Suma {amount(review.sum)} {review.expected !== null && " · Total leído "+amount(review.expected)}</p>
      {review.warnings.map((w,i)=><p className="bg-gold/20 p-2" key={i}>{w}</p>)}
      {!!review.duplicates.length && <p role="alert" className="text-vermilion">Posible compra ya registrada · {review.duplicates.join(", ")}</p>}
      {occupied && <p>Al aplicar vas a reemplazar los artículos y datos de compra actuales, incluidos los gastos.</p>}
      <button className={button} type="button" disabled={disabled} onClick={()=>{
        if ((occupied || review.duplicates.length) && !window.confirm("¿Reemplazar el formulario con esta lectura? Revisá si ya cargaste esos pedidos.")) return;
        onApply(review);setReview(null);setFiles([]);
      }}>Pasar al formulario</button>
      <button type="button" className="ml-3 min-h-11 underline" onClick={()=>{setReview(null);setFiles([]);}}>Descartar</button>
    </div>}
  </section>;
}
