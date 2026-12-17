"use client";

import { createZip } from "@/features/marketing/zip";
export { pngSize } from "@/features/marketing/png";
import { W } from "./story-svg";

/**
 * Exportación a PNG (1080 × 1920, 1080 × 1350 o 1080 × 1080 según el formato) EN EL NAVEGADOR: se toma el MISMO SVG de la vista previa, se le sacan las guías, se incrustan las fuentes
 * (Anton y Figtree, como data URI) y las fotos (data URI), y se dibuja en un canvas del tamaño exacto. No hay servidor de render ni IA:
 * funciona igual en Netlify. Generar historias no consume créditos de IA.
 */
export const FONT_URLS = { anton: "/fonts/historias/anton.woff2", figtree: "/fonts/historias/figtree.woff2" } as const;

const dataUrlCache = new Map<string, Promise<string>>();

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("No se pudo leer un recurso de la historia."));
    r.readAsDataURL(blob);
  });
}

/** Recurso (fuente o foto) como data URI, con caché. */
export function asDataUrl(url: string, mime?: string): Promise<string> {
  if (url.startsWith("data:")) return Promise.resolve(url);
  let p = dataUrlCache.get(url);
  if (!p) {
    p = fetch(url, { credentials: "same-origin" }).then(async (r) => {
      if (!r.ok) throw new Error("No se pudo descargar un recurso de la historia.");
      const blob = await r.blob();
      return blobToDataUrl(mime ? new Blob([blob], { type: mime }) : blob);
    });
    dataUrlCache.set(url, p);
    p.catch(() => dataUrlCache.delete(url));
  }
  return p;
}

let fontsReady: Promise<void> | null = null;
/** Carga Anton y Figtree para la vista previa y la medición de textos (familias «VAnton» y «VFig»). */
export function loadStoryFonts(): Promise<void> {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    const faces = [new FontFace("VAnton", `url(${FONT_URLS.anton}) format("woff2")`, { weight: "400" }), new FontFace("VFig", `url(${FONT_URLS.figtree}) format("woff2")`, { weight: "100 900" })];
    for (const f of faces) { await f.load(); document.fonts.add(f); }
    await document.fonts.ready;
  })();
  fontsReady.catch(() => { fontsReady = null; });
  return fontsReady;
}

const measureCanvas = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
/** Ancho real de un texto con las fuentes de las historias. */
export function measureText(text: string, family: "anton" | "figtree", size: number, weight = 400): number {
  if (!measureCanvas) return text.length * size * 0.5;
  measureCanvas.font = `${family === "anton" ? 400 : weight} ${size}px ${family === "anton" ? "VAnton" : "VFig"}`;
  return measureCanvas.measureText(text).width;
}

/** SVG listo para rasterizar: sin guías, con fuentes y fotos incrustadas. */
/** Alto del lienzo según el viewBox del SVG (el ancho siempre es 1080). */
export function svgHeight(svg: SVGSVGElement): number {
  const vb = svg.getAttribute("viewBox")?.split(/\s+/).map(Number);
  return vb && vb.length === 4 && Number.isFinite(vb[3]) && vb[3] > 0 ? vb[3] : 1920;
}

export async function serializeStory(svg: SVGSVGElement): Promise<string> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("[data-guia]").forEach((n) => n.remove());
  clone.setAttribute("width", String(W));
  clone.setAttribute("height", String(svgHeight(svg)));
  clone.removeAttribute("class");
  clone.removeAttribute("style");
  for (const img of Array.from(clone.querySelectorAll("image"))) {
    const href = img.getAttribute("href") ?? img.getAttribute("xlink:href");
    if (href && !href.startsWith("data:")) img.setAttribute("href", await asDataUrl(href));
  }
  let text = new XMLSerializer().serializeToString(clone);
  const [anton, figtree] = await Promise.all([asDataUrl(FONT_URLS.anton, "font/woff2"), asDataUrl(FONT_URLS.figtree, "font/woff2")]);
  text = text.split(FONT_URLS.anton).join(anton).split(FONT_URLS.figtree).join(figtree);
  return text;
}

/** Dibuja el SVG en un canvas de 1080 × alto y devuelve el PNG. */
export async function svgToPng(svgText: string, H = 1920): Promise<Blob> {
  const img = new Image();
  img.decoding = "sync";
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("No se pudo componer la historia."));
    img.src = url;
  });
  await img.decode().catch(() => undefined);
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Dos pasadas: la primera asegura que las fuentes incrustadas ya se aplicaron (algunos navegadores las resuelven al primer dibujo).
  ctx.drawImage(img, 0, 0, W, H);
  await new Promise((r) => setTimeout(r, 30));
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("El navegador no pudo generar el PNG.");
  return blob;
}

export async function exportSvgElement(svg: SVGSVGElement): Promise<Blob> {
  return svgToPng(await serializeStory(svg), svgHeight(svg));
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export async function zipBlobs(files: Array<{ name: string; blob: Blob }>): Promise<Blob> {
  const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) })));
  const zip = createZip(entries);
  return new Blob([zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer], { type: "application/zip" });
}
