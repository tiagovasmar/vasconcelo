/**
 * Paletas de las historias. Siempre con la identidad Vasconcelo (esmeralda, lima, crema, dorado, tinta) y, en «Personaje destacado»,
 * un fondo adaptado al color predominante de la foto: cuantización simple en el navegador (sin IA) con un mapa de respaldo por personaje.
 */
export const BRAND = { ink: "#121715", paper: "#F3F0E7", emerald: "#0B4032", emerald2: "#0F5A45", lime: "#D8F661", gold: "#D4B872", deep: "#03100B" } as const;

export type StoryPalette = { b1: string; b2: string; b3: string; glow: string; glow2: string; accent: string; bolt: string; text: string };

export const BRAND_PALETTE: StoryPalette = { b1: "#020a07", b2: "#0b4032", b3: "#03100b", glow: "rgba(46,200,140,.42)", glow2: "rgba(212,184,114,.30)", accent: BRAND.lime, bolt: BRAND.gold, text: BRAND.paper };

type Rgb = [number, number, number];
const clamp = (v: number, a = 0, b = 255) => Math.max(a, Math.min(b, v));
export const hex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => Math.round(clamp(v)).toString(16).padStart(2, "0")).join("")}`;
export const fromHex = (h: string): Rgb => { const n = parseInt(h.replace("#", "").slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

export function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslToRgb(h: number, s: number, l: number): Rgb {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;

/** Paleta oscura y profunda a partir de un tono (hue) y un acento secundario. El texto queda siempre en crema, con contraste. */
export function paletteFromHue(hue: number, secondHue: number | null = null, sat = 0.62): StoryPalette {
  const s = Math.min(0.85, Math.max(0.35, sat));
  const second = secondHue ?? hue + 35;
  return {
    b1: hex(hslToRgb(hue, s * 0.9, 0.05)),
    b2: hex(hslToRgb(hue, s, 0.24)),
    b3: hex(hslToRgb(hue + 8, s * 0.9, 0.07)),
    glow: rgba(hslToRgb(hue, Math.min(1, s + 0.2), 0.55), 0.5),
    glow2: rgba(hslToRgb(second, 0.8, 0.6), 0.32),
    accent: hex(hslToRgb(second, 0.85, 0.68)),
    bolt: hex(hslToRgb(second, 0.75, 0.62)),
    text: BRAND.paper,
  };
}

/** Fondo manual (color elegido por el dueño): se oscurece en degradé para conservar la profundidad. */
export function paletteFromColor(color: string): StoryPalette {
  const [h, s] = rgbToHsl(fromHex(color));
  return paletteFromHue(h, h + 40, s);
}

/** Respaldo por personaje cuando la foto no da un color claro (o mientras se analiza). */
export const CHARACTER_PALETTES: Record<string, StoryPalette> = {
  gengar: { ...paletteFromHue(275, 320, 0.6), accent: "#c9a2ff", bolt: "#ff5fb0" },
  pikachu: { ...paletteFromHue(46, 28, 0.8), accent: "#ffe45c", bolt: BRAND.gold },
  dragonair: { ...paletteFromHue(205, 190, 0.7), accent: "#8fd8ff", bolt: "#bfe8ff" },
  mewtwo: { ...paletteFromHue(268, 290, 0.5), accent: "#d9c2ff", bolt: "#b48cff" },
  jirachi: { ...paletteFromHue(228, 46, 0.65), accent: "#f2c94c", bolt: "#f2c94c" },
  riolu: { b1: "#02050b", b2: "#0d2a52", b3: "#030509", glow: "rgba(60,140,255,.48)", glow2: "rgba(20,20,20,.5)", accent: "#7cc4ff", bolt: "#4a8fe0", text: BRAND.paper },
  reshiram: { ...paletteFromHue(20, 200, 0.35), accent: "#ffd9a8", bolt: "#ff8a4a" },
  zekrom: { ...paletteFromHue(215, 200, 0.5), accent: "#7cc4ff", bolt: BRAND.gold },
  rayquaza: { ...paletteFromHue(150, 50, 0.6), accent: BRAND.lime, bolt: BRAND.gold },
  groudon: { ...paletteFromHue(8, 35, 0.65), accent: "#ff9a3d", bolt: BRAND.gold },
  mew: { ...paletteFromHue(330, 200, 0.55), accent: "#ffb3d9", bolt: "#8fd8ff" },
  maushold: { ...paletteFromHue(160, 46, 0.5), accent: BRAND.lime, bolt: BRAND.gold },
};

export function characterPalette(name: string | null | undefined): StoryPalette | null {
  const n = (name ?? "").toLowerCase();
  const hit = Object.keys(CHARACTER_PALETTES).sort((a, b) => b.length - a.length).find((k) => n.includes(k));
  return hit ? CHARACTER_PALETTES[hit] : null;
}

export type Dominant = { hue: number; secondHue: number | null; sat: number; weight: number };

/**
 * Color predominante de los píxeles RGBA (cuantización a 12 tonos × 3 luminancias). Ignora transparentes, casi grises (etiqueta, plástico),
 * casi blancos y casi negros. Pondera por saturación. Devuelve null si la foto no tiene un color claro.
 */
export function dominantFromPixels(data: ArrayLike<number>, step = 4): Dominant | null {
  const bins = new Map<number, { w: number; h: number; s: number }>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4 * step) {
    if (data[i + 3] < 200) continue;
    const [h, s, l] = rgbToHsl([data[i], data[i + 1], data[i + 2]]);
    if (s < 0.28 || l < 0.12 || l > 0.9) continue;
    const bin = Math.floor(h / 30) % 12;
    const w = s * (1 - Math.abs(l - 0.5));
    const b = bins.get(bin) ?? { w: 0, h: 0, s: 0 };
    b.w += w; b.h += h * w; b.s += s * w;
    bins.set(bin, b);
    total += w;
  }
  if (!bins.size || total <= 0) return null;
  const sorted = [...bins.entries()].sort((a, b) => b[1].w - a[1].w);
  const [, top] = sorted[0];
  if (top.w / total < 0.18 && total < 20) return null;
  const second = sorted.find(([bin]) => Math.min(Math.abs(bin - sorted[0][0]), 12 - Math.abs(bin - sorted[0][0])) >= 2);
  return { hue: top.h / top.w, secondHue: second ? second[1].h / second[1].w : null, sat: top.s / top.w, weight: top.w / total };
}

/** Paleta final: manual > automática (foto) > personaje > marca. */
export function resolvePalette(opts: { mode: "auto" | "marca" | "manual"; color?: string; dominant?: Dominant | null; character?: string | null }): StoryPalette {
  if (opts.mode === "marca") return BRAND_PALETTE;
  if (opts.mode === "manual" && opts.color && /^#[0-9a-f]{6}$/i.test(opts.color)) return paletteFromColor(opts.color);
  const byName = characterPalette(opts.character);
  if (opts.dominant && opts.dominant.weight >= 0.22) return paletteFromHue(opts.dominant.hue, opts.dominant.secondHue, opts.dominant.sat);
  return byName ?? (opts.dominant ? paletteFromHue(opts.dominant.hue, opts.dominant.secondHue, opts.dominant.sat) : BRAND_PALETTE);
}
