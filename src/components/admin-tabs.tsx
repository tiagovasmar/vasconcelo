"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type AdminTab = { id: string; label: string; content: ReactNode; badge?: string };

/**
 * Pestañas del panel: reemplazan los desplegables apilados dentro de una tarjeta. Todos los paneles quedan montados (los formularios conservan lo escrito
 * al cambiar de pestaña) y solo se ve el elegido. Flechas izquierda/derecha, Inicio y Fin mueven el foco entre pestañas.
 */
export function AdminTabs({ tabs, initial, label }: { tabs: AdminTab[]; initial?: string; label: string }) {
  const base = useId();
  const [current, setCurrent] = useState(initial && tabs.some((t) => t.id === initial) ? initial : tabs[0]?.id);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const ids = useRef(tabs.map((t) => t.id));
  // Un enlace con ancla (#recepcion, #id-del-despacho) abre la pestaña que la contiene.
  useEffect(() => {
    const open = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const el = hash ? document.getElementById(hash) : null;
      const panel = el?.closest<HTMLElement>("[role=tabpanel]");
      const tab = panel ? ids.current.find((id) => panel.id === `${base}-panel-${id}`) : undefined;
      if (!tab) return;
      setCurrent(tab);
      requestAnimationFrame(() => el?.scrollIntoView({ block: "start" }));
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [base]);
  function onKey(e: React.KeyboardEvent, index: number) {
    const next = e.key === "ArrowRight" ? index + 1 : e.key === "ArrowLeft" ? index - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const i = (next + tabs.length) % tabs.length;
    setCurrent(tabs[i].id);
    refs.current[i]?.focus();
  }
  return <div className="mt-4">
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-ink/15">
      {tabs.map((t, i) => {
        const selected = t.id === current;
        return <button key={t.id} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`${base}-tab-${t.id}`} aria-selected={selected}
          aria-controls={`${base}-panel-${t.id}`} tabIndex={selected ? 0 : -1} onClick={() => setCurrent(t.id)} onKeyDown={(e) => onKey(e, i)}
          className={`min-h-11 shrink-0 whitespace-nowrap rounded-t-lg px-3 text-sm font-semibold ${selected ? "border-b-2 border-emerald bg-emerald/10 text-ink" : "text-ink/70 hover:bg-paper-2"}`}>
          {t.label}{t.badge && <span className="ml-1.5 rounded-full bg-gold/40 px-1.5 text-xs">{t.badge}</span>}
        </button>;
      })}
    </div>
    {tabs.map((t) => <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`} hidden={t.id !== current} className="pt-3">
      {t.content}
    </div>)}
  </div>;
}
