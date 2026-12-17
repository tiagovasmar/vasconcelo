"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { boxToOriginal, boxToView, FINE_LIMIT, joinRotation, splitRotation } from "@/lib/crop-geometry";

/**
 * Recorte MANUAL de una foto (singles e historias). Se marca el recuadro arrastrando sobre la foto (moverlo desde adentro, cambiarle el tamaño
 * desde las esquinas o los lados, o dibujar uno nuevo desde afuera), se gira de a 90° (la foto se muestra ya girada), se endereza de a 0,1° y se
 * ve el resultado al lado.
 * Con teclado: flechas mueven el recuadro; con Mayús, lo agrandan o achican. Coordenadas en fracciones 0–1 de la foto (las mismas que guarda
 * el servidor). Nada se guarda hasta «Aplicar».
 */
export type CropBox = { x: number; y: number; w: number; h: number };
type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw" | "new";

const MIN = 0.04;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const FULL: CropBox = { x: 0, y: 0, w: 1, h: 1 };

function normalize(b: CropBox): CropBox {
  const x = clamp(b.x, 0, 1 - MIN), y = clamp(b.y, 0, 1 - MIN);
  return { x, y, w: clamp(b.w, MIN, 1 - x), h: clamp(b.h, MIN, 1 - y) };
}

/** Dibuja el resultado (recorte + giro, con el lienzo agrandado como hace el servidor) en un canvas. */
export function renderCrop(img: HTMLImageElement, box: CropBox, rotation: number, maxSide: number, canvas = document.createElement("canvas")) {
  const sw = Math.max(1, Math.round(box.w * img.naturalWidth)), sh = Math.max(1, Math.round(box.h * img.naturalHeight));
  const rad = (rotation * Math.PI) / 180;
  const rw = Math.abs(sw * Math.cos(rad)) + Math.abs(sh * Math.sin(rad));
  const rh = Math.abs(sw * Math.sin(rad)) + Math.abs(sh * Math.cos(rad));
  const scale = Math.min(1, maxSide / Math.max(rw, rh));
  canvas.width = Math.max(1, Math.round(rw * scale));
  canvas.height = Math.max(1, Math.round(rh * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, box.x * img.naturalWidth, box.y * img.naturalHeight, sw, sh, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
  return canvas;
}

/** Copia de la foto girada `quarter` vueltas de 90° en sentido horario, para marcar el recuadro sobre la foto derecha. */
function quarterTurned(img: HTMLImageElement, quarter: number, maxSide = 2400): string {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = quarter % 2 ? h : w;
  canvas.height = quarter % 2 ? w : h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarter * Math.PI) / 2);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas.toDataURL("image/jpeg", 0.92);
}

/** Abre una imagen para dibujarla en un canvas (mismo origen o data URI: el canvas no queda «contaminado»). */
export function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo abrir la foto."));
    img.src = src;
  });
}

/** Aplica recorte + giro a una imagen y devuelve un PNG (data URI) con fondo transparente donde gira. */
export async function croppedDataUrl(src: string, crop: CropBox | null, rotation: number, maxSide = 2000): Promise<string> {
  const img = await loadImageEl(src);
  return renderCrop(img, crop ?? FULL, rotation, maxSide).toDataURL("image/png");
}

export function CropEditor({ src, title, initialCrop, initialRotation = 0, onApply, onCancel, onAi, aiLabel = "Recortar con IA" }: {
  src: string;
  title: string;
  initialCrop: CropBox | null;
  initialRotation?: number;
  onApply: (crop: CropBox | null, rotation: number) => void | Promise<void>;
  onCancel: () => void;
  /** Pide el recuadro a la IA (sin guardar): el editor lo muestra para ajustarlo antes de aplicar. */
  onAi?: () => Promise<{ crop: CropBox | null; rotation: number; note?: string | null }>;
  aiLabel?: string;
}) {
  const start = splitRotation(initialRotation);
  // `box` está en fracciones de la foto como se ve (girada `quarter` vueltas); al aplicar se pasa a la foto original.
  const [quarter, setQuarter] = useState(start.quarter);
  const [fine, setFine] = useState(start.fine);
  const [box, setBox] = useState<CropBox>(initialCrop ? normalize(boxToView(initialCrop, start.quarter)) : FULL);
  const [viewSrc, setViewSrc] = useState<string | null>(start.quarter ? null : src);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; start: { x: number; y: number }; box: CropBox } | null>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [onCancel]);

  // Vueltas de 90°: se muestra una copia girada de la foto (la original no cambia).
  useEffect(() => {
    if (!quarter) return;
    let alive = true;
    loadImageEl(src).then((img) => { if (alive) setViewSrc(quarterTurned(img, quarter)); }).catch(() => { if (alive) setNote("No se pudo girar la vista de la foto."); });
    return () => { alive = false; };
  }, [src, quarter]);

  useEffect(() => {
    if (!loaded || !imgRef.current || !previewRef.current) return;
    renderCrop(imgRef.current, box, fine, 320, previewRef.current);
  }, [box, fine, loaded, viewSrc]);

  const turn = (dir: 1 | -1) => {
    const next = (quarter + dir + 4) % 4;
    setBox((b) => normalize(boxToView(boxToOriginal(b, quarter), next)));
    setLoaded(false);
    setViewSrc(next ? null : src);
    setQuarter(next);
  };
  const nudge = (d: number) => setFine((f) => Math.round(Math.min(45, Math.max(-45, f + d)) * 10) / 10);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = imgRef.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };

  /** Empieza a arrastrar: el elemento dice qué parte se agarró (`data-handle`). */
  const onDown = (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = (e.currentTarget.dataset.handle ?? "new") as Handle;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const p = point(e);
    drag.current = { handle, start: p, box: handle === "new" ? { x: p.x, y: p.y, w: 0, h: 0 } : box };
  };
  const onMove = useCallback((e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    const b = d.box;
    let next: CropBox;
    if (d.handle === "move") next = { ...b, x: clamp(b.x + dx, 0, 1 - b.w), y: clamp(b.y + dy, 0, 1 - b.h) };
    else if (d.handle === "new") next = { x: Math.min(d.start.x, p.x), y: Math.min(d.start.y, p.y), w: Math.abs(dx), h: Math.abs(dy) };
    else {
      let { x, y } = b, x2 = b.x + b.w, y2 = b.y + b.h;
      if (d.handle.includes("w")) x = clamp(b.x + dx, 0, x2 - MIN);
      if (d.handle.includes("e")) x2 = clamp(b.x + b.w + dx, x + MIN, 1);
      if (d.handle.includes("n")) y = clamp(b.y + dy, 0, y2 - MIN);
      if (d.handle.includes("s")) y2 = clamp(b.y + b.h + dy, y + MIN, 1);
      next = { x, y, w: x2 - x, h: y2 - y };
    }
    setBox(d.handle === "new" && (next.w < MIN || next.h < MIN) ? { ...next, w: Math.max(next.w, MIN), h: Math.max(next.h, MIN) } : next);
  }, []);
  const onUp = () => { if (drag.current) setBox((b) => normalize(b)); drag.current = null; };

  const onBoxKey = (e: React.KeyboardEvent) => {
    const step = e.altKey ? 0.002 : 0.01;
    const k: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = k[e.key];
    if (!m) return;
    e.preventDefault();
    setBox((b) => normalize(e.shiftKey ? { ...b, w: b.w + m[0], h: b.h + m[1] } : { ...b, x: clamp(b.x + m[0], 0, 1 - b.w), y: clamp(b.y + m[1], 0, 1 - b.h) }));
  };

  const ai = async () => {
    if (!onAi) return;
    setBusy(true); setNote(null);
    try {
      const r = await onAi();
      if (r.crop) { setBox(normalize(boxToView(r.crop, quarter))); setFine(r.rotation); setNote(r.note ? `IA: ${r.note}` : "La IA marcó el recuadro: ajustalo si hace falta y apretá «Aplicar»."); }
      else setNote(r.note ?? "La IA no encontró el producto: marcá el recuadro a mano.");
    } catch (e) { setNote((e as Error).message); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true);
    try { await onApply(box.w >= 0.999 && box.h >= 0.999 ? null : normalize(boxToOriginal(normalize(box), quarter)), joinRotation(quarter, fine)); } finally { setBusy(false); }
  };

  const pct = (n: number) => `${n * 100}%`;
  const handles: Array<[Handle, string, string]> = [
    ["nw", "left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize", "Esquina superior izquierda"],
    ["ne", "right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize", "Esquina superior derecha"],
    ["sw", "left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize", "Esquina inferior izquierda"],
    ["se", "right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize", "Esquina inferior derecha"],
    ["n", "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize", "Borde superior"],
    ["s", "left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize", "Borde inferior"],
    ["w", "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize", "Borde izquierdo"],
    ["e", "right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize", "Borde derecho"],
  ];

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/70 p-0 sm:items-center sm:p-4" role="presentation" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="recorte-titulo" data-testid="recorte-manual"
        className="flex max-h-[100dvh] w-full max-w-5xl flex-col overflow-auto rounded-t-2xl bg-white p-4 shadow-2xl outline-none sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="recorte-titulo" className="text-lg font-semibold">{title}</h2>
            <p className="text-xs text-ink/70">Arrastrá el recuadro o sus bordes; desde afuera dibujás uno nuevo. Flechas: mover · Mayús + flechas: tamaño. Usá la cuadrícula del recuadro para enderezar.</p>
          </div>
          <button type="button" onClick={onCancel} className="min-h-10 rounded-lg px-3 text-xl leading-none" aria-label="Cerrar sin guardar">×</button>
        </div>
        <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
          <div className="flex min-w-0 select-none overflow-hidden items-center justify-center rounded-lg bg-[repeating-conic-gradient(#e7e3da_0_25%,#f6f3ec_0_50%)] bg-[length:20px_20px] p-3">
            <div className="relative inline-block min-w-0 touch-none" data-handle="new" onPointerDown={onDown}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {viewSrc ? <img ref={imgRef} src={viewSrc} alt="Foto a recortar" draggable={false} onLoad={() => setLoaded(true)} className="block max-h-[43dvh] max-w-full md:max-h-[58dvh]" />
                : <p className="p-8 text-sm" role="status">Girando la foto…</p>}
              {loaded && (
                <div tabIndex={0} role="group" aria-label="Recuadro de recorte" onKeyDown={onBoxKey} data-handle="move" onPointerDown={onDown} data-testid="recorte-recuadro"
                  className="absolute cursor-move border-2 border-gold outline-none focus-visible:ring-4 focus-visible:ring-gold"
                  style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h), boxShadow: "0 0 0 9999px rgba(10,20,15,.55)" }}>
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }, (_, i) => <span key={i} className="border border-white/30" />)}
                  </div>
                  {handles.map(([h, cls, label]) => (
                    <span key={h} aria-label={label} data-handle={h} onPointerDown={onDown} className={`absolute size-5 rounded-full border-2 border-ink bg-gold sm:size-4 ${cls}`} />
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="grid grid-cols-[30%_1fr] items-center gap-2 md:block md:space-y-3">
            <div className="row-span-3 self-start">
              <p className="text-xs font-semibold">Resultado</p>
              <div className="mt-1 flex min-h-24 items-center md:min-h-40 justify-center rounded-lg bg-[repeating-conic-gradient(#e7e3da_0_25%,#f6f3ec_0_50%)] bg-[length:16px_16px] p-2">
                <canvas ref={previewRef} className="max-h-32 max-w-full md:max-h-72" aria-label="Vista previa del recorte" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2 text-sm" role="group" aria-label="Girar de a 90 grados">
              <button type="button" onClick={() => turn(-1)} disabled={busy} className="min-h-10 flex-1 rounded border border-ink/30 px-2 font-semibold" data-testid="recorte-girar-izq">↺ 90°</button>
              <button type="button" onClick={() => turn(1)} disabled={busy} className="min-h-10 flex-1 rounded border border-ink/30 px-2 font-semibold" data-testid="recorte-girar-der">↻ 90°</button>
            </div>
            <label className="block text-sm">Enderezar: <span className="tabular-nums" data-testid="recorte-fino">{fine.toFixed(1)}°</span>
              <input type="range" min={-FINE_LIMIT} max={FINE_LIMIT} step={0.1} value={Math.max(-FINE_LIMIT, Math.min(FINE_LIMIT, fine))} onChange={(e) => setFine(Number(e.target.value))} className="mt-1 w-full accent-emerald" aria-label="Enderezar, en grados" />
            </label>
            <div className="flex flex-wrap gap-2 text-sm">
              <button type="button" onClick={() => nudge(-0.1)} className="min-h-9 rounded border border-ink/20 px-2" aria-label="Girar 0,1 grados a la izquierda">−0,1°</button>
              <button type="button" onClick={() => nudge(0.1)} className="min-h-9 rounded border border-ink/20 px-2" aria-label="Girar 0,1 grados a la derecha">+0,1°</button>
              <button type="button" onClick={() => setFine(0)} className="min-h-9 rounded border border-ink/20 px-2">0°</button>
              <button type="button" onClick={() => setBox(FULL)} className="min-h-9 rounded border border-ink/20 px-2">Foto completa</button>
            </div>
            {onAi && <button type="button" onClick={ai} disabled={busy || !loaded} className="col-span-2 min-h-11 w-full rounded-lg border border-emerald bg-emerald/10 px-3 font-semibold text-emerald disabled:opacity-50" data-testid="recorte-ia">{busy ? "Procesando…" : aiLabel}</button>}
            {note && <p className="col-span-2 rounded bg-paper p-2 text-xs" role="status">{note}</p>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} className="min-h-11 rounded-lg border border-ink/30 px-4">Cancelar</button>
          <button type="button" onClick={apply} disabled={busy || !loaded} className="min-h-11 rounded-lg bg-emerald px-5 font-semibold text-white disabled:opacity-50" data-testid="recorte-aplicar">Aplicar recorte</button>
        </div>
      </div>
    </div>
  );
}
