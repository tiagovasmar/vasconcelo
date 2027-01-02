import type { Metadata } from "next";
import { hasAsset } from "@/components/slot";
import { store } from "./store";

/**
 * Imagen que muestran WhatsApp, Instagram, Facebook y similares al compartir un enlace (1200×630). Ver docs/VISTAS-PREVIAS.md.
 * Las fijas las arma `node scripts/vistas-previas.mjs`; las de fotos subidas desde el panel, /images/uploads/vista/<foto>.jpg.
 */
export type Seccion = "inicio" | "mayorista" | "singles" | "sellados" | "proximamente";
const SUBIDA = /^\/images\/uploads\/([a-f0-9]{24})(-t)?\.webp$/;

/** Vista previa de una foto del catálogo o del panel (undefined: no hay, usar la de la sección). */
export function vistaDeFoto(src: string | undefined): string | undefined {
  if (!src) return undefined;
  const subida = SUBIDA.exec(src);
  if (subida) return `/images/uploads/vista/${subida[1]}.jpg`;
  const fija = src.replace(/^\/images\//, "/vistas/").replace(/\.\w+$/, ".jpg");
  return hasAsset(fija) ? fija : undefined;
}

/** Datos para compartir. Next completa el título y la descripción con los de la página. */
export function paraCompartir(seccion: Seccion, foto?: string, alt: string = store.name): Pick<Metadata, "openGraph" | "twitter"> {
  const url = vistaDeFoto(foto) ?? `/vistas/${seccion}.jpg`;
  return {
    openGraph: { type: "website", siteName: store.name, locale: "es_AR", images: [{ url, width: 1200, height: 630, type: "image/jpeg", alt }] },
    twitter: { card: "summary_large_image", images: [url] },
  };
}
