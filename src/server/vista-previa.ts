import "server-only";
import sharp from "sharp";
import { FONDO_VISTA } from "@/generated/fondo-vista";
import { readUpload } from "./media";
import { getStore } from "./storage";

/** Cambiar la versión si cambia el diseño: las ya armadas quedan guardadas. */
const VERSION = "v1";
const NOMBRE = /^([a-f0-9]{24})\.jpg$/;
/** Lugar del producto: las mismas medidas que scripts/vistas-previas.mjs. */
const ANCHO = 760, ALTO = 530, CENTRO_X = 600, CENTRO_Y = 305;

export async function componerVista(foto: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(foto).rotate().resize({ width: ANCHO, height: ALTO, fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  return sharp(Buffer.from(FONDO_VISTA, "base64"))
    .composite([{ input: data, left: Math.round(CENTRO_X - info.width / 2), top: Math.round(CENTRO_Y - info.height / 2) }])
    .jpeg({ quality: 82 }).toBuffer();
}

/** Se arma una sola vez por foto y queda guardada: Cloudflare Images tiene un tope mensual que comparte con las fotos que sube el dueño. */
export async function vistaDeSubida(nombre: string): Promise<Buffer | null> {
  const id = NOMBRE.exec(nombre)?.[1];
  if (!id) return null;
  const store = getStore(), guardada = `${id}-vista-${VERSION}.jpg`;
  const lista = await store.get(guardada);
  if (lista) return lista;
  const foto = await readUpload(`${id}.webp`);
  if (!foto) return null;
  const vista = await componerVista(foto);
  await store.put(guardada, vista, "image/jpeg").catch((e: unknown) => console.error("No se pudo guardar la vista previa", e instanceof Error ? e.message : e));
  return vista;
}
