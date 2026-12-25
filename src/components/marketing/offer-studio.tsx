"use client";

import { MoneyField } from "@/components/money-field";
import { useEffect, useRef, useState } from "react";
import type { StoryItem } from "@/features/marketing/tipos";
import { preparePhoto } from "./foto";
import { SaveImages, useTouchDevice } from "./save-images";

const field = "mt-1 block min-h-11 w-full rounded-lg border border-ink/25 bg-white px-3 py-2 text-base font-normal";
const button = "min-h-11 rounded-lg bg-emerald px-4 py-2 text-sm font-bold text-white disabled:opacity-40";
const statuses = { disponible:"En stock", proximamente:"Próximamente", agotado:"Agotado", "sin-confirmar":"Sin confirmar", vendido:"Vendido", reservado:"Reservado", borrador:"Borrador" };
const parse = (s: string) => /^\d{1,9}([.,]\d{1,2})?$/.test(s.trim()) ? Math.round(Number(s.replace(",","."))*100) : 0;
function amount(n:number) { return (n/100).toLocaleString("es-AR",{ maximumFractionDigits:2 }); }

export function OfferStudio({products,provider}:{products:StoryItem[];provider:{configured:boolean;simulated:boolean}}) {
  const phone = useTouchDevice();
  const [saving, setSaving] = useState<File[] | null>(null);
  const [query,setQuery] = useState("");
  const [key,setKey] = useState(products.find(p=>p.imageSrc && p.priceArsMinor)?.key);
  const product=products.find(p=>p.key===key);
  const [currency,setCurrency]=useState("ARS");
  const [original,setOriginal]=useState<string|null>(null);
  const [sale,setSale]=useState("");
  const [discount,setDiscount]=useState("");
  const [headline,setHeadline]=useState("Oferta del grupo");
  const [caption,setCaption]=useState("Escribinos por privado para reservar la tuya.");
  const [brief,setBrief]=useState("Oferta especial para coleccionistas del grupo de WhatsApp");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [photo,setPhoto]=useState<{key:string;image:HTMLImageElement|null}|null>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const list=currency==="ARS"?product?.priceArsMinor:product?.priceUsdMinor;
  const before=original===null?list??0:parse(original);
  const after=parse(sale);
  const valid=before>after && after>0;
  const money=(currency==="ARS"?"$ ":"US$ ");
  const previous=money+amount(before), current=money+amount(after);
  const status=product?statuses[product.status]:"";
  const label=product?.title ?? "";
  const pct=valid?Math.floor(100*(before-after)/before):0;
  const message=[headline,label,status,"Antes "+previous+" · Ahora "+current,caption,"vasconcelo.shop"].join("\n");
  const ready=!!product && valid && !!headline.trim() && photo?.key===product.key && !!photo.image;

  useEffect(()=>{
    if (!product) return;
    let cancelled=false, url="";
    async function load(p: StoryItem) {
      try {
        if (!p.imageSrc || !p.imageAuthorized) throw Error();
        const prepared=await preparePhoto(p.imageSrc);
        url=prepared.src;
        if(cancelled) { URL.revokeObjectURL(url); return; }
        const image=new Image(); image.src=url; await image.decode();
        if(!cancelled) setPhoto({key:p.key,image});
      } catch { if(!cancelled) setPhoto({key:p.key,image:null}); }
    }
    void load(product);
    return ()=>{cancelled=true;if(url)URL.revokeObjectURL(url);};
  },[product]);

  useEffect(()=>{
    const ctx=canvas.current?.getContext("2d");
    if(!ctx || !product) return;
    let cancelled=false;
    const draw=(c:CanvasRenderingContext2D)=>{
      if(cancelled) return;
      const gold="#e6c677", cream="#fff9e9", dark="#073b2e";
      const g=c.createLinearGradient(0,0,1080,1080);g.addColorStop(0,"#071c16");g.addColorStop(.65,"#0a513d");g.addColorStop(1,"#021b14");
      c.fillStyle=g;c.fillRect(0,0,1080,1080);
      c.save();c.transform(1,0,-.32,1,0,0);c.fillStyle="#ffffff09";for(let x=0;x<1600;x+=80)c.fillRect(x,0,3,1080);c.restore();
      const display=getComputedStyle(document.documentElement).getPropertyValue("--font-anton")||"Impact";
      const sans=getComputedStyle(document.documentElement).getPropertyValue("--font-figtree")||"sans-serif";
      function text(t:string,x:number,y:number,size:number,width:number,color:string,bold=false){
        c.font=bold?"800 "+size+"px "+sans:size+"px "+display;c.fillStyle=color;c.fillText(t,x,y,width);
      }
      text("VASCONCELO",60,88,54,345,cream);text("TCG   /   WHATSAPP",670,80,30,344,gold,true);
      c.fillStyle=gold;c.fillRect(60,118,960,3);
      text(headline.toUpperCase(),55,259,133,970,cream);
      c.fillStyle=cream;c.beginPath();c.roundRect(60,307,458,513,26);c.fill();
      const img=photo && photo.key===key?photo.image:null;
      if(img){const s=Math.min(407/img.width,462/img.height);c.drawImage(img,289-img.width*s/2,564-img.height*s/2,img.width*s,img.height*s);}
      else text("FOTO DEL PRODUCTO",106,576,36,365,dark,true);
      text(status.toUpperCase(),568,365,34,440,gold,true);
      text("ANTES",568,469,31,430,cream,true);text(before?previous:"—",568,546,65,440,cream,true);
      c.fillStyle="#ff8061";if(before)c.fillRect(562,520,Math.min(444,c.measureText(previous).width+12),8);
      text("AHORA",568,634,31,430,gold,true);text(valid?current:"—",565,749,114,460,cream);
      if(pct)text(pct+"% DE DESCUENTO",568,813,36,440,gold,true);
      text(label.toUpperCase(),60,916,57,956,cream);
      c.fillStyle=gold;c.fillRect(0,969,1080,111);
      text("VASCONCELO.SHOP",60,1040,40,435,dark);text("RESERVÁ POR PRIVADO",535,1037,35,490,dark,true);
    };
    draw(ctx);void document.fonts.ready.then(()=>draw(ctx));
    return ()=>{cancelled=true;};
  },[key,photo,product,headline,before,previous,current,pct,label,status,valid]);

  async function suggest(){
    if(!product || busy) return;
    setBusy(true);setNotice("");
    try {
      const response=await fetch("/api/admin/marketing/ofertas",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({product:label,brief})});
      const data=await response.json();
      if(!response.ok) throw Error();
      setHeadline(data.headline);setCaption(data.caption);
      setNotice("Revisá el texto antes de compartir.");
    }catch{setNotice("No se pudo generar el texto. Probá otra vez o editalo a mano.");}finally{setBusy(false);}
  }

  return <main className="mx-auto max-w-[1680px] px-4 py-6">
    <h1 className="text-2xl font-bold">Oferta para WhatsApp</h1>
    <p className="mb-5 text-sm">El descuento solo se aplica a la imagen. El catálogo conserva sus precios.</p>
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="min-w-0 space-y-3 rounded-xl border border-ink/15 bg-white p-4 text-sm font-semibold">
        <label className="block">Producto<input className={field} placeholder="Buscar por nombre o código" value={query} onChange={e=>setQuery(e.target.value)} /></label>
        <select className={field} disabled={busy} value={key??""} aria-label="Producto para la oferta" onChange={e=>{setKey(e.target.value);setSale("");setDiscount("");setOriginal(null);setCaption("Escribinos por privado para reservar la tuya.");setHeadline("Oferta del grupo");setNotice("");}}>
          {products.filter(p=>p.key===key||[p.title,p.id].join(" ").toLowerCase().includes(query.toLowerCase())).map(p=><option key={p.key} value={p.key}>{statuses[p.status]} · {p.title}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <label>Moneda<select className={field} value={currency} onChange={e=>{setCurrency(e.target.value);setOriginal(null);setSale("");setDiscount("");}}><option>ARS</option><option>USD</option></select></label>
          <label>Precio anterior<MoneyField currency={currency}><input className={field} inputMode="decimal" value={original??(list?String(list/100):"")} onChange={e=>{setOriginal(e.target.value);setDiscount("");}}/></MoneyField></label>
          <label>Precio de oferta<MoneyField currency={currency}><input className={field} inputMode="decimal" placeholder="Ej. 45000" value={sale} onChange={e=>{setSale(e.target.value);setDiscount("")}}/></MoneyField></label>
          <label>Descuento (%)<input className={field} type="number" min="1" max="99" placeholder="Ej. 15" value={discount} onChange={e=>{setDiscount(e.target.value);const n=Number(e.target.value);setSale(n>0&&n<100?String(Math.round(before*(100-n)/100)/100):"");}}/></label>
        </div>
        {sale&&!valid&&<p role="alert">Ingresá una oferta positiva menor al precio anterior, sin separar los miles.</p>}
        <div className="space-y-2 rounded-lg bg-paper p-3">
          <label>¿Qué querés anunciar?<textarea className={field} maxLength={500} value={brief} onChange={e=>setBrief(e.target.value)}/></label>
          <button className={button} onClick={suggest} disabled={!provider.configured||busy||!brief.trim()||!product}>{busy?"Preparando…":"Proponer texto con Claude"}</button>
          <p className="text-xs font-normal">{provider.simulated?"Prueba local con texto simulado.":provider.configured?"Se envían solo el nombre del producto y tu indicación a Claude.":"Claude sin configurar. Podés escribir el texto igualmente."}</p>
        </div>
        <label className="block">Título de la placa<input className={field} value={headline} maxLength={28} onChange={e=>setHeadline(e.target.value)}/></label>
        <label className="block">Mensaje para acompañarla<textarea className={field} value={caption} onChange={e=>setCaption(e.target.value)}/></label>
      </section>
      <section className="min-w-0 space-y-3">
        <canvas className="w-full rounded-xl" width="1080" height="1080" ref={canvas} aria-label="Vista previa de la oferta" />
        {photo?.key===key && !photo?.image && <p>Elegí un producto con foto disponible.</p>}
        {saving && <SaveImages files={saving} close={() => setSaving(null)} />}
        <div className="flex flex-wrap gap-2">{phone && <button className={button} disabled={!ready} onClick={() => canvas.current!.toBlob((blob) => { if (blob) setSaving([new File([blob], "oferta-" + product?.id + ".png", { type: "image/png" })]); else setNotice("No se pudo preparar la imagen."); }, "image/png")}>Guardar imagen</button>}<button className={button} disabled={!ready} onClick={()=>{const a=document.createElement("a");a.href=canvas.current!.toDataURL("image/png");a.download="oferta-"+product?.id+".png";a.click();}}>Descargar PNG</button>
        <button className={button} disabled={!ready} onClick={async()=>{try{await navigator.clipboard.writeText(message);setNotice("Mensaje copiado.");}catch{setNotice("Seleccioná el mensaje de abajo para copiarlo.");}}}>Copiar mensaje</button></div>
        <p role="status">{notice}</p>{ready&&<p className="whitespace-pre-line rounded-xl bg-white p-4 text-sm">{message}</p>}
      </section>
    </div>
  </main>;
}
