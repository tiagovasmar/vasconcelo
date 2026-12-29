import type { WholesaleRow } from "./calc";
import { baseTier, hasBasePrice } from "./calc";
export { baseTier } from "./calc";
import type { EffectiveRate } from "@/features/fx/convert";
import { formatUSD } from "@/features/fx/convert";
import { languageLabel } from "@/content/labels";
import type { Language } from "@/content/schema";
import { exportGroup, exportGroupLabel, exportGroups } from "./export-groups";

export type CatalogRow = Pick<WholesaleRow, "productId" | "title" | "language" | "kind" | "image" | "tiers" | "game">;
export type CatalogExport = { rows: CatalogRow[]; fx: EffectiveRate; generatedAt: number; minBoxes?: number | null; minUsdMinor?: number | null };
/** `light`: láminas en JPG, para un PDF que se pueda mandar por WhatsApp. `onPage` informa el avance. */
export type RenderOptions = { light?: boolean; onPage?: (page: number, total: number) => void };
export const minimumText = (data: Pick<CatalogExport, "minBoxes" | "minUsdMinor">) =>
  [data.minBoxes ? `${data.minBoxes} ${data.minBoxes === 1 ? "caja" : "cajas"} en total` : null, data.minUsdMinor ? formatUSD(data.minUsdMinor) : null].filter(Boolean).join(" y ");
export const exportDate = (time: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric" }).format(time);
export function exportPages<T extends CatalogRow>(rows: T[]) {
  rows = rows.filter(hasBasePrice);
  const pages: T[][] = [];
  for (const group of exportGroups) {
    const section = rows.filter((row) => exportGroup(row) === group.id);
    for (let i = 0; i < section.length; i += 6) pages.push(section.slice(i, i + 6));
  }
  return pages;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, maxLines: number, lineHeight: number) {
  const words = text.split(/\s+/);
  let lines = 0;
  for (let n = 0; words.length && n < maxLines; n++) {
    let line = words.shift()!;
    while (words.length && ctx.measureText(`${line} ${words[0]}`).width <= width) line += ` ${words.shift()}`;
    if (n === maxLines - 1 && words.length) line += "…";
    while (ctx.measureText(line).width > width && line.length > 1) line = line.slice(0, -2) + "…";
    ctx.fillText(line, x, y + n * lineHeight);
    lines++;
  }
  return lines;
}

/** Se pinta sobre fotos y textos y se incorpora al PNG/PDF, no como capa removible de HTML. */
function watermark(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.translate(540, 780); ctx.rotate(-Math.PI / 6);
  ctx.font = "bold 76px Figtree, sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(12,62,50,0.13)";
  ctx.strokeStyle = "rgba(255,255,255,0.20)"; ctx.lineWidth = 1.5;
  for (let y = -1400; y <= 1400; y += 270) {
    for (let x = -1500; x <= 1500; x += 820) {
      ctx.strokeText("VASCONCELO TCG", x, y);
      ctx.fillText("VASCONCELO TCG", x, y);
    }
  }
  ctx.restore();
}

/** Con internet lento, un segundo intento salva la foto en vez de dejarla afuera del catálogo. */
const productImage = async (src: string) => await loadImage(src) ?? await loadImage(src);

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  // Siempre pasa por el optimizador del mismo origen: evita un canvas contaminado por CORS.
  return new Promise((resolve) => {
    const img = new Image();
    const timeout = window.setTimeout(() => { img.src = ""; resolve(null); }, 25000);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); resolve(null); };
    img.src = `/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`;
  });
}

/** Páginas cuyas fotos se piden a la vez (6 fotos por página). */
const PAGES_AHEAD = 4;

export async function renderCatalogImages(data: CatalogExport, { light = false, onPage }: RenderOptions = {}): Promise<{ blobs: Blob[]; missing: number }> {
  const pages = exportPages(data.rows);
  const blobs: Blob[] = [];
  let missing = 0;
  const minimum = minimumText(data);
  await document.fonts.ready;
  // Las fotos de las páginas siguientes se van bajando mientras se arma la actual: con conexión lenta, la espera es varias veces menor.
  const photos: Array<Promise<Array<HTMLImageElement | null>> | undefined> = [];
  const load = (index: number) => photos[index] ??= Promise.all(pages[index].map((r) => r.image ? productImage(r.image.src) : null));
  for (const [pageIndex, rows] of pages.entries()) {
    onPage?.(pageIndex + 1, pages.length);
    for (let next = pageIndex; next < Math.min(pageIndex + PAGES_AHEAD, pages.length); next++) void load(next);
    const canvas = document.createElement("canvas");
    canvas.width = 1080; canvas.height = 1560;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Tu navegador no permite generar la imagen.");
    ctx.fillStyle = "#f7f5ef"; ctx.fillRect(0, 0, 1080, 1560);
    ctx.fillStyle = "#0c3e32"; ctx.fillRect(0, 0, 1080, 308);
    ctx.fillStyle = "#fff"; ctx.font = "italic 54px Anton, sans-serif";
    ctx.fillText("VASCONCELO", 48, 82);
    ctx.font = "bold 27px Figtree, sans-serif"; ctx.fillText("TCG · CATÁLOGO MAYORISTA", 48, 126);
    ctx.fillStyle = "#e1c47b"; ctx.font = "24px Figtree, sans-serif";
    ctx.fillText(`Precios base en USD · Creado el ${exportDate(data.generatedAt)}`, 48, 172);
    ctx.font = "20px Figtree, sans-serif";
    const fx = data.fx;
    const rate = fx.rate10k ? new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(fx.rate10k / 10000) : null;
    ctx.fillText(rate ? `Referencia: USD 1 = ARS ${rate}${fx.mode === "manual" ? " · manual" : " · blue venta"}` : "Cotización ARS no disponible · precios expresados en USD", 48, 207);
    ctx.font = "17px Figtree, sans-serif";
    if (rate && fx.asOf) ctx.fillText(`Cotización del ${exportDate(fx.asOf)}${fx.warn ? " · actualización pendiente" : ""}`, 48, 232);
    ctx.fillStyle = "#fff"; ctx.font = "bold 20px Figtree, sans-serif";
    if (minimum) ctx.fillText(`Compra mínima mayorista: ${minimum}`, 48, 258);
    ctx.fillStyle = "#e1c47b"; ctx.font = "bold 24px Figtree, sans-serif";
    ctx.fillText(exportGroupLabel(rows[0]), 48, 295);
    const images = await load(pageIndex);
    photos[pageIndex] = undefined; // libera memoria en celulares
    rows.forEach((row, i) => {
      const x = 40 + (i % 2) * 510, y = 326 + Math.floor(i / 2) * 372;
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(x, y, 490, 360, 16); ctx.fill();
      const img = images[i];
      if (img) {
        const scale = Math.min(420 / img.naturalWidth, 204 / img.naturalHeight);
        const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
        ctx.drawImage(img, x + (490 - w) / 2, y + 14 + (204 - h) / 2, w, h);
      } else {
        missing++; ctx.fillStyle = "#626763"; ctx.font = "22px Figtree, sans-serif"; ctx.fillText("Foto no disponible", x + 125, y + 125);
      }
      ctx.fillStyle = "#505852"; ctx.font = "16px Figtree, sans-serif";
      ctx.fillText(languageLabel[row.language as Language] ?? row.language, x + 20, y + 227);
      ctx.fillStyle = "#111915"; ctx.font = "bold 24px Figtree, sans-serif";
      const titleLines = wrap(ctx, row.title, x + 20, y + 248, 450, 2, 28);
      const priceY = y + 248 + (titleLines - 1) * 28 + 38;
      const tier = baseTier(row);
      ctx.fillStyle = "#0c3e32"; ctx.font = "bold 35px Figtree, sans-serif";
      ctx.fillText(tier ? formatUSD(tier.unitUsdMinor) : "A cotizar", x + 20, priceY);
      ctx.fillStyle = "#505852"; ctx.font = "18px Figtree, sans-serif";
      ctx.fillText(tier ? `c/u · desde ${tier.minQty} ${row.kind === "box" ? (tier.minQty === 1 ? "caja" : "cajas") : (tier.minQty === 1 ? "unidad" : "unidades")}` : "Precio pendiente de confirmación", x + 20, priceY + 26);
    });
    ctx.fillStyle = "#263f34"; ctx.font = "20px Figtree, sans-serif";
    ctx.fillText(`Exclusivamente por pedido${minimum ? ` · compra mínima: ${minimum}` : ""}.`, 48, 1468);
    ctx.font = "18px Figtree, sans-serif";
    ctx.fillText("Precios sujetos a disponibilidad y confirmación. Pueden variar en origen.", 48, 1497);
    ctx.fillText(`Hacé tu pedido en vasconcelo.shop/mayorista-directo · Lámina ${pageIndex + 1} de ${pages.length}`, 48, 1530);
    watermark(ctx);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("No pudimos guardar la lámina.")), light ? "image/jpeg" : "image/png", light ? 0.85 : undefined));
    blobs.push(blob);
  }
  return { blobs, missing };
}
