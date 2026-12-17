"use client";

import { dominantFromPixels, type Dominant } from "@/features/marketing/paleta";
import type { PhotoInfo } from "./story-svg";

/**
 * Preparación de fotos EN EL NAVEGADOR, sin IA ni servidor: detecta los límites de la cápsula, quita el fondo solo cuando es uniforme
 * (relleno desde los bordes con tolerancia, conservando el plástico transparente y los bordes suaves), recorta, centra y extrae los colores.
 * No toca la ilustración, la etiqueta ni la calificación: solo vuelve transparentes píxeles de fondo conectados al borde.
 * Resultado: data URI PNG (así el SVG exportado no depende de la red ni «contamina» el canvas).
 */
export type PreparedPhoto = PhotoInfo & { dominant: Dominant | null; note: string };

const MAX_SIDE = 2000;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    if (!src.startsWith("data:") && !src.startsWith("blob:")) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo abrir la foto."));
    img.src = src;
  });
}

function bbox(data: Uint8ClampedArray, w: number, h: number, alphaMin = 24) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] >= alphaMin) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Estadística del borde (franja del 2 %): promedio y dispersión de color, y cuánto es transparente. */
export function borderStats(data: ArrayLike<number>, w: number, h: number) {
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.02));
  let n = 0, transparent = 0, r = 0, g = 0, b = 0, r2 = 0, g2 = 0, b2 = 0;
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    n++;
    if (data[i + 3] < 16) { transparent++; return; }
    r += data[i]; g += data[i + 1]; b += data[i + 2];
    r2 += data[i] ** 2; g2 += data[i + 1] ** 2; b2 += data[i + 2] ** 2;
  };
  for (let y = 0; y < h; y += 2) for (let x = 0; x < band; x += 2) { add(x, y); add(w - 1 - x, y); }
  for (let x = 0; x < w; x += 2) for (let y = 0; y < band; y += 2) { add(x, y); add(x, h - 1 - y); }
  const opaque = n - transparent || 1;
  const mean: [number, number, number] = [r / opaque, g / opaque, b / opaque];
  const sd = Math.sqrt(Math.max(0, (r2 / opaque - mean[0] ** 2 + g2 / opaque - mean[1] ** 2 + b2 / opaque - mean[2] ** 2) / 3));
  return { transparentShare: transparent / n, mean, sd };
}

/** Vuelve transparente el fondo uniforme conectado al borde (con borde suave). Devuelve cuántos píxeles cambió. */
export function removeUniformBackground(data: Uint8ClampedArray, w: number, h: number, mean: [number, number, number], sd: number): number {
  const tol = 3 * sd + 20, soft = tol * 1.6;
  const dist = (i: number) => Math.sqrt((data[i] - mean[0]) ** 2 + (data[i + 1] - mean[1]) ** 2 + (data[i + 2] - mean[2]) ** 2);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => { if (!seen[p]) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  let changed = 0;
  while (stack.length) {
    const p = stack.pop()!;
    const i = p * 4;
    const d = dist(i);
    if (d > soft) continue;
    const alpha = d <= tol ? 0 : Math.round(((d - tol) / (soft - tol)) * 255);
    if (alpha < data[i + 3]) { data[i + 3] = alpha; changed++; }
    if (d > tol) continue; // borde suave: no se sigue expandiendo
    const x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return changed;
}

export async function preparePhoto(src: string): Promise<PreparedPhoto> {
  const img = await loadImage(src);
  const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const frame = ctx.getImageData(0, 0, w, h);
  const stats = borderStats(frame.data, w, h);
  let mode: PhotoInfo["mode"] = "foto";
  let note = "Fondo con textura: se usa la foto completa con marco. Para un recorte limpio, reemplazala por una foto con fondo liso o transparente.";
  if (stats.transparentShare > 0.4) { mode = "transparente"; note = "Foto ya recortada (fondo transparente)."; }
  else if (stats.sd < 16) {
    const changed = removeUniformBackground(frame.data, w, h, stats.mean, stats.sd);
    if (changed > w * h * 0.05) { mode = "recortada"; note = "Fondo uniforme quitado en el navegador (bordes conservados)."; ctx.putImageData(frame, 0, 0); }
  }
  let out: HTMLCanvasElement = canvas;
  let box = { x: 0, y: 0, w, h };
  if (mode !== "foto") {
    const found = bbox(frame.data, w, h);
    if (found) {
      const pad = Math.round(Math.max(found.w, found.h) * 0.01);
      box = { x: Math.max(0, found.x - pad), y: Math.max(0, found.y - pad), w: Math.min(w, found.w + pad * 2), h: Math.min(h, found.h + pad * 2) };
      box.w = Math.min(box.w, w - box.x); box.h = Math.min(box.h, h - box.y);
      out = document.createElement("canvas");
      out.width = box.w; out.height = box.h;
      out.getContext("2d")!.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
    }
  }
  // Colores: miniatura de 96 px.
  const small = document.createElement("canvas");
  const sk = 96 / Math.max(box.w, box.h);
  small.width = Math.max(1, Math.round(box.w * sk)); small.height = Math.max(1, Math.round(box.h * sk));
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(out, 0, 0, small.width, small.height);
  const dominant = dominantFromPixels(sctx.getImageData(0, 0, small.width, small.height).data, 1);
  // En la vista previa se usa un blob: (liviano); al exportar se convierte a data URI (export.ts).
  const blob = await new Promise<Blob | null>((resolve) => (mode === "foto" ? out.toBlob(resolve, "image/jpeg", 0.92) : out.toBlob(resolve, "image/png")));
  const url = blob ? URL.createObjectURL(blob) : out.toDataURL("image/png");
  return { src: url, width: out.width, height: out.height, mode, dominant, note };
}

/** Archivo elegido a mano (reemplazo SOLO para la historia): se lee localmente, nunca se sube. */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("No se pudo leer el archivo."));
    r.readAsDataURL(file);
  });
}
