"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { downloadBlob } from "./export";

/** Celular o tablet: ahí una descarga queda como archivo y no en la galería. */
const touch = "(pointer: coarse)";
export function useTouchDevice() {
  return useSyncExternalStore((change) => { const m = window.matchMedia(touch); m.addEventListener("change", change); return () => m.removeEventListener("change", change); }, () => window.matchMedia(touch).matches, () => false);
}

/**
 * Guardar en la galería desde el celular (25/12/2026). Una web no puede escribir sola en la galería: con las imágenes YA terminadas, «Guardar imagen» abre el
 * menú del teléfono (si se dibujaran después del toque, algunos navegadores lo bloquean) y cada imagen también se puede guardar manteniéndola apretada.
 */
export function SaveImages({ files, close, onShared }: { files: File[]; close: () => void; onShared?: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [urls, setUrls] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [canShare] = useState(() => Boolean(navigator.canShare?.({ files })));
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f));
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrls(made);
    return () => made.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);
  const save = async () => {
    try { await navigator.share({ files }); onShared?.(); }
    catch (e) { if ((e as Error).name !== "AbortError") setNotice("El teléfono no abrió el menú. Mantené apretada la imagen y elegí guardarla."); }
  };
  const many = files.length > 1;
  return <dialog ref={dialog} onClose={close} aria-labelledby="guardar-imagen" className="m-auto max-h-[94dvh] w-[min(94vw,30rem)] overflow-y-auto rounded-2xl bg-white p-4 text-ink backdrop:bg-ink/70" data-testid="guardar-imagen">
    <div className="flex items-center justify-between gap-3"><h2 id="guardar-imagen" className="text-lg font-semibold">Guardar en la galería</h2>
      <button type="button" onClick={() => dialog.current?.close()} className="min-h-11 px-2 font-semibold underline">Cerrar</button></div>
    {canShare && <><button type="button" onClick={() => void save()} className="min-h-12 w-full rounded-lg bg-emerald px-4 text-base font-semibold text-white">{many ? `Guardar las ${files.length} imágenes` : "Guardar imagen"}</button>
      <p className="mt-1 text-sm">En el menú que se abre, elegí «Guardar imagen», «Fotos» o «Galería».</p></>}
    <p className="mt-2 text-sm">{canShare ? "También podés mantener" : "Mantené"} apretada {many ? "cada imagen" : "la imagen"} y {canShare ? "elegir" : "elegí"} guardarla.</p>
    {notice && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">{notice}</p>}
    <ul className="mt-3 space-y-3">{urls.map((url, i) => <li key={url}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`Imagen terminada ${i + 1} de ${files.length}`} className={`mx-auto w-auto rounded-lg border border-ink/15 ${many ? "max-h-[50dvh]" : "max-h-[60dvh]"}`} />
      <button type="button" onClick={() => downloadBlob(files[i], files[i].name)} className="min-h-11 w-full text-sm font-semibold underline">Descargar como archivo</button></li>)}</ul>
  </dialog>;
}
