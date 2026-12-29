"use client";

import { useEffect, useRef, useState } from "react";
import { whatsappHref, type AssistantMode } from "@/features/asistente/modelo";
import { AssistantAvatar } from "./assistant-avatar";
import { AssistantChat } from "./assistant-chat";


export function AssistantBubble({ group, whatsapp }: { group: string | null; whatsapp: string | null }) {
  const [mode, setMode] = useState<AssistantMode | null>(null);
  function show() {
    setOpen(true);
    if (started) return;
    setStarted(true);
    fetch("/api/asistente", { cache: "no-store", signal: AbortSignal.timeout(8000) })
      .then(r => r.json()).then(data => setMode(data?.mode === "chat" ? "chat" : "whatsapp"))
      .catch(() => setMode("whatsapp"));
  }
  const [open, setOpen] = useState(false);
  // Una vez abierto queda armado: cerrarlo o ver un producto no borra la conversación.
  const [started, setStarted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const close = () => { setOpen(false); requestAnimationFrame(() => button.current?.focus()); };
  useEffect(() => { if (open) panel.current?.querySelector("button")?.focus(); }, [open]);
  const look = "asistente-globo fixed right-3 z-40 flex min-h-12 items-center gap-2 rounded-full bg-emerald px-4 text-sm font-bold text-paper shadow-[0_8px_24px_rgba(0,0,0,.3)] ring-2 ring-paper hover:bg-ink lg:right-6";


  return <>
    {!open && <button ref={button} type="button" className={look} aria-haspopup="dialog" data-testid="asistente-abrir" onClick={show}><AssistantAvatar className="-ml-3 h-11 w-11" />Asistente</button>}
    {started && <section ref={panel} role="dialog" aria-label="Asistente de la tienda" hidden={!open} data-testid="asistente-panel"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className={`${open ? "flex" : "hidden"} fixed inset-x-0 bottom-0 z-[90] h-[min(85dvh,640px)] flex-col overflow-hidden rounded-t-2xl bg-paper pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_40px_rgba(0,0,0,.35)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[min(80dvh,600px)] sm:w-[400px] sm:rounded-2xl`}>
      <header className="flex items-center justify-between bg-ink py-1.5 pl-3 pr-1 text-paper"><h2 className="flex items-center gap-2.5 text-sm font-bold"><AssistantAvatar className="h-10 w-10" />Asistente automático</h2>
        <button type="button" onClick={close} aria-label="Cerrar el chat" className="grid h-11 w-11 place-items-center text-2xl leading-none hover:text-gold">×</button></header>
      {group && <a href={group} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="bg-gold p-3 text-center text-sm font-bold text-ink">Unirme al grupo de WhatsApp ↗</a>}
      {mode === null ? <p role="status" className="p-5 text-ink">Abriendo el asistente…</p> : mode !== "chat" ? <div className="flex flex-1 flex-col gap-3 overflow-auto p-4 text-ink">
        <p className="font-bold">¿Con qué te ayudo?</p>
        {[
          ["¿Qué puedo retirar hoy?", "En stock encontrás los productos disponibles para entrega inmediata.", "/sellados?juego=todos&disp=stock", "Ver disponibles"],
          ["¿Cómo reservo una caja?", "Elegí un próximo ingreso y abrí su ficha para reservar o consultar disponibilidad.", "/proximamente", "Ver próximos ingresos"],
          ["¿Qué caja me conviene?", "Elegí juego, idioma y presupuesto para comparar hasta tres opciones.", "/#recomendador", "Elegir mi caja"],
          ["¿Cómo compro por mayor?", "Combiná cajas en el catálogo mayorista y calculá tu ganancia antes de pedir.", "/mayorista-directo", "Ver mayorista"],
          ["¿Cómo pago y recibo mi pedido?", "Podés coordinar el retiro en Ramos Mejía o elegir envío a domicilio.", "/como-comprar", "Ver pagos y entregas"],
        ].map(([q,a,url,label])=><details key={url} className="rounded-xl bg-white p-3 text-sm">
          <summary className="cursor-pointer font-bold">{q}</summary><p className="my-2">{a}</p>
          <a href={url} onClick={()=>setOpen(false)} className="font-bold text-emerald underline">{label} →</a>
        </details>)}
        {whatsapp && <a href={whatsappHref(whatsapp, [])} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-emerald p-3 text-center font-bold text-white">Hablar por WhatsApp</a>}
      </div> : <AssistantChat whatsapp={whatsapp} onNavigate={() => { if (window.matchMedia("(max-width: 639px)").matches) setOpen(false); }} />}
    </section>}
  </>;
}
