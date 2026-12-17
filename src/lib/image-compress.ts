/**
 * Preparación de capturas EN EL NAVEGADOR antes de mandarlas a leer:
 *  - achica las fotos grandes (ancho máximo 1400 px, JPEG 0,9) sin perder legibilidad del texto;
 *  - parte las capturas muy largas (scroll de un pedido de Taobao) en tramos con solapamiento, porque el servidor reduce cada imagen a 1568 px de
 *    lado mayor y una tira de 1170 × 8000 quedaría ilegible. El solapamiento se resuelve después como «captura superpuesta».
 * Las fotos chicas se mandan tal cual (sin recomprimir).
 */
export const MAX_WIDTH = 1400;
const TILE_RATIO = 1.4;
const OVERLAP_RATIO = 0.12;
const KEEP_BYTES = 1_500_000;

export type PreparedCapture = { blob: Blob; name: string; part: number; parts: number };

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo comprimir la imagen."))), "image/jpeg", 0.9));
}

export async function prepareCapture(file: File): Promise<PreparedCapture[]> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error(`«${file.name}» no es una imagen JPG, PNG o WebP.`);
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`No se pudo abrir «${file.name}».`);
  try {
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const tile = Math.round(width * TILE_RATIO);
    if (height <= width * 2.2) {
      if (scale === 1 && file.size <= KEEP_BYTES) return [{ blob: file, name: file.name, part: 1, parts: 1 }];
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
      return [{ blob: await toBlob(canvas), name: file.name, part: 1, parts: 1 }];
    }
    const step = Math.round(tile * (1 - OVERLAP_RATIO));
    const starts: number[] = [];
    for (let y = 0; y < height; y += step) { starts.push(Math.min(y, Math.max(0, height - tile))); if (y + tile >= height) break; }
    const out: PreparedCapture[] = [];
    for (const [k, y] of [...new Set(starts)].entries()) {
      const h = Math.min(tile, height - y);
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = h;
      canvas.getContext("2d")!.drawImage(bitmap, 0, y / scale, bitmap.width, h / scale, 0, 0, width, h);
      out.push({ blob: await toBlob(canvas), name: file.name, part: k + 1, parts: 0 });
    }
    return out.map((o) => ({ ...o, parts: out.length }));
  } finally {
    bitmap.close();
  }
}

/** Arma tandas consecutivas (para no cortar un pedido entre tandas) de hasta `max` capturas y `maxBytes`. */
export function batchesOf<T extends { blob: Blob }>(items: T[], max = 3, maxBytes = 3_800_000): T[][] {
  const out: T[][] = [];
  let current: T[] = [];
  let bytes = 0;
  for (const it of items) {
    if (current.length && (current.length >= max || bytes + it.blob.size > maxBytes)) { out.push(current); current = []; bytes = 0; }
    current.push(it); bytes += it.blob.size;
  }
  if (current.length) out.push(current);
  return out;
}
