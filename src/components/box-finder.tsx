"use client";
import { useState } from "react";
import Link from "next/link";
import { formatARS } from "@/lib/format";
import { SafeImage } from "./safe-image";

type Box = { slug:string; title:string; game:string; lang:string; price:number; photo?:string; stock:boolean };
export function BoxFinder({ boxes }: { boxes:Box[] }) {
  const games = [...new Set(boxes.map(b=>b.game))];
  const [game, choose] = useState(games[0]);
  const [lang, language] = useState("Todos");
  const [budget, amount] = useState(200000);
  const [active, start] = useState(false);
  if (!boxes.length) return null;
  const limit = Math.max(200000, ...boxes.map(b=>Math.ceil(b.price/1000000)*10000));
  const matches=boxes.filter(b=>b.game===game && (lang==="Todos"||lang===b.lang) && b.price<=budget*100)
    .sort((a,b)=>Number(b.stock)-Number(a.stock)||b.price-a.price).slice(0,3);
  const images=boxes.filter(b=>b.photo).slice(0,3);
  return <section id="recomendador" className="finder mx-auto grid max-w-[1280px] items-center gap-6 px-4 py-10 sm:px-8 md:grid-cols-2">
    <div><p className="eyebrow text-emerald">Recomendador de cajas</p><h2 className="display my-3 text-4xl">¿Qué caja abrirías?</h2>
    {!active ? <><p>Elegí tu juego, idioma y presupuesto para encontrar hasta tres opciones.</p>
    <button className="mt-5 rounded-lg bg-emerald px-6 py-3 font-bold text-white" onClick={()=>start(true)}>Probar el test →</button></> :
    <><div className="flex flex-wrap gap-2">{games.map(g=><button key={g} aria-pressed={game===g} onClick={()=>{choose(g);language("Todos")}}>{g}</button>)}</div>
    <div className="my-4 flex flex-wrap gap-2">{["Todos",...new Set(boxes.filter(b=>b.game===game).map(b=>b.lang))].map(l=><button key={l} aria-pressed={lang===l} onClick={()=>language(l)}>{l}</button>)}</div>
    <label>Hasta <b>{formatARS(budget*100)}</b><input className="mt-2 block w-full accent-emerald" type="range" min={0} step={5000} max={limit} value={budget} onChange={e=>amount(Number(e.target.value))}/></label></>}</div>
    {!active?<div className="flex justify-center">{images.map((b,i)=><div key={b.slug} className="relative aspect-square w-[30%] drop-shadow-lg" style={{transform:"rotate("+((i-1)*12)+"deg)"}}><SafeImage fallback={null} src={b.photo!} fill sizes="180px" alt="" className="object-contain"/></div>)}</div>:
    <div aria-live="polite">{matches.length===0&&"Probá otro idioma o aumentá el presupuesto."}{matches.map(b=><Link className="my-2 flex items-center gap-3 rounded-xl bg-white p-3 hover:shadow-md" key={b.slug} href={"/productos/"+b.slug}>{b.photo&&<SafeImage fallback={null} src={b.photo} width={68} height={68} className="size-16 object-contain" alt=""/>}<span className="flex-1 text-sm"><b>{b.title}</b><br/>{b.stock?"En stock":"Próximamente"} · {formatARS(b.price)}</span>→</Link>)}</div>}
  </section>
}
