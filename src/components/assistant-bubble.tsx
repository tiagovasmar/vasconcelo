"use client";

import { useEffect, useRef, useState } from "react";
import { whatsappHref, type AssistantMode } from "@/features/asistente/modelo";
import { AssistantAvatar } from "./assistant-avatar";
import { AssistantChat } from "./assistant-chat";
import { ChatIcon } from "./icons";

/** Globo del asistente en la esquina de la tienda. Con el tope del mes alcanzado es solo un acceso a WhatsApp. */
export function AssistantBubble({ mode, whatsapp }: { mode: AssistantMode; whatsapp: string | null }) {
  const [open, setOpen] = useState(false);
  // Una vez abierto queda armado: cerrarlo o ver un producto no borra la conversación.
  const [started, setStarted] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const close = () => { setOpen(false); requestAnimationFrame(() => button.current?.focus()); };
  useEffect(() => { if (open) panel.current?.querySelector("textarea")?.focus(); }, [open]);
  const look = "asistente-globo fixed right-3 z-40 flex min-h-12 items-center gap-2 rounded-full bg-emerald px-4 text-sm font-bold text-paper shadow-[0_8px_24px_rgba(0,0,0,.3)] ring-2 ring-paper hover:bg-ink lg:right-6";

  if (mode === "whatsapp") return whatsapp ? <a href={whatsappHref(whatsapp, [])} target="_blank" rel="noopener noreferrer" className={look} data-testid="asistente-solo-whatsapp"><ChatIcon />WhatsApp</a> : null;
  return <>
    {!open && <button ref={button} type="button" className={look} aria-haspopup="dialog" data-testid="asistente-abrir" onClick={() => { setStarted(true); setOpen(true); }}><AssistantAvatar className="-ml-3 h-11 w-11" />Ayuda</button>}
    {started && <section ref={panel} role="dialog" aria-label="Asistente de la tienda" hidden={!open} data-testid="asistente-panel"
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className={`${open ? "flex" : "hidden"} fixed inset-x-0 bottom-0 z-[90] h-[min(85dvh,640px)] flex-col overflow-hidden rounded-t-2xl bg-paper pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_40px_rgba(0,0,0,.35)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:h-[min(80dvh,600px)] sm:w-[400px] sm:rounded-2xl`}>
      <header className="flex items-center justify-between bg-ink py-1.5 pl-3 pr-1 text-paper"><h2 className="flex items-center gap-2.5 text-sm font-bold"><AssistantAvatar className="h-10 w-10" />Asistente automático</h2>
        <button type="button" onClick={close} aria-label="Cerrar el chat" className="grid h-11 w-11 place-items-center text-2xl leading-none hover:text-gold">×</button></header>
      <AssistantChat whatsapp={whatsapp} onNavigate={() => { if (window.matchMedia("(max-width: 639px)").matches) setOpen(false); }} />
    </section>}
  </>;
}
