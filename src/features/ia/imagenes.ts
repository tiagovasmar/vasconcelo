import { createHash } from "node:crypto";
import sharp from "sharp";

export class AiImageError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export type AiImage = {
  /** sha256 del archivo ORIGINAL (sirve para no analizar dos veces la misma foto). */
  sha256: string;
  /** Versión reducida que se envía al proveedor (lado mayor ≤ 1568 px, JPEG). */
  data: Buffer;
  mediaType: "image/jpeg";
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
};

const LONG_SIDE = 1568;

/** Valida y reduce una imagen antes de mandarla a la IA. No guarda nada. */
export async function prepareAiImage(bytes: Buffer): Promise<AiImage> {
  const meta = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata().catch(() => null);
  if (!meta || !meta.width || !meta.height || (meta.pages ?? 1) > 1 || !["png", "jpeg", "webp"].includes(meta.format ?? ""))
    throw new AiImageError(415, "unsupported", "Usá fotos JPG, PNG o WebP.");
  const out = await sharp(bytes, { limitInputPixels: 64_000_000 }).rotate()
    .resize({ width: LONG_SIDE, height: LONG_SIDE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"), data: out.data, mediaType: "image/jpeg",
    width: out.info.width, height: out.info.height, originalWidth: meta.width, originalHeight: meta.height,
  };
}

/** Clave estable de un conjunto de imágenes + propósito + versión del prompt (para la caché de lecturas). */
export function readingKey(purpose: string, promptVersion: string, imageHashes: string[], extra = ""): string {
  return createHash("sha256").update([purpose, promptVersion, ...[...imageHashes].sort(), extra].join("|")).digest("hex");
}
