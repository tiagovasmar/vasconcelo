"use client";

import { useRef, useState } from "react";

type Shot = { src: string; alt: string; width: number; height: number; label: string };

/**
 * Galería de una carta con zoom real: se abre a pantalla completa y se puede ampliar al 100–300 % y recorrer arrastrando o con las barras, para revisar
 * la carta, la cápsula y la etiqueta. Muestra la foto tal como se publicó (sin retoques).
 */
export function SingleZoom({ shots }: { shots: Shot[] }) {
  const [active, setActive] = useState(0);
  const [scale, setScale] = useState(1);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = shots[active];
  if (!current) return null;
  return (
    <div>
      <button type="button" onClick={() => { setScale(1); dialog.current?.showModal(); }} className="group relative block w-full overflow-hidden border border-ink/20 bg-[#f4f1ea]" aria-haspopup="dialog" aria-label={`Ampliar: ${current.alt}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={current.src} alt={current.alt} width={current.width} height={current.height} className="mx-auto aspect-[3/4] max-h-[72vh] w-auto object-contain" />
        <span className="absolute bottom-2 right-2 bg-ink px-3 py-2 text-sm font-semibold text-paper group-hover:bg-emerald">⤢ Ampliar</span>
      </button>
      <p className="mt-1.5 text-xs text-ink/70" data-testid="single-foto-etiqueta">{current.label}</p>
      {shots.length > 1 && (
        <ul className="mt-2 flex gap-2" aria-label="Fotos">
          {shots.map((s, i) => (
            <li key={s.src}>
              <button type="button" onClick={() => setActive(i)} aria-pressed={i === active} aria-label={`Ver ${s.alt}`} className={`block h-20 w-15 overflow-hidden border-2 bg-[#f4f1ea] ${i === active ? "border-ink" : "border-transparent opacity-70"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.src} alt="" className="h-full w-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <dialog ref={dialog} aria-label={`Foto ampliada: ${current.alt}`} onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }}
        className="m-0 h-dvh max-h-none w-screen max-w-none bg-ink/95 p-0 backdrop:bg-ink/80">
        <div className="flex items-center justify-between gap-2 bg-paper px-3 py-2">
          <p className="min-w-0 truncate text-sm font-semibold">{current.alt}</p>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => setScale((s) => Math.max(1, s - 0.5))} aria-label="Alejar" className="h-11 w-11 border border-ink text-xl">−</button>
            <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">{Math.round(scale * 100)}%</span>
            <button type="button" onClick={() => setScale((s) => Math.min(3, s + 0.5))} aria-label="Acercar" className="h-11 w-11 border border-ink text-xl">+</button>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Cerrar" className="ml-2 h-11 w-11 border border-ink text-xl">×</button>
          </div>
        </div>
        <div className="h-[calc(100dvh-3.75rem)] overflow-auto" data-testid="single-zoom-area">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={current.src} alt={current.alt} onDoubleClick={() => setScale((s) => (s >= 3 ? 1 : s + 1))}
            style={{ width: scale === 1 ? undefined : `${scale * 100}%`, maxWidth: scale === 1 ? "100%" : "none" }}
            className={`mx-auto block ${scale === 1 ? "h-full w-auto object-contain" : "h-auto"}`} />
        </div>
      </dialog>
    </div>
  );
}
