import { priceLines } from "./precios";
import type { PriceMode, StoryItem } from "./tipos";

export const COLLAGE_SIZE = 1440;
export const COLLAGE_LIMIT = 9;
export type CollageMode = Exclude<PriceMode, "ninguno">;

// El dibujo recibe exclusivamente la foto preparada y los importes de venta.
export function collageTile(item: Pick<StoryItem, "priceUsdMinor" | "priceArsMinor">, src: string | undefined, mode: CollageMode) {
  const { main, secondary } = priceLines(item, mode);
  return src && main ? { src, main, secondary } : null;
}

export function collageGrid(count: number) {
  if (!Number.isInteger(count) || count < 1 || count > COLLAGE_LIMIT) throw new RangeError("Elegí entre 1 y 9 productos.");
  const columns = count <= 3 ? count : count === 4 ? 2 : 3;
  const rows = Math.ceil(count / columns);
  const gap = 18;
  const w = (COLLAGE_SIZE - gap * (columns + 1)) / columns;
  const h = (COLLAGE_SIZE - gap * (rows + 1)) / rows;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, count - row * columns);
    return { x: gap + (i % columns + (columns - inRow) / 2) * (w + gap), y: gap + row * (h + gap), w, h };
  });
}
