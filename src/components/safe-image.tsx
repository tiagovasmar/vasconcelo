"use client";

import Image, { type ImageProps } from "next/image";
import { useEffect, useRef, useState } from "react";
import { BoxArt, PackArt } from "./art-reserva";

/** Imágenes que ya fallaron en esta sesión: no se vuelven a pedir ni a intentar al volver a dibujar la tarjeta (sin bucles ni descargas repetidas). */
const failedSrcs = new Set<string>();
// Una sola cola para todas las fotos diferidas del catálogo.
const pendingPhotos = new WeakMap<Element, () => void>();
let photoObserver: IntersectionObserver | undefined;
function watchPhoto(element: Element, reveal: () => void) {
  const observer = photoObserver ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const show = pendingPhotos.get(entry.target);
      if (!show) continue;
      observer.unobserve(entry.target);
      pendingPhotos.delete(entry.target);
      show();
    }
  }, { rootMargin: "400px" });
  pendingPhotos.set(element, reveal);
  observer.observe(element);
  return () => {
    observer.unobserve(element);
    pendingPhotos.delete(element);
  };
}

/**
 * Las fotos que no están en pantalla (ni cerca) no se piden hasta que se acercan: con `loading="lazy"` Chrome en una conexión lenta adelanta hasta ≈ 2500 px, y en una
 * página larga (inicio, catálogo) eso hace que decenas de fotos compitan por el ancho de banda con el JavaScript que activa la página. Se piden recién a 400 px de entrar
 * en pantalla (medido: en el celular con conexión lenta el inicio queda interactivo ≈ 25 % antes y el catálogo ≈ 36 % antes, con 40 % menos bytes durante la carga). La imagen principal (`priority` / `loading="eager"`) no se toca. Mientras tanto queda un recuadro con las mismas dimensiones y el mismo texto alternativo.
 */

/**
 * `next/image` con imagen de reemplazo cuando la descarga falla (404 de una foto que figura en el manifiesto o en Storage, error 5xx del optimizador, red cortada).
 * El reemplazo ocupa el mismo recuadro que la foto (el contenedor ya tiene sus dimensiones) y se intenta UNA sola vez por dirección.
 * Si la foto falló antes de que React tomara el control de la página (el evento `error` ya pasó), se detecta al montar mirando el estado del elemento.
 */
export function SafeImage({ fallback, onError, ...props }: ImageProps & { fallback: React.ReactNode }) {
  const src = typeof props.src === "string" ? props.src : "";
  const [failedFor, setFailedFor] = useState<string | null>(() => (src && failedSrcs.has(src) ? src : null));
  const ref = useRef<HTMLImageElement>(null);
  const lazy = !props.priority && props.loading !== "eager";
  const [near, setNear] = useState(!lazy);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (near) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    return watchPhoto(el, () => setNear(true));
  }, [near]);
  const mark = () => {
    if (!src) return;
    failedSrcs.add(src);
    setFailedFor(src);
  };
  useEffect(() => {
    const img = ref.current;
    if (img && src && img.complete && img.naturalWidth === 0 && img.currentSrc) {
      failedSrcs.add(src);
      setFailedFor(src);
    }
  }, [src]);
  if (src && failedFor === src) return <>{fallback}</>;
  if (!near) {
    // Sin JavaScript no hay observador: el `<noscript>` trae la misma foto optimizada con las mismas dimensiones y el recuadro se oculta (ver `app/layout.tsx`).
    // Con JavaScript el navegador no interpreta el contenido de `<noscript>`: no crea la imagen ni la descarga, y al acercarse la foto reemplaza ambos elementos.
    return (
      <>
        <span ref={box} data-foto-diferida role={props.alt ? "img" : undefined} aria-label={props.alt || undefined} aria-hidden={props.alt ? undefined : true} className={`block ${props.className ?? ""}`} style={{ ...props.style, aspectRatio: `${props.width} / ${props.height}` }} />
        <noscript data-foto-sin-js>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- el texto alternativo llega en `props` (ImageProps lo exige) */}
          <Image {...props} loading="lazy" />
        </noscript>
      </>
    );
  }
  return (
    // eslint-disable-next-line jsx-a11y/alt-text -- el texto alternativo llega en `props` (ImageProps lo exige)
    <Image
      {...props}
      ref={ref}
      onError={(e) => {
        mark();
        onError?.(e);
      }}
    />
  );
}

/** Ilustración de reserva de un producto (sobre o caja): lo que se muestra mientras no hay foto o si la foto no se pudo descargar. */
export type Reserve = { wide: boolean; tone: string; label: string; alt: string; tilt: string };

export function ReserveArt({ r }: { r: Reserve }) {
  return (
    <div className="flex h-full w-full items-center justify-center overflow-hidden" role="img" aria-label={r.alt}>
      {r.wide ? <BoxArt tone={r.tone} label={r.label} className={`w-[84%] transition ${r.tilt}`} /> : <PackArt tone={r.tone} label={r.label} className={`h-[84%] w-auto transition ${r.tilt}`} />}
    </div>
  );
}

/** Foto de un producto con su ilustración de reserva como reemplazo si la descarga falla (conserva el texto alternativo en ambos casos). */
export function ProductPhoto({ reserve, ...props }: ImageProps & { reserve: Reserve }) {
  return <SafeImage {...props} fallback={<ReserveArt r={reserve} />} />;
}
