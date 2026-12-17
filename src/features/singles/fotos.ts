import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { splitRotation } from "@/lib/crop-geometry";
import type { Db } from "@/db/client";
import { MAX_UPLOAD_BYTES, MediaError, sniffFormat, storeUpload, type StoredImage } from "@/server/media";
import { getReceiptStore } from "@/server/receipt-store";

/**
 * Fotos de singles. Reglas (pedido del dueño, 3.5):
 *  - El ORIGINAL se guarda en el almacén PRIVADO (el de comprobantes) y nunca se publica.
 *  - La tienda recibe un archivo NUEVO, generado acá solo con operaciones geométricas: recorte por recuadro, giro para enderezar, recorte de bordes de color
 *    uniforme, centrado y relleno para mantener la proporción. No se retoca, no se «mejora» con IA, no se borra ni se agrega nada: ilustración, etiqueta,
 *    calificación, certificación y estado quedan como en la foto.
 *  - Lo que NO se hace (documentado en docs/SINGLES.md): quitar un fondo texturado, corregir perspectiva o reflejos. Para eso, foto propia.
 */
export type Crop = { x: number; y: number; w: number; h: number };
export const LOW_RES_SIDE = 700;
const OUT_LONG = 1600;
const CANVAS_BG = { r: 244, g: 241, b: 234, alpha: 1 };

export async function imageInfo(data: Buffer): Promise<{ mime: string; width: number; height: number; sha256: string }> {
  if (!data.length) throw new MediaError(400, "empty_file", "El archivo está vacío.");
  if (data.length > MAX_UPLOAD_BYTES) throw new MediaError(413, "too_large", `La foto pesa más de ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Reducila antes de subirla.`);
  const format = sniffFormat(data);
  if (!format) throw new MediaError(415, "unsupported_type", "Usá fotos JPG, PNG o WebP.");
  const meta = await sharp(data, { limitInputPixels: 64_000_000 }).metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new MediaError(422, "corrupt_image", "No se pudo leer la foto: el archivo parece dañado.");
  const swap = (meta.orientation ?? 1) >= 5;
  return { mime: `image/${format}`, width: swap ? meta.height : meta.width, height: swap ? meta.width : meta.height, sha256: createHash("sha256").update(data).digest("hex") };
}

/** Guarda el original en el almacén privado. Clave por contenido: subir dos veces la misma foto no duplica el archivo. */
export async function storePrivateOriginal(data: Buffer) {
  const info = await imageInfo(data);
  const key = `single-${info.sha256}`;
  const store = getReceiptStore();
  if (!(await store.get(key))) await store.put(key, data, info.mime);
  return { key, ...info };
}

export const readPrivateOriginal = (key: string) => getReceiptStore().get(key);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Valida un recuadro en fracciones; si es absurdo (fuera de la foto o diminuto), se ignora. */
export function sanitizeCrop(c: unknown): Crop | null {
  if (!c || typeof c !== "object") return null;
  const { x, y, w, h } = c as Record<string, unknown>;
  if (![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const box = { x: clamp(x as number, 0, 1), y: clamp(y as number, 0, 1), w: clamp(w as number, 0, 1), h: clamp(h as number, 0, 1) };
  box.w = Math.min(box.w, 1 - box.x);
  box.h = Math.min(box.h, 1 - box.y);
  return box.w >= 0.05 && box.h >= 0.05 ? box : null;
}

/**
 * Versión para la tienda: recorte (con 3% de margen), giro (vueltas de 90° y ajuste fino desde 0,1°), recorte de bordes uniformes, lienzo 3:4 centrado.
 * Devuelve también si la carta quedó en baja resolución (lado menor del recorte < 700 px) para avisar y pedir una foto propia.
 */
export async function prepareStoreImage(original: Buffer, opts: { crop: Crop | null; rotation: number }): Promise<{ data: Buffer; lowResolution: boolean; width: number; height: number }> {
  const base = sharp(original, { limitInputPixels: 64_000_000 }).rotate();
  const { data: oriented, info } = await base.toBuffer({ resolveWithObject: true });
  let img = sharp(oriented);
  let w = info.width;
  let h = info.height;
  const crop = sanitizeCrop(opts.crop);
  if (crop) {
    const pad = 0.03;
    const left = Math.round(clamp(crop.x - pad * crop.w, 0, 1) * w);
    const top = Math.round(clamp(crop.y - pad * crop.h, 0, 1) * h);
    const right = Math.round(clamp(crop.x + crop.w * (1 + pad), 0, 1) * w);
    const bottom = Math.round(clamp(crop.y + crop.h * (1 + pad), 0, 1) * h);
    if (right - left > 20 && bottom - top > 20) {
      img = sharp(await img.extract({ left, top, width: right - left, height: bottom - top }).toBuffer());
      w = right - left;
      h = bottom - top;
    }
  }
  // Giro: primero las vueltas de 90° (sin pérdida) y después el ajuste fino para enderezar.
  const { quarter, fine } = splitRotation(opts.rotation);
  for (const angle of [quarter * 90, Math.abs(fine) >= 0.1 ? fine : 0]) {
    if (!angle) continue;
    const rotated = await img.rotate(angle, { background: CANVAS_BG }).toBuffer({ resolveWithObject: true });
    img = sharp(rotated.data);
    w = rotated.info.width;
    h = rotated.info.height;
  }
  // Recorte de bordes de un solo color (fondo liso o el relleno del giro). Con fondos texturados no hace nada: no se inventa un recorte.
  const trimmed = await img.trim({ threshold: 14 }).toBuffer({ resolveWithObject: true }).catch(() => null);
  if (trimmed && trimmed.info.width > w * 0.4 && trimmed.info.height > h * 0.4) {
    img = sharp(trimmed.data);
    w = trimmed.info.width;
    h = trimmed.info.height;
  }
  const lowResolution = Math.min(w, h) < LOW_RES_SIDE;
  // Lienzo 3:4 (vertical, como una carta o una cápsula), con la carta centrada y su proporción intacta.
  const scale = Math.min(OUT_LONG * 0.75 * 0.94 / w, OUT_LONG * 0.94 / h);
  const fw = Math.max(1, Math.round(w * scale));
  const fh = Math.max(1, Math.round(h * scale));
  const fitted = await img.resize({ width: fw, height: fh, fit: "fill", kernel: "lanczos3" }).toBuffer();
  const cw = Math.round(OUT_LONG * 0.75);
  const out = await sharp({ create: { width: cw, height: OUT_LONG, channels: 4, background: CANVAS_BG } })
    .composite([{ input: fitted, left: Math.round((cw - fw) / 2), top: Math.round((OUT_LONG - fh) / 2) }])
    .jpeg({ quality: 92 }).toBuffer();
  return { data: out, lowResolution, width: cw, height: OUT_LONG };
}

/** Publica la versión preparada como archivo NUEVO del almacén público (re-codificado a WebP, sin metadatos). */
export async function publishPreparedImage(db: Db, original: Buffer, opts: { crop: Crop | null; rotation: number; email: string }): Promise<StoredImage & { lowResolution: boolean }> {
  const prepared = await prepareStoreImage(original, opts);
  const stored = await storeUpload(db, { data: prepared.data, originalName: null, uploadedByEmail: opts.email });
  return { ...stored, lowResolution: prepared.lowResolution };
}
