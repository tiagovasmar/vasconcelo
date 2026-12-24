import type { ReactNode } from "react";
import { BRAND, type StoryPalette } from "@/features/marketing/paleta";
import { formatOf } from "@/features/marketing/plantillas";
import { offerDate, offerLabel } from "@/features/marketing/ofertas";
import { fromPriceText, priceLines } from "@/features/marketing/precios";
import type { CampaignSettings, StoryDesign, StoryItem } from "@/features/marketing/tipos";

/**
 * Motor de composición de las historias (1080 × 1920). Es SVG determinístico: lo mismo que se ve en la vista previa es lo que se exporta a PNG
 * (export.ts serializa este mismo SVG con las fuentes y las fotos incrustadas y lo dibuja en un canvas). Sin IA generativa.
 * Zonas seguras: nada crítico arriba de y=250 ni debajo de y=1620. Las cápsulas se dibujan con su proporción real (nunca se deforman ni se recortan).
 */
export const W = 1080;
export const H = 1920;
export const SAFE_TOP = 250;
export const SAFE_BOTTOM = 1620;

/** Marco del lienzo: alto real y, en publicación o cuadrado, la escala con la que entra la composición de la historia. */
type Frame = { h: number; s: number; tx: number; ty: number };
const STORY_FRAME: Frame = { h: H, s: 1, tx: 0, ty: 0 };
/** Plantillas que se componen directamente en el alto de cada formato (las demás se ajustan a escala). */
const NATIVE = new Set<StoryDesign["template"]>(["catalogo", "grilla", "grupos"]);

export type PhotoInfo = { src: string; width: number; height: number; mode: "transparente" | "recortada" | "foto"; dominant?: unknown };
export type Measure = (text: string, family: "anton" | "figtree", size: number, weight?: number) => number;

export type StoryRenderProps = {
  design: StoryDesign;
  items: StoryItem[];
  photos: Record<string, PhotoInfo | undefined>;
  settings: CampaignSettings;
  palette: StoryPalette;
  fonts: { anton: string; figtree: string };
  measure?: Measure;
  /** Guías de stickers y zonas seguras: SOLO en la vista previa, nunca en el PNG. */
  guides?: boolean;
  /** Identificador único para los ids internos del SVG (varias historias en la misma página). */
  idPrefix: string;
};

const ANTON = "VAnton, Anton, Impact, 'Arial Narrow', sans-serif";
const FIG = "VFig, Figtree, 'Segoe UI', Arial, sans-serif";

/** Estimación de ancho si no hay canvas (Anton es condensada). */
const estimate: Measure = (text, family, size) => text.length * size * (family === "anton" ? 0.47 : 0.55);

/** Tamaño de letra que entra en `maxWidth` (sin pasar `maxSize` ni bajar de `minSize`). */
function fit(m: Measure, text: string, family: "anton" | "figtree", maxSize: number, maxWidth: number, minSize = 24, weight?: number) {
  const w = m(text, family, 100, weight);
  if (w <= 0) return maxSize;
  return Math.max(minSize, Math.min(maxSize, Math.floor((maxWidth / w) * 100)));
}

/** Parte un título en 1 o 2 líneas equilibradas (por palabras) y elige el tamaño más grande que entra. */
function titleLayout(m: Measure, text: string, maxSize: number, maxWidth: number, maxLines = 2) {
  const words = text.trim().split(/\s+/);
  const options: string[][] = [[text.trim()]];
  if (maxLines >= 2 && words.length > 1) for (let i = 1; i < words.length; i++) options.push([words.slice(0, i).join(" "), words.slice(i).join(" ")]);
  let best = { lines: options[0], size: 0 };
  for (const lines of options) {
    const size = Math.min(...lines.map((l) => fit(m, l, "anton", maxSize, maxWidth, 20)));
    const score = size - (lines.length - 1) * 8;
    if (score > best.size - (best.lines.length - 1) * 8) best = { lines, size };
  }
  return best;
}

const RARITY: Record<string, string> = { AR: "ART RARE", SAR: "SPECIAL ART RARE", SR: "SUPER RARE", UR: "ULTRA RARE", IR: "ILLUSTRATION RARE", SIR: "SPECIAL ILLUSTRATION RARE", CHR: "CHARACTER RARE", CSR: "CHARACTER SUPER RARE", MUR: "MEGA ULTRA RARE", RR: "DOUBLE RARE", RRR: "TRIPLE RARE", HR: "HYPER RARE" };
export const rarityText = (r: string | null) => (r ? RARITY[r.toUpperCase()] ?? r.toUpperCase() : null);
const up = (s: string | null | undefined) => (s ?? "").toLocaleUpperCase("es-AR");
const displayName = (i: StoryItem | undefined) => up(i?.characterName || i?.title || "");

/* ----------------------------------------------------------------- piezas comunes ----------------------------------------------------------------- */

function Defs({ p, id, fonts }: { p: StoryPalette; id: string; fonts: StoryRenderProps["fonts"] }) {
  return (
    <defs>
      <style>{`@font-face{font-family:'VAnton';src:url(${fonts.anton}) format('woff2');font-weight:400;font-style:normal}@font-face{font-family:'VFig';src:url(${fonts.figtree}) format('woff2');font-weight:100 900;font-style:normal}`}</style>
      <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={p.b1} />
        <stop offset=".52" stopColor={p.b2} />
        <stop offset="1" stopColor={p.b3} />
      </linearGradient>
      <radialGradient id={`${id}-glow`} cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor={p.glow} />
        <stop offset=".55" stopColor={p.glow} stopOpacity=".25" />
        <stop offset="1" stopColor={p.glow} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-glow2`} cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor={p.glow2} />
        <stop offset="1" stopColor={p.glow2} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-vig`} cx=".5" cy=".46" r=".75">
        <stop offset=".55" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".62" />
      </radialGradient>
      <radialGradient id={`${id}-floor`} cx=".5" cy=".5" r=".5">
        <stop offset="0" stopColor="#000" stopOpacity=".7" />
        <stop offset="1" stopColor="#000" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#efdca6" />
        <stop offset=".5" stopColor={BRAND.gold} />
        <stop offset="1" stopColor="#9c7d3c" />
      </linearGradient>
      <linearGradient id={`${id}-lime`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#ecffa6" />
        <stop offset=".6" stopColor={BRAND.lime} />
        <stop offset="1" stopColor="#a9cf2c" />
      </linearGradient>
      <linearGradient id={`${id}-side`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#fff" stopOpacity=".34" />
        <stop offset=".45" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <linearGradient id={`${id}-fadeb`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".72" />
      </linearGradient>
      <filter id={`${id}-noise`} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" stitchTiles="stitch" />
        <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 0" />
      </filter>
      <filter id={`${id}-shadow`} x="-40%" y="-30%" width="180%" height="170%">
        <feDropShadow dx="0" dy="34" stdDeviation="30" floodColor="#000" floodOpacity=".62" />
        <feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#000" floodOpacity=".45" />
      </filter>
      <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="22" /></filter>
      <filter id={`${id}-blur`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="70" /></filter>
      <filter id={`${id}-tshadow`} x="-10%" y="-20%" width="120%" height="160%"><feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#000" floodOpacity=".55" /></filter>
      <pattern id={`${id}-dots`} width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="11" cy="11" r="2.4" fill={p.accent} /></pattern>
      <pattern id={`${id}-lines`} width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(-28)"><rect width="2" height="18" fill="#fff" /></pattern>
    </defs>
  );
}

/** Fondo con profundidad: degradé, luz ambiental detrás de la carta, franja diagonal con filetes dorados, rayos, puntos, textura y viñeta. */
function Backdrop({ p, id, fr = STORY_FRAME, focus = { x: 540, y: 980 }, ghost, ghostSize = 380, flip = false, ambient }: { p: StoryPalette; id: string; fr?: Frame; focus?: { x: number; y: number }; ghost?: string; ghostSize?: number; flip?: boolean; ambient?: PhotoInfo }) {
  const mirror = flip ? `translate(${W} 0) scale(-1 1)` : undefined;
  // El fondo siempre cubre el lienzo entero: si la composición está a escala, se dibuja en coordenadas del lienzo.
  const h = fr.h, k = h / H;
  const inv = fr.s !== 1 || fr.tx || fr.ty ? `scale(${1 / fr.s}) translate(${-fr.tx} ${-fr.ty})` : undefined;
  const f = { x: fr.tx + fr.s * focus.x, y: fr.ty + fr.s * focus.y };
  const gs = ghostSize * Math.sqrt(k);
  return (
    <g transform={inv}>
      <rect width={W} height={h} fill={`url(#${id}-bg)`} />
      {ambient && <image href={ambient.src} x={-200} y={200 * k} width={W + 400} height={1500 * k} preserveAspectRatio="xMidYMid slice" opacity=".34" filter={`url(#${id}-blur)`} />}
      <g transform={mirror}>
        <polygon points={`0,${h * 0.62} ${W},${h * 0.3} ${W},${h * 0.47} 0,${h * 0.79}`} fill={p.b2} opacity=".55" />
        <polygon points={`0,${h * 0.793} ${W},${h * 0.473} ${W},${h * 0.476} 0,${h * 0.796}`} fill={BRAND.gold} opacity=".55" />
        <polygon points={`0,${h * 0.81} ${W},${h * 0.49} ${W},${h * 0.4915} 0,${h * 0.8115}`} fill={BRAND.gold} opacity=".28" />
        <polygon points={`0,${h * 0.2} ${W},${-h * 0.12} ${W},${-h * 0.105} 0,${h * 0.215}`} fill="#000" opacity=".28" />
      </g>
      {ghost && (
        <g transform={`rotate(-8 540 ${960 * k})`} opacity=".9">
          <text x={540} y={760 * k} textAnchor="middle" fontFamily={ANTON} fontSize={gs} fill={p.accent} fillOpacity=".09" stroke={p.accent} strokeOpacity=".22" strokeWidth="2.5" letterSpacing="6">{ghost}</text>
          <text x={540} y={760 * k + gs * 0.95} textAnchor="middle" fontFamily={ANTON} fontSize={gs} fill="none" stroke={p.accent} strokeOpacity=".13" strokeWidth="2" letterSpacing="6">{ghost}</text>
        </g>
      )}
      <ellipse cx={f.x} cy={f.y} rx={640 * fr.s} ry={720 * fr.s} fill={`url(#${id}-glow)`} />
      <ellipse cx={flip ? 120 : 960} cy={1640 * k} rx="520" ry={420 * Math.max(k, 0.7)} fill={`url(#${id}-glow2)`} />
      <g transform={mirror}>
        <g transform={k !== 1 ? `scale(1 ${k})` : undefined}>
          <polygon points="905,250 850,390 890,390 812,560 960,370 915,370 985,250" fill={p.bolt} opacity=".5" />
          <polygon points="1030,520 1000,610 1024,610 980,700 1062,590 1038,590 1072,520" fill={p.bolt} opacity=".32" />
          <polygon points="120,1290 96,1360 116,1360 80,1440 148,1350 128,1350 156,1290" fill={p.accent} opacity=".3" />
        </g>
        <rect x="-40" y={1480 * k} width="360" height="300" fill={`url(#${id}-dots)`} opacity=".13" transform={`rotate(-12 140 ${1630 * k})`} />
        <rect x="760" y={120 * k} width="360" height="200" fill={`url(#${id}-dots)`} opacity=".1" />
        <circle cx="160" cy={520 * k} r={190 * Math.max(k, 0.7)} fill="none" stroke={BRAND.gold} strokeOpacity=".16" strokeWidth="2" />
        <circle cx="160" cy={520 * k} r={150 * Math.max(k, 0.7)} fill="none" stroke={BRAND.gold} strokeOpacity=".1" strokeWidth="1.2" strokeDasharray="4 10" />
      </g>
      <rect width={W} height={h} filter={`url(#${id}-noise)`} opacity=".055" />
      <rect width={W} height={h} fill={`url(#${id}-vig)`} />
    </g>
  );
}

/** Logo oficial: pokebola con la V y la palabra Vasconcelo en Anton inclinada (como en la cabecera de la tienda). */
function Logo({ x, y, size = 60, align = "middle", tcg = true, color = BRAND.paper }: { x: number; y: number; size?: number; align?: "start" | "middle"; tcg?: boolean; color?: string }) {
  const word = size * 0.92;
  const width = size + 16 + word * 5.05 + (tcg ? word * 0.9 : 0);
  const left = align === "middle" ? x - width / 2 : x;
  const s = size / 512;
  return (
    <g transform={`translate(${left} ${y})`}>
      <g transform={`scale(${s})`}>
        <circle cx="256" cy="256" r="228" fill="#fff" />
        <path d="M28 256a228 228 0 0 1 456 0Z" fill="#ed262a" />
        <circle cx="256" cy="256" r="228" fill="none" stroke="#000" strokeWidth="24" />
        <path d="M28 256H484" stroke="#000" strokeWidth="26" />
        <circle cx="256" cy="256" r="118" fill="#fff" stroke="#000" strokeWidth="20" />
        <path d="M240 0L23 1761L358 1761L487 563L602 1761L937 1761L720 0Z" fill="#000" transform="matrix(0.09312890403180012 0 0.019795159477569563 -0.09312890403180012 193.86848814473595 338)" />
      </g>
      <g transform={`translate(${size + 16} ${size * 0.8}) skewX(-10)`}>
        <text x="0" y="0" fontFamily={ANTON} fontSize={word} fill={color} letterSpacing="1">Vasconcelo</text>
        {tcg && <text x={word * 5.05} y="0" fontFamily={ANTON} fontSize={word * 0.62} fill={BRAND.gold} letterSpacing="2">TCG</text>}
      </g>
    </g>
  );
}

/** Píldora de texto (Figtree, mayúsculas espaciadas). */
function Pill({ x, y, text, m, fill = BRAND.lime, color = BRAND.ink, size = 30, align = "middle", stroke }: { x: number; y: number; text: string; m: Measure; fill?: string; color?: string; size?: number; align?: "middle" | "start" | "end"; stroke?: string }) {
  const spacing = size * 0.16;
  const tw = m(text, "figtree", size, 800) + spacing * text.length;
  const w = tw + size * 1.5;
  const h = size * 1.85;
  const left = align === "middle" ? x - w / 2 : align === "end" ? x - w : x;
  return (
    <g>
      <path d={`M${left + 14} ${y} H${left + w} L${left + w - 14} ${y + h} H${left} Z`} fill={fill} stroke={stroke} strokeWidth={stroke ? 2.5 : 0} />
      <text x={left + w / 2} y={y + h * 0.66} textAnchor="middle" fontFamily={FIG} fontWeight={800} fontSize={size} letterSpacing={spacing} fill={color}>{text}</text>
    </g>
  );
}

/** Calificación destacada (dorada) y rareza. */
function Chips({ id, cx, y, item, show, m, size = 34 }: { id: string; cx: number; y: number; item: StoryItem; show: { grade: boolean; rarity: boolean; language: boolean }; m: Measure; size?: number }) {
  const chips: Array<{ text: string; kind: "gold" | "line" }> = [];
  const r = rarityText(item.rarity);
  if (show.rarity && r) chips.push({ text: r, kind: "line" });
  if (show.grade && item.gradeLabel) chips.push({ text: up(item.gradeLabel), kind: "gold" });
  if (show.language && item.language) chips.push({ text: up(item.language), kind: "line" });
  if (!chips.length) return null;
  const gap = 14;
  const widths = chips.map((c) => (c.kind === "gold" ? m(c.text, "anton", size * 1.25) + size * 1.2 : m(c.text, "figtree", size * 0.72, 800) + c.text.length * size * 0.12 + size * 1.2));
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chips.length - 1);
  let x = cx - total / 2;
  const h = size * 1.6;
  return (
    <g>
      {chips.map((c, i) => {
        const w = widths[i];
        const node = c.kind === "gold" ? (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} rx={8} fill={`url(#${id}-gold)`} />
            <text x={x + w / 2} y={y + h * 0.78} textAnchor="middle" fontFamily={ANTON} fontSize={size * 1.25} fill={BRAND.ink} letterSpacing="1.5">{c.text}</text>
          </g>
        ) : (
          <g key={i}>
            <rect x={x} y={y} width={w} height={h} rx={8} fill="#000" fillOpacity=".32" stroke={BRAND.paper} strokeOpacity=".55" strokeWidth="2" />
            <text x={x + w / 2} y={y + h * 0.64} textAnchor="middle" fontFamily={FIG} fontWeight={800} fontSize={size * 0.72} letterSpacing={size * 0.12} fill={BRAND.paper}>{c.text}</text>
          </g>
        );
        x += w + gap;
        return node;
      })}
    </g>
  );
}

/**
 * Cápsula (o producto) con su proporción real dentro de una caja (cx, cy = centro; maxH, maxW = límites). Sombra realista por el contorno
 * (la foto recortada tiene fondo transparente) + sombra de apoyo. La foto no se altera: ni ilustración, ni calificación, ni certificadora.
 */
function Capsule({ id, photo, cx, cy, maxH, maxW, tilt = 0, shadow = 1, glow = true, label }: { id: string; photo?: PhotoInfo; cx: number; cy: number; maxH: number; maxW: number; tilt?: number; shadow?: number; glow?: boolean; label?: string }) {
  const ratio = photo ? photo.width / photo.height : 1 / 1.69;
  let h = maxH, w = h * ratio;
  if (w > maxW) { w = maxW; h = w / ratio; }
  const x = cx - w / 2, y = cy - h / 2;
  const framed = photo?.mode === "foto";
  const clipId = `${id}-clip-${Math.round(cx)}-${Math.round(cy)}`;
  return (
    <g>
      {glow && <ellipse cx={cx} cy={cy} rx={w * 0.9} ry={h * 0.62} fill={`url(#${id}-glow)`} opacity=".9" />}
      <ellipse cx={cx} cy={y + h + 18} rx={w * 0.62} ry={Math.max(18, w * 0.07)} fill={`url(#${id}-floor)`} opacity={0.85 * shadow} />
      <g transform={`rotate(${tilt} ${cx} ${cy})`}>
        {photo ? (
          <>
            {framed && <defs><clipPath id={clipId}><rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.04} /></clipPath></defs>}
            <g filter={shadow > 0.02 ? `url(#${id}-shadow)` : undefined} opacity={1}>
              <image href={photo.src} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" clipPath={framed ? `url(#${clipId})` : undefined} style={{ opacity: 1 }} />
            </g>
            {framed && <rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) * 0.04} fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="3" />}
          </>
        ) : (
          <g>
            <rect x={x} y={y} width={w} height={h} rx={w * 0.05} fill="#000" fillOpacity=".35" stroke={BRAND.paper} strokeOpacity=".4" strokeWidth="3" strokeDasharray="12 10" />
            <text x={cx} y={cy} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={Math.max(18, w * 0.07)} fill={BRAND.paper} fillOpacity=".75">{label ?? "Sin foto"}</text>
          </g>
        )}
      </g>
    </g>
  );
}
/** Caja que ocupa una cápsula dentro de un recuadro (para ubicar textos debajo). */
function capsuleBox(photo: PhotoInfo | undefined, maxH: number, maxW: number) {
  const ratio = photo ? photo.width / photo.height : 1 / 1.69;
  let h = maxH, w = h * ratio;
  if (w > maxW) { w = maxW; h = w / ratio; }
  return { w, h };
}

const SALE = "#d23a22";
/** Precio anterior de un producto en oferta, en la moneda principal. */
const beforeText = (i: StoryItem, mode: CampaignSettings["priceMode"]) =>
  i.offerPct === undefined ? null : priceLines({ priceUsdMinor: i.previousPriceUsdMinor ?? null, priceArsMinor: i.previousPriceArsMinor ?? null }, mode).main;

/** Texto tachado (precio anterior), desde la izquierda. */
function Struck({ x, y, text, size, m, color = BRAND.paper }: { x: number; y: number; text: string; size: number; m: Measure; color?: string }) {
  const w = m(text, "anton", size);
  return (
    <g>
      <text x={x} y={y} fontFamily={ANTON} fontSize={size} fill={color} fillOpacity=".75">{text}</text>
      <line x1={x - size * 0.1} y1={y - size * 0.36} x2={x + w + size * 0.1} y2={y - size * 0.36} stroke={SALE} strokeWidth={Math.max(3, size * 0.11)} strokeLinecap="round" />
    </g>
  );
}

/** Descuento chico para las fichas de catálogos y listas. */
function PctBadge({ x, y, r, pct }: { x: number; y: number; r: number; pct: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={SALE} stroke="#fff" strokeWidth={r * 0.08} />
      <text x={x} y={y + r * 0.29} textAnchor="middle" fontFamily={ANTON} fontSize={r * 0.8} fill="#fff">{`-${pct}%`}</text>
    </g>
  );
}

const SIGN_COLORS = { rojo: { bg: SALE, ink: "#fff" }, lima: { bg: BRAND.lime, ink: BRAND.ink }, dorado: { bg: BRAND.gold, ink: BRAND.ink } } as const;
const SIGN_SOLO = new Set<StoryDesign["template"]>(["premium", "personaje", "precio", "oferta"]);

/** Cartel de oferta: automático con el descuento, o el texto que se elija, sobre cualquier plantilla. */
function Sign({ c }: { c: Ctx }) {
  const o = c.o, solo = SIGN_SOLO.has(c.design.template);
  const pct = solo && !o.priceText?.trim() && show(o, "showPrice") ? c.items[0]?.offerPct : undefined;
  const text = up(o.sign ?? (pct ? `${pct}% OFF` : "")).trim();
  if (!text) return null;
  const { bg, ink } = SIGN_COLORS[o.signColor ?? "rojo"];
  const shape = o.signShape ?? "estrella";
  const k = (o.signScale ?? 1) * (NATIVE.has(c.design.template) ? 0.7 : 1);
  const low = c.design.template === "oferta" || c.design.template === "precio";
  const y = (NATIVE.has(c.design.template) ? (c.story ? 330 : 120) : c.design.template === "personaje" ? 560 : low ? 1215 : 730) + (o.signY ?? 0);
  const t = titleLayout(c.m, text, shape === "cinta" ? 84 : 104, shape === "cinta" ? 400 : 220, shape === "cinta" ? 1 : 2);
  const lh = t.size * 1.02, w = Math.max(...t.lines.map((l) => c.m(l, "anton", t.size))) + 70;
  // Arranca siempre entero dentro de la imagen, por ancho que sea; después se mueve a gusto.
  const x = Math.min(NATIVE.has(c.design.template) ? 950 : low ? 895 : 865, W - 24 - (shape === "cinta" ? w / 2 + 14 : 164) * k) + (o.signX ?? 0);
  const points = Array.from({ length: 36 }, (_, i) => { const r = i % 2 ? 142 : 164, a = (i / 36) * Math.PI * 2; return `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`; }).join(" ");
  return (
    <g data-cartel={shape} transform={`translate(${x} ${y}) rotate(${shape === "cinta" ? -7 : -10}) scale(${k})`} filter={`url(#${c.id}-tshadow)`}>
      {shape === "estrella" && <polygon points={points} fill={bg} />}
      {shape === "circulo" && <circle r="154" fill={bg} />}
      {shape !== "cinta" && <circle r="130" fill="none" stroke={ink} strokeOpacity=".55" strokeWidth="3" />}
      {shape === "cinta" && <path d={`M${-w / 2} ${-t.size * 0.72} H${w / 2} l-22 ${t.size * 0.72} l22 ${t.size * 0.72} H${-w / 2} l22 ${-t.size * 0.72} Z`} fill={bg} />}
      {t.lines.map((l, i) => <text key={i} x="0" y={t.size * 0.37 + (i - (t.lines.length - 1) / 2) * lh} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={ink}>{l}</text>)}
    </g>
  );
}

/** Precio grande (lima) con la segunda moneda chica. */
function Price({ id, x, y, item, mode, priceText, scale = 1, align = "middle", size = 120, m, beforeBelow = false }: { id: string; x: number; y: number; item: StoryItem; mode: CampaignSettings["priceMode"]; priceText?: string; scale?: number; align?: "middle" | "start" | "end"; size?: number; m: Measure; beforeBelow?: boolean }) {
  const lines = priceLines(item, mode, priceText);
  if (!lines.main) return null;
  // En oferta: el precio anterior tachado al lado (o debajo). Con un precio escrito a mano no se muestra.
  const before = lines.edited ? null : beforeText(item, mode);
  const side = before && !beforeBelow ? before : null;
  let fs = size * scale;
  if (side) fs *= Math.min(1, 980 / (m(side, "anton", fs * 0.55) + fs * 0.25 + m(lines.main, "anton", fs) + (lines.secondary ? 20 + m(lines.secondary, "figtree", Math.max(26, fs * 0.3), 700) : 0)));
  const sideW = side ? m(side, "anton", fs * 0.55) + fs * 0.25 : 0;
  const mainW = m(lines.main, "anton", fs);
  const sec = lines.secondary;
  const secFs = Math.max(26, fs * 0.3);
  const secW = sec ? m(sec, "figtree", secFs, 700) : 0;
  const gap = sec ? 20 : 0;
  const total = sideW + mainW + gap + secW;
  const start = align === "middle" ? x - total / 2 : align === "end" ? x - total : x;
  const left = start + sideW;
  return (
    <g filter={`url(#${id}-tshadow)`}>
      <text x={left} y={y} fontFamily={ANTON} fontSize={fs} fill={BRAND.lime} letterSpacing="1">{lines.main}</text>
      {sec && <text x={left + mainW + gap} y={y - fs * 0.08} fontFamily={FIG} fontWeight={700} fontSize={secFs} fill={BRAND.paper}>{sec}</text>}
      {side && <Struck x={start} y={y} text={side} size={fs * 0.55} m={m} />}
      {before && beforeBelow && <Struck x={x - m(before, "anton", fs * 0.6)} y={y + fs * 0.78} text={before} size={fs * 0.6} m={m} />}
    </g>
  );
}

/** Pie con la web y el usuario de Instagram (configurable; vacío = no se muestra). */
function Footer({ y, settings, o, m, cta }: { y: number; settings: CampaignSettings; o: StoryDesign["overrides"]; m: Measure; cta?: string }) {
  const web = o.showWeb === false ? "" : settings.web;
  const ig = o.showInstagram === false || !settings.instagram ? "" : `@${settings.instagram.replace(/^@/, "")}`;
  const text = o.showCta === false ? "" : cta ?? (web ? `Más información en ${web}` : "");
  return (
    <g>
      {text && <text x={540} y={y} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={fit(m, text, "figtree", 36, 940, 22, 700)} fill={BRAND.paper}>{text}</text>}
      {ig && <text x={540} y={y + 44} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={28} fill={BRAND.gold} letterSpacing="1">{ig}</text>}
    </g>
  );
}

/** Espacio libre para un sticker real de Instagram: solo una guía punteada en la vista previa (no se exporta ni simula funcionar). */
function StickerSlot({ x, y, w, h, label, guides }: { x: number; y: number; w: number; h: number; label: string; guides?: boolean }) {
  if (!guides) return null;
  return (
    <g data-guia="sticker">
      <rect x={x} y={y} width={w} height={h} rx={26} fill="#fff" fillOpacity=".06" stroke="#fff" strokeOpacity=".7" strokeWidth="3" strokeDasharray="14 12" />
      <text x={x + w / 2} y={y + h / 2 + 10} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={26} fill="#fff" fillOpacity=".8">{label}</text>
    </g>
  );
}

function SafeGuides({ guides }: { guides?: boolean }) {
  if (!guides) return null;
  return (
    <g data-guia="zonas" pointerEvents="none">
      <rect x="0" y="0" width={W} height={SAFE_TOP} fill="#ff3b3b" fillOpacity=".08" />
      <rect x="0" y={SAFE_BOTTOM} width={W} height={H - SAFE_BOTTOM} fill="#ff3b3b" fillOpacity=".08" />
      <line x1="0" x2={W} y1={SAFE_TOP} y2={SAFE_TOP} stroke="#ff3b3b" strokeOpacity=".6" strokeDasharray="10 8" strokeWidth="2" />
      <line x1="0" x2={W} y1={SAFE_BOTTOM} y2={SAFE_BOTTOM} stroke="#ff3b3b" strokeOpacity=".6" strokeDasharray="10 8" strokeWidth="2" />
    </g>
  );
}

/** Sello de estado (VENDIDO / RESERVADO / AGOTADO) sobre la parte baja de la cápsula: nunca sobre la etiqueta de la calificación. */
function Stamp({ cx, cy, kind }: { cx: number; cy: number; kind: "vendido" | "reservado" | "agotado" }) {
  const color = kind === "reservado" ? BRAND.gold : "#d23a22";
  const text = up(kind);
  return (
    <g transform={`rotate(-13 ${cx} ${cy})`}>
      <rect x={cx - 330} y={cy - 92} width="660" height="184" rx="18" fill="#0a0a0a" fillOpacity=".55" stroke={color} strokeWidth="12" />
      <rect x={cx - 310} y={cy - 72} width="620" height="144" rx="10" fill="none" stroke={color} strokeWidth="4" />
      <text x={cx} y={cy + 48} textAnchor="middle" fontFamily={ANTON} fontSize="138" fill={color} letterSpacing="10">{text}</text>
    </g>
  );
}

/* -------------------------------------------------------------------- plantillas -------------------------------------------------------------------- */

type Ctx = StoryRenderProps & { m: Measure; id: string; o: StoryDesign["overrides"]; fr: Frame; h: number; story: boolean };

const show = (o: StoryDesign["overrides"], key: keyof StoryDesign["overrides"], def = true) => (o[key] === undefined ? def : Boolean(o[key]));
const ts = (o: StoryDesign["overrides"]) => o.titleScale ?? 1;

function TopBrand({ o, y = 262, left = false }: { o: StoryDesign["overrides"]; y?: number; left?: boolean }) {
  return show(o, "showLogo") ? <Logo x={left ? 70 : 540} y={y} size={58} align={left ? "start" : "middle"} /> : null;
}

function Premium(c: Ctx) {
  const item = c.items[0];
  const photo = item ? c.photos[item.key] : undefined;
  const o = c.o;
  const name = o.title || displayName(item);
  const t = titleLayout(c.m, name, 170 * ts(o), 960, 1);
  const eyebrow = o.eyebrow ?? (item?.offerPct !== undefined ? offerLabel(c.settings.offerUntil) : c.design.template === "estado" ? "SINGLE DESTACADO" : item?.status === "proximamente" ? "PRÓXIMAMENTE" : "NUEVO INGRESO");
  const scale = o.cardScale ?? 1;
  const capH = 710 * scale;
  const capCy = 950 + (o.cardY ?? 0);
  const setLine = [show(o, "showSet") ? item?.setName : null, show(o, "showLanguage") ? item?.language : null].filter(Boolean).join(" · ");
  const hasPrice = show(o, "showPrice", c.design.template !== "estado") && item && priceLines(item, c.settings.priceMode, o.priceText).main;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540 + (o.cardX ?? 0), y: capCy }} />
      <TopBrand o={o} />
      {show(o, "showEyebrow") && <Pill x={540} y={346} text={eyebrow} m={c.m} size={28} />}
      {show(o, "showTitle") && <text x={540} y={416 + t.size * 0.86} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={BRAND.paper} filter={`url(#${c.id}-tshadow)`} letterSpacing="2">{t.lines[0]}</text>}
      {item && <Capsule id={c.id} photo={photo} cx={540 + (o.cardX ?? 0)} cy={capCy} maxH={capH} maxW={640 * scale} tilt={o.cardTilt ?? 0} shadow={o.shadow ?? 1} />}
      {item && o.stamp && <Stamp cx={540 + (o.cardX ?? 0)} cy={capCy + capH * 0.18} kind={o.stamp} />}
      {item && <Chips id={c.id} cx={540} y={1320} item={item} show={{ grade: show(o, "showGrade"), rarity: true, language: false }} m={c.m} size={32} />}
      {hasPrice ? <Price id={c.id} x={540} y={1488} item={item} mode={c.settings.priceMode} priceText={o.priceText} scale={o.priceScale ?? 1} size={112} m={c.m} /> : setLine ? <text x={540} y={1480} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={34} fill={BRAND.paper} fillOpacity=".85">{setLine}</text> : null}
      {hasPrice && setLine && <text x={540} y={1525} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={26} fill={BRAND.paper} fillOpacity=".7">{setLine}</text>}
      {c.design.template === "estado" && show(o, "followLine", true)
        ? <Footer y={1568} settings={c.settings} o={o} m={c.m} cta={o.cta ?? "Seguinos para enterarte de los próximos ingresos"} />
        : <Footer y={1568} settings={c.settings} o={o} m={c.m} cta={o.cta} />}
    </g>
  );
}

function Personaje(c: Ctx) {
  const item = c.items[0];
  const photo = item ? c.photos[item.key] : undefined;
  const o = c.o;
  const ghost = displayName(item);
  const scale = o.cardScale ?? 1;
  const capH = 850 * scale;
  const cx = 540 + (o.cardX ?? 0), cy = 835 + (o.cardY ?? 0);
  const name = o.title || ghost;
  const nameSize = fit(c.m, name, "anton", 150 * ts(o), 940, 40);
  const ghostSize = fit(c.m, ghost, "anton", 420, 1500, 160);
  const box = capsuleBox(photo, capH, 680 * scale);
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: cx, y: cy }} ghost={ghost} ghostSize={ghostSize} ambient={photo} flip />
      {/* Luz lateral detrás de la cápsula (no la cubre). */}
      <polygon points={`${cx - box.w * 1.1},${cy - box.h * 0.75} ${cx - box.w * 0.2},${cy - box.h * 0.75} ${cx + box.w * 0.35},${cy + box.h * 0.75} ${cx - box.w * 0.55},${cy + box.h * 0.75}`} fill={`url(#${c.id}-side)`} opacity=".8" />
      <TopBrand o={o} left={Boolean(item && show(o, "showPrice") && priceLines(item, c.settings.priceMode, o.priceText).main)} />
      {item && <Capsule id={c.id} photo={photo} cx={cx} cy={cy} maxH={capH} maxW={680 * scale} tilt={o.cardTilt ?? 5} shadow={o.shadow ?? 1} />}
      {show(o, "showEyebrow") && <Pill x={540} y={1276} text={o.eyebrow ?? (item?.offerPct !== undefined ? offerLabel(c.settings.offerUntil) : item?.status === "proximamente" ? "PRÓXIMAMENTE" : "PERSONAJE DESTACADO")} m={c.m} size={26} />}
      {show(o, "showTitle") && <text x={540} y={1346 + nameSize * 0.82} textAnchor="middle" fontFamily={ANTON} fontSize={nameSize} fill={BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{name}</text>}
      {item && <Chips id={c.id} cx={540} y={1366 + nameSize * 0.86} item={item} show={{ grade: show(o, "showGrade"), rarity: true, language: false }} m={c.m} size={26} />}
      {item && show(o, "showPrice") && <Price id={c.id} x={1010} y={326} item={item} mode={c.settings.priceMode} priceText={o.priceText} scale={o.priceScale ?? 1} size={84} align="end" m={c.m} beforeBelow />}
      <Footer y={1568} settings={c.settings} o={o} m={c.m} cta={o.cta} />
    </g>
  );
}

/** Ficha chica (catálogo, grillas, precio accesible, encuestas): cápsula + nombre + calificación + precio, sin huecos. */
function Cell({ c, item, cx, top, capH, capW, nameSize = 46, showPrice = true, number, tilt = 0, color = BRAND.paper, nameMax }: { nameMax?: number; c: Ctx; item: StoryItem; cx: number; top: number; capH: number; capW: number; nameSize?: number; showPrice?: boolean; number?: number; tilt?: number; color?: string }) {
  const photo = c.photos[item.key];
  const k = c.o.cardScale ?? 1;
  const cy = top + capH / 2;
  const box = capsuleBox(photo, capH * k, capW * k);
  const capBottom = cy + box.h / 2;
  const name = displayName(item);
  const nameOn = show(c.o, "showName");
  const ns = fit(c.m, name, "anton", nameSize * (c.o.nameScale ?? 1), nameMax ?? Math.max(capW + 60, nameSize * 4), 16);
  const price = showPrice && show(c.o, "showPrice") ? priceLines(item, c.settings.priceMode).main : null;
  const grade = show(c.o, "showGrade") ? item.gradeLabel : null;
  const before = price ? beforeText(item, c.settings.priceMode) : null;
  let ps = Math.round(Math.min(46, Math.max(24, nameSize)) * (c.o.priceScale ?? 1));
  // En oferta entra también el precio anterior: si no alcanza el ancho, se achica todo el renglón.
  if (before && price) ps = Math.floor(ps * Math.min(1, (capW + 12) / ((grade ? c.m(up(grade), "anton", ps * 0.74) + ps * 0.52 + 14 : 0) + c.m(before, "anton", ps * 0.68) + 12 + c.m(price, "anton", ps))));
  const gs = Math.round(ps * 0.74);
  const badgeR = Math.min(62, Math.max(30, box.w * 0.17));
  const badge = Math.min(44, Math.max(22, box.w * 0.16));
  return (
    <g>
      <Capsule id={c.id} photo={photo} cx={cx} cy={cy} maxH={capH * k} maxW={capW * k} tilt={tilt} shadow={c.o.shadow ?? 1} />
      {number !== undefined && (
        <g>
          <circle cx={cx - box.w / 2 + 6} cy={cy - box.h / 2 + 6} r={badge} fill={BRAND.lime} stroke={BRAND.ink} strokeWidth="5" />
          <text x={cx - box.w / 2 + 6} y={cy - box.h / 2 + 6 + badge * 0.45} textAnchor="middle" fontFamily={ANTON} fontSize={badge * 1.3} fill={BRAND.ink}>{number}</text>
        </g>
      )}
      {(item.status === "proximamente" || item.status === "reservado" || item.status === "vendido" || item.status === "agotado") && (
        <Pill x={cx} y={capBottom - Math.min(70, box.h * 0.2)} text={item.status === "proximamente" ? "EN CAMINO" : up(item.status)} m={c.m} size={Math.min(22, Math.max(14, box.w * 0.08))} fill={item.status === "reservado" ? BRAND.gold : "#d23a22"} color={item.status === "reservado" ? BRAND.ink : "#fff"} />
      )}
      {item.offerPct ? <PctBadge x={Math.min(cx + box.w / 2 - 4, W - 14 - badgeR)} y={cy - box.h / 2 + 8} r={badgeR} pct={item.offerPct} /> : null}
      {nameOn && <text x={cx} y={capBottom + 22 + ns * 0.86} textAnchor="middle" fontFamily={ANTON} fontSize={ns} fill={color} letterSpacing="1">{name}</text>}
      {(grade || price) && (() => {
        const gw = grade ? c.m(up(grade), "anton", gs) + gs * 0.7 : 0;
        const pw = price ? c.m(price, "anton", ps) : 0;
        const gap = grade && price ? 14 : 0;
        const bw = before ? c.m(before, "anton", ps * 0.68) + 12 : 0;
        const left = cx - (gw + gap + bw + pw) / 2;
        const y = capBottom + (nameOn ? 34 + ns * 0.86 : 16);
        return (
          <g>
            {grade && <rect x={left} y={y} width={gw} height={ps} rx={6} fill={`url(#${c.id}-gold)`} />}
            {grade && <text x={left + gw / 2} y={y + ps * 0.8} textAnchor="middle" fontFamily={ANTON} fontSize={gs} fill={BRAND.ink}>{up(grade)}</text>}
            {before && <Struck x={left + gw + gap} y={y + ps * 0.89} text={before} size={ps * 0.68} m={c.m} color={color} />}
            {price && <text x={left + gw + gap + bw} y={y + ps * 0.89} fontFamily={ANTON} fontSize={ps} fill={BRAND.lime}>{price}</text>}
          </g>
        );
      })()}
    </g>
  );
}

/** ¿Bajó el precio? Compara en dólares si hay ambos; si no, en pesos. */
export function priceDropped(item: StoryItem): boolean | null {
  if (item.previousPriceUsdMinor != null && item.priceUsdMinor !== null) return item.previousPriceUsdMinor > item.priceUsdMinor;
  if (item.previousPriceArsMinor != null && item.priceArsMinor !== null) return item.previousPriceArsMinor > item.priceArsMinor;
  return null;
}

/** «Cambio de precio»: el producto con su precio nuevo grande; si bajó, el anterior tachado arriba. */
function Precio(c: Ctx) {
  const item = c.items[0];
  const sale = c.design.template === "oferta" || item?.offerPct !== undefined;
  const photo = item ? c.photos[item.key] : undefined;
  const o = c.o;
  const dropped = item ? priceDropped(item) : null;
  const name = o.title || displayName(item);
  const t = titleLayout(c.m, name, 150 * ts(o), 960, 2);
  const scale = o.cardScale ?? 1;
  const capH = 640 * scale;
  const capCy = 960 + (o.cardY ?? 0);
  const now = item ? priceLines(item, c.settings.priceMode, o.priceText) : { main: null, secondary: null };
  const before = item && dropped && !("edited" in now && now.edited && sale) && show(o, "showPrice") && c.settings.priceMode !== "ninguno"
    ? priceLines({ priceUsdMinor: item.previousPriceUsdMinor ?? null, priceArsMinor: item.previousPriceArsMinor ?? null }, c.settings.priceMode).main : null;
  const beforeSize = 64;
  const beforeW = before ? c.m(before, "anton", beforeSize) : 0;
  const titleY = 416;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540 + (o.cardX ?? 0), y: capCy }} />
      <TopBrand o={o} />
      {show(o, "showEyebrow") && <Pill x={540} y={346} text={o.eyebrow ?? (sale ? offerLabel(c.settings.offerUntil) : dropped ? "BAJÓ DE PRECIO" : "NUEVO PRECIO")} m={c.m} size={30} fill={dropped ? BRAND.gold : BRAND.lime} />}
      {show(o, "showTitle") && t.lines.map((line, k) => <text key={k} x={540} y={titleY + t.size * 0.86 + k * t.size * 0.92} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={BRAND.paper} filter={`url(#${c.id}-tshadow)`} letterSpacing="2">{line}</text>)}
      {item && <Capsule id={c.id} photo={photo} cx={540 + (o.cardX ?? 0)} cy={capCy + (t.lines.length > 1 ? 50 : 0)} maxH={capH - (t.lines.length > 1 ? 80 : 0)} maxW={600 * scale} tilt={o.cardTilt ?? 0} shadow={o.shadow ?? 1} />}
      {before && (
        <g>
          <text x={540} y={1380} textAnchor="middle" fontFamily={ANTON} fontSize={beforeSize} fill={BRAND.paper} fillOpacity=".7">{before}</text>
          <line x1={540 - beforeW / 2 - 10} y1={1380 - beforeSize * 0.32} x2={540 + beforeW / 2 + 10} y2={1380 - beforeSize * 0.32} stroke="#d23a22" strokeWidth="7" strokeLinecap="round" />
        </g>
      )}
      {item && now.main && show(o, "showPrice") && <Price id={c.id} x={540} y={1508} item={{ ...item, offerPct: undefined }} mode={c.settings.priceMode} priceText={o.priceText} scale={o.priceScale ?? 1} size={124} m={c.m} />}
      <Footer y={1568} settings={c.settings} o={o} m={c.m} cta={o.cta} />
    </g>
  );
}

/** ¿El color es claro? (para elegir texto oscuro sobre fondos claros). */
function isLight(hex: string) {
  const v = Number.parseInt(hex.slice(1), 16);
  if (!Number.isFinite(v)) return false;
  const r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 160;
}

/** Ficha de «Lista para grupos»: tarjeta blanca con la foto y una franja con el precio (y el nombre si se pide). */
function GroupTile({ c, item, x, y, w, h }: { c: Ctx; item: StoryItem; x: number; y: number; w: number; h: number }) {
  const o = c.o;
  const photo = c.photos[item.key];
  const lines = priceLines(item, c.settings.priceMode === "ninguno" ? "usd" : c.settings.priceMode);
  const priceOn = show(o, "showPrice") && Boolean(lines.main);
  const nameOn = show(o, "showName", false);
  const before = priceOn ? beforeText(item, c.settings.priceMode === "ninguno" ? "usd" : c.settings.priceMode) : null;
  const full = Math.max(20, Math.min(84, w * 0.125, h * 0.12)) * (o.priceScale ?? 1);
  const size = before && lines.main ? Math.min(full, full * (w - 30) / (c.m(before, "anton", full * 0.62) + full * 0.25 + c.m(lines.main, "anton", full))) : full;
  const beforeW = before ? c.m(before, "anton", size * 0.62) + size * 0.25 : 0;
  const rowX = x + w / 2 - (beforeW + (lines.main ? c.m(lines.main, "anton", size) : 0)) / 2;
  const ns = fit(c.m, displayName(item), "figtree", Math.max(16, Math.min(40, w * 0.08)) * (o.nameScale ?? 1), w - 30, 12, 800);
  const bar = (priceOn ? size * (lines.secondary ? 2.25 : 1.55) : 0) + (nameOn ? ns * 1.6 : 0);
  const k = o.cardScale ?? 1;
  const iw = (w - 40) * k, ih = Math.max(10, (h - bar - 40) * k);
  const clip = `${c.id}-tile-${Math.round(x)}-${Math.round(y)}`;
  return (
    <g>
      <defs><clipPath id={clip}><rect x={x} y={y} width={w} height={h} rx={24} /></clipPath></defs>
      <g clipPath={`url(#${clip})`}>
        <rect x={x} y={y} width={w} height={h} fill="#fff" />
        {photo
          ? <image href={photo.src} x={x + (w - iw) / 2} y={y + (h - bar - ih) / 2} width={iw} height={ih} preserveAspectRatio="xMidYMid meet" />
          : <text x={x + w / 2} y={y + (h - bar) / 2} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={24} fill={BRAND.ink} fillOpacity=".6">Sin foto</text>}
        {bar > 0 && <rect x={x} y={y + h - bar} width={w} height={bar} fill={BRAND.emerald} />}
        {nameOn && <text x={x + w / 2} y={y + h - bar + ns * 1.15} textAnchor="middle" fontFamily={FIG} fontWeight={800} fontSize={ns} fill="#fff">{displayName(item)}</text>}
        {before && <Struck x={rowX} y={y + h - (lines.secondary ? size * 1.02 : size * 0.4)} text={before} size={size * 0.62} m={c.m} color="#fff" />}
        {priceOn && <text x={before ? rowX + beforeW : x + w / 2} y={y + h - (lines.secondary ? size * 1.02 : size * 0.4)} textAnchor={before ? "start" : "middle"} fontFamily={ANTON} fontSize={size} fill="#fff" letterSpacing="1">{lines.main}</text>}
        {priceOn && lines.secondary && <text x={x + w / 2} y={y + h - size * 0.32} textAnchor="middle" fontFamily={FIG} fontWeight={800} fontSize={size * 0.6} fill="#f7d793">{lines.secondary}</text>}
        {item.offerPct ? <PctBadge x={x + w - Math.min(62, w * 0.15) - 12} y={y + Math.min(62, w * 0.15) + 12} r={Math.min(62, w * 0.15)} pct={item.offerPct} /> : null}
      </g>
    </g>
  );
}

/**
 * Catálogo 2×2, grilla 3×3 y lista para grupos. Se componen en el alto real del formato (historia, publicación o cuadrado), así las cartas
 * ocupan todo el espacio libre: arriba logo, título y subtítulo (cada uno se puede ocultar) y abajo el llamado a la acción.
 */
function Grid(c: Ctx, kind: "catalogo" | "grilla" | "grupos") {
  const o = c.o;
  const n = c.items.length;
  const h = c.h;
  const groups = kind === "grupos";
  const flat = groups && (o.bgMode ?? "manual") === "manual";
  const bg = o.bgColor ?? "#e8e5db";
  const ink = flat && isLight(bg) ? BRAND.ink : BRAND.paper;
  const available = c.items.every((i) => i.status === "disponible");
  const singlesOnly = c.items.every((i) => i.source !== "producto");
  const allOffers = n > 0 && c.items.every((i) => i.offerPct !== undefined);
  const until = offerDate(c.settings.offerUntil);
  const subtitle = o.subtitle ?? (allOffers && until ? `Hasta el ${until}` : undefined);
  const title = o.title ?? (allOffers ? "OFERTAS" : groups ? "PRECIOS" : available ? (singlesOnly ? "SINGLES DISPONIBLES" : "DISPONIBLES AHORA") : c.items.every((i) => i.status === "proximamente") ? "PRÓXIMAMENTE" : singlesOnly ? "SELECCIÓN DE SINGLES" : "SELECCIÓN VASCONCELO");
  const cta = o.cta ?? (available && c.settings.web ? `Comprá directamente en ${c.settings.web}` : "Escribinos por privado");
  const logoOn = show(o, "showLogo", !groups);
  const titleOn = show(o, "showTitle", !groups);
  const subOn = show(o, "showSubtitle") && Boolean(subtitle);
  const ctaOn = show(o, "showCta", !groups) && Boolean(cta);
  const big = c.story ? 1 : h >= 1300 ? 0.86 : 0.74;
  let y = c.story ? 262 : 40;
  const logoY = y, logoSize = Math.round(58 * (c.story ? 1 : 0.86));
  if (logoOn) y += logoSize + (c.story ? 30 : 20);
  const t = titleLayout(c.m, title, 124 * big * ts(o), 960, 1);
  const titleY = y + t.size * 0.86;
  if (titleOn) y += t.size + 16;
  const subSize = Math.round(32 * big);
  const subY = y + subSize * 0.8;
  if (subOn) y += subSize + 20;
  if (logoOn || titleOn || subOn) y += c.story ? 14 : 8;
  const footY = c.story ? 1608 : h - 30;
  const bottom = ctaOn ? footY - (c.story ? 60 : 48) : c.story ? 1615 : h - 26;
  const cols = n <= 1 ? 1 : kind === "catalogo" ? (n === 3 ? 3 : 2) : n <= 3 ? n : n === 4 ? 2 : 3;
  const rows = Math.max(1, Math.ceil(n / cols));
  const mx = groups ? 30 : 36, gx = groups ? 20 : 24, gy = groups ? 20 : c.story ? 30 : 18;
  const cw = (W - 2 * mx - gx * (cols - 1)) / cols;
  const chh = (bottom - y - gy * (rows - 1)) / rows;
  // Texto debajo de cada carta (nombre + precio), proporcional a la celda.
  const nameSize = Math.max(18, Math.min(cols === 1 ? 84 : cols === 2 ? 56 : 40, cw * 0.13, chh * 0.1));
  const nameOn = show(o, "showName");
  const priceRow = (show(o, "showPrice") && c.settings.priceMode !== "ninguno") || (show(o, "showGrade") && c.items.some((i) => i.gradeLabel));
  const textH = (nameOn ? nameSize * (o.nameScale ?? 1) * 1.02 + 24 : 0) + (priceRow ? Math.min(46, Math.max(24, nameSize)) * (o.priceScale ?? 1) + 22 : 0);
  return (
    <g>
      {flat ? <rect width={W} height={h} fill={bg} /> : <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: (y + bottom) / 2 }} />}
      {logoOn && <Logo x={540} y={logoY} size={logoSize} color={ink} />}
      {titleOn && <text x={540} y={titleY} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={ink} letterSpacing="2" filter={flat ? undefined : `url(#${c.id}-tshadow)`}>{t.lines[0]}</text>}
      {subOn && <text x={540} y={subY} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={subSize} fill={flat ? ink : BRAND.gold}>{subtitle}</text>}
      {c.items.map((it, i) => {
        const row = Math.floor(i / cols);
        const inRow = Math.min(cols, n - row * cols);
        const x = mx + ((i % cols) + (cols - inRow) / 2) * (cw + gx);
        const top = y + row * (chh + gy);
        if (groups) return <GroupTile key={it.key} c={c} item={it} x={x} y={top} w={cw} h={chh} />;
        return <Cell key={it.key} c={c} item={it} cx={x + cw / 2} top={top} capH={Math.max(40, chh - textH)} capW={cw - (cols === 1 ? 300 : 12)} nameSize={nameSize} nameMax={cw - 40} color={ink} />;
      })}
      {ctaOn && <text x={540} y={footY} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={fit(c.m, cta, "figtree", Math.round(36 * Math.max(big, 0.85)), 940, 20, 700)} fill={ink}>{cta}</text>}
    </g>
  );
}

/** Abanico 3D de 3 a 7 cápsulas: la central adelante y más grande. */
function Fan({ c, items, cy, baseH }: { c: Ctx; items: StoryItem[]; cy: number; baseH: number }) {
  const n = items.length;
  const mid = (n - 1) / 2;
  const spread = n <= 3 ? 280 : n <= 5 ? 150 : 104;
  const order = items.map((it, i) => ({ it, i, d: Math.abs(i - mid) })).sort((a, b) => b.d - a.d);
  return (
    <g>
      {order.map(({ it, i, d }) => {
        const k = 1 - d * (n <= 3 ? 0.12 : 0.08);
        const off = i - mid;
        return <Capsule key={it.key} id={c.id} photo={c.photos[it.key]} cx={540 + off * spread} cy={cy + d * d * 14 + d * 20} maxH={baseH * k} maxW={baseH * k * 0.62} tilt={off * (n <= 3 ? 9 : 7)} shadow={c.o.shadow ?? 1} glow={d === 0} />;
      })}
    </g>
  );
}

function subtitleFor(items: StoryItem[]) {
  if (items.length && items.every((i) => i.gradeLabel)) return "Cartas Pokémon gradeadas";
  if (items.length && items.every((i) => i.source !== "producto")) return "Singles Pokémon";
  return "Productos Pokémon seleccionados";
}

function Nuevos(c: Ctx) {
  const o = c.o;
  const soon = o.variant === "proximamente";
  const title = o.title ?? (soon ? "PRÓXIMAMENTE" : "NUEVOS INGRESOS");
  const t = titleLayout(c.m, title, 170 * ts(o), 980, 1);
  const sub = o.subtitle ?? (soon ? (c.items.every((i) => i.source !== "producto") ? "Nuevas cartas gradeadas llegan a Vasconcelo." : "Nuevos productos llegan a Vasconcelo.") : subtitleFor(c.items));
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: 960 }} />
      <TopBrand o={o} />
      {show(o, "showTitle") && <text x={540} y={340 + t.size * 0.86} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={soon ? BRAND.gold : BRAND.paper} letterSpacing="3" filter={`url(#${c.id}-tshadow)`}>{t.lines[0]}</text>}
      {show(o, "showSubtitle") && <text x={540} y={352 + t.size * 0.86 + 66} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={fit(c.m, sub, "figtree", 44, 960, 26, 700)} fill={BRAND.lime}>{sub}</text>}
      <Fan c={c} items={c.items.slice(0, 7)} cy={1000} baseH={c.items.length <= 3 ? 720 : 640} />
      {soon && show(o, "showEyebrow") && <Pill x={540} y={1360} text={o.eyebrow ?? "EN CAMINO"} m={c.m} size={30} fill={BRAND.gold} />}
      {!soon && show(o, "showCta") && <text x={540} y={1440} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={38} fill={BRAND.paper}>{o.cta ?? "Seleccionadas para tu colección."}</text>}
      {show(o, "showCta") && <Pill x={540} y={1500} text="MIRÁ LAS PRÓXIMAS HISTORIAS →" m={c.m} size={30} fill={BRAND.lime} />}
    </g>
  );
}

function Accesible(c: Ctx) {
  const o = c.o;
  const from = fromPriceText(c.items, c.settings.priceMode);
  const kind = c.items.every((i) => i.gradeLabel) ? "GRADEADAS" : "SINGLES";
  const title = o.title ?? (from ? `${kind} DESDE ${from}` : "EMPEZÁ TU COLECCIÓN");
  const t = titleLayout(c.m, title, 150 * ts(o), 980, 2);
  const sub = o.subtitle ?? "Singles para todos los presupuestos";
  const n = c.items.length;
  const top = 360 + t.lines.length * t.size * 0.95 + 70;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: 1050 }} />
      <TopBrand o={o} />
      {show(o, "showTitle") && t.lines.map((l, i) => <text key={i} x={540} y={350 + (i + 1) * t.size * 0.92} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={i === t.lines.length - 1 && from ? BRAND.lime : BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{l}</text>)}
      {show(o, "showSubtitle") && <text x={540} y={top - 10} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={fit(c.m, sub, "figtree", 40, 940, 24, 700)} fill={BRAND.gold}>{sub}</text>}
      {n >= 4 && (() => { const capH = Math.min(380, (1450 - top - 300) / 2); return c.items.slice(0, 4).map((it, i) => <Cell key={it.key} c={c} item={it} cx={i % 2 ? 790 : 290} top={top + 10 + (i < 2 ? 0 : capH + 160)} capH={capH} capW={280} nameSize={40} />); })()}
      {n === 3 && c.items.map((it, i) => <Cell key={it.key} c={c} item={it} cx={[190, 540, 890][i]} top={top + (i === 1 ? 20 : 80)} capH={Math.min(620, 1440 - top - 80)} capW={320} nameSize={44} />)}
      {n === 2 && c.items.map((it, i) => <Cell key={it.key} c={c} item={it} cx={i ? 790 : 290} top={top + 30} capH={Math.min(720, 1420 - top)} capW={440} nameSize={54} />)}
      {n === 1 && <Cell c={c} item={c.items[0]} cx={540} top={top + 20} capH={Math.min(820, 1400 - top)} capW={520} nameSize={70} />}
      <Footer y={1608} settings={c.settings} o={{ ...o, showInstagram: false }} m={c.m} cta={o.cta ?? (c.settings.web ? `Elegí la tuya en ${c.settings.web}` : undefined)} />
    </g>
  );
}

function Encuesta(c: Ctx) {
  const o = c.o;
  const [a, b] = c.items;
  const title = o.title ?? (a && b ? `${displayName(a)} VS ${displayName(b)}` : "¿CUÁL ELEGÍS?");
  const t = titleLayout(c.m, title, 130 * ts(o), 980, 2);
  const top = 400 + t.lines.length * t.size * 0.92;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: 960 }} />
      <TopBrand o={o} />
      {show(o, "showEyebrow") && <Pill x={540} y={340} text={o.eyebrow ?? "¿CUÁL ELEGÍS?"} m={c.m} size={28} />}
      {show(o, "showTitle") && t.lines.map((l, i) => <text key={i} x={540} y={400 + (i + 1) * t.size * 0.9} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{l}</text>)}
      {a && <Capsule id={c.id} photo={c.photos[a.key]} cx={285} cy={top + 400} maxH={720} maxW={440} tilt={5} shadow={o.shadow ?? 1} />}
      {b && <Capsule id={c.id} photo={c.photos[b.key]} cx={795} cy={top + 400} maxH={720} maxW={440} tilt={-5} shadow={o.shadow ?? 1} />}
      <g filter={`url(#${c.id}-tshadow)`}>
        <polygon points={`540,${top + 250} 600,${top + 380} 565,${top + 380} 610,${top + 540} 480,${top + 360} 520,${top + 360} 470,${top + 250}`} fill={BRAND.gold} opacity=".9" />
        <text x={540} y={top + 450} textAnchor="middle" fontFamily={ANTON} fontSize={150} fill={BRAND.lime} stroke={BRAND.ink} strokeWidth="8" paintOrder="stroke">VS</text>
      </g>
      {show(o, "showGrade") && a?.gradeLabel && <Pill x={285} y={top + 790} text={up(a.gradeLabel)} m={c.m} size={24} fill={BRAND.gold} />}
      {show(o, "showGrade") && b?.gradeLabel && <Pill x={795} y={top + 790} text={up(b.gradeLabel)} m={c.m} size={24} fill={BRAND.gold} />}
      <StickerSlot x={230} y={1380} w={620} h={220} label="Espacio para la encuesta de Instagram" guides={c.guides} />
    </g>
  );
}

function Adivina(c: Ctx, reveal: boolean) {
  const o = c.o;
  const item = c.items[0];
  const photo = item ? c.photos[item.key] : undefined;
  const title = o.title ?? (reveal ? "¿ACERTASTE?" : "¿CUÁNTO CREÉS QUE VALE?");
  const t = titleLayout(c.m, title, 140 * ts(o), 980, 2);
  const capTop = 360 + t.lines.length * t.size * 0.92 + 30;
  const capH = Math.min(reveal ? 690 : 820, (reveal ? 1240 : 1330) - capTop);
  const lines = item ? priceLines(item, c.settings.priceMode === "ninguno" ? "usd" : c.settings.priceMode, o.priceText) : null;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: capTop + capH / 2 }} ghost={reveal ? undefined : "?"} ghostSize={900} />
      <TopBrand o={o} />
      {show(o, "showTitle") && t.lines.map((l, i) => <text key={i} x={540} y={350 + (i + 1) * t.size * 0.9} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={i === t.lines.length - 1 ? BRAND.lime : BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{l}</text>)}
      {item && <Capsule id={c.id} photo={photo} cx={540} cy={capTop + capH / 2} maxH={capH} maxW={560} tilt={o.cardTilt ?? 0} shadow={o.shadow ?? 1} />}
      {item && show(o, "showName") && <text x={540} y={capTop + capH + 70} textAnchor="middle" fontFamily={ANTON} fontSize={fit(c.m, `${displayName(item)}${item.gradeLabel ? ` · ${up(item.gradeLabel)}` : ""}`, "anton", 64 * (o.nameScale ?? 1), 940)} fill={BRAND.paper} letterSpacing="1">{`${displayName(item)}${item.gradeLabel && show(o, "showGrade") ? ` · ${up(item.gradeLabel)}` : ""}`}</text>}
      {!reveal && <StickerSlot x={250} y={1420} w={580} h={190} label="Espacio para el sticker de pregunta" guides={c.guides} />}
      {reveal && (
        <g transform={`translate(0 -90) rotate(-4 540 1480)`}>
          <rect x={240} y={1410} width={600} height={170} rx={20} fill={`url(#${c.id}-lime)`} stroke={BRAND.ink} strokeWidth="6" />
          <text x={540} y={1530} textAnchor="middle" fontFamily={ANTON} fontSize={lines?.main ? fit(c.m, lines.main, "anton", 120, 540) : 60} fill={BRAND.ink}>{lines?.main ?? "PRECIO A CONFIRMAR"}</text>
        </g>
      )}
      {reveal && <Footer y={1568} settings={c.settings} o={o} m={c.m} cta={o.cta} />}
    </g>
  );
}

function Multi(c: Ctx, kind: "traigamos" | "elegi") {
  const o = c.o;
  const title = o.title ?? (kind === "traigamos" ? "¿CUÁL TE GUSTARÍA QUE TRAIGAMOS?" : "ELEGÍ UNA PARA TU COLECCIÓN");
  const t = titleLayout(c.m, title, 124 * ts(o), 980, 2);
  const top = 350 + t.lines.length * t.size * 0.92 + 50;
  const n = c.items.length;
  const priced = kind === "elegi";
  const bottom = 1330;
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: (top + bottom) / 2 }} />
      <TopBrand o={o} />
      {show(o, "showTitle") && t.lines.map((l, i) => <text key={i} x={540} y={350 + (i + 1) * t.size * 0.9} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={i === t.lines.length - 1 ? BRAND.lime : BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{l}</text>)}
      {n >= 4 && c.items.slice(0, 4).map((it, i) => <Cell key={it.key} c={c} item={it} cx={[150, 400, 680, 930][i]} top={top + (i % 2 ? 40 : 0)} capH={Math.min(470, bottom - top - 160)} capW={235} nameSize={34} showPrice={priced} number={kind === "traigamos" ? i + 1 : undefined} />)}
      {n === 3 && c.items.map((it, i) => <Cell key={it.key} c={c} item={it} cx={[190, 540, 890][i]} top={top + (i === 1 ? 0 : 40)} capH={Math.min(560, bottom - top - 150)} capW={320} nameSize={42} showPrice={priced} number={kind === "traigamos" ? i + 1 : undefined} />)}
      {n <= 2 && c.items.map((it, i) => <Cell key={it.key} c={c} item={it} cx={n === 1 ? 540 : i ? 790 : 290} top={top} capH={Math.min(660, bottom - top - 150)} capW={440} nameSize={52} showPrice={priced} number={kind === "traigamos" ? i + 1 : undefined} />)}
      <StickerSlot x={230} y={1400} w={620} h={210} label="Espacio para la encuesta de Instagram" guides={c.guides} />
    </g>
  );
}

function Cierre(c: Ctx) {
  const o = c.o;
  const title = o.title ?? "¿CUÁL SUMARÍAS A TU COLECCIÓN?";
  const t = titleLayout(c.m, title, 128 * ts(o), 980, 2);
  const has = c.items.length > 0;
  const titleTop = has ? 900 : 560;
  const web = up(c.settings.web || "");
  return (
    <g>
      <Backdrop p={c.palette} id={c.id} fr={c.fr} focus={{ x: 540, y: has ? 620 : 900 }} />
      <TopBrand o={o} />
      {has && <Fan c={c} items={c.items.slice(0, 3)} cy={620} baseH={480} />}
      {show(o, "showTitle") && t.lines.map((l, i) => <text key={i} x={540} y={titleTop + (i + 1) * t.size * 0.9} textAnchor="middle" fontFamily={ANTON} fontSize={t.size} fill={BRAND.paper} letterSpacing="2" filter={`url(#${c.id}-tshadow)`}>{l}</text>)}
      {show(o, "showSubtitle") && <text x={540} y={titleTop + t.lines.length * t.size * 0.9 + 70} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={36} fill={BRAND.paper} fillOpacity=".9">{o.subtitle ?? "Encontrá todos los singles disponibles en nuestra tienda."}</text>}
      {web && show(o, "showWeb") && <text x={540} y={titleTop + t.lines.length * t.size * 0.9 + 190} textAnchor="middle" fontFamily={ANTON} fontSize={fit(c.m, web, "anton", 120, 940)} fill={BRAND.lime} letterSpacing="3" filter={`url(#${c.id}-tshadow)`}>{web}</text>}
      {show(o, "showCta") && <text x={540} y={titleTop + t.lines.length * t.size * 0.9 + 255} textAnchor="middle" fontFamily={FIG} fontWeight={700} fontSize={34} fill={BRAND.gold}>{o.cta ?? "O escribinos por privado."}</text>}
      {show(o, "showInstagram") && c.settings.instagram && <text x={540} y={titleTop + t.lines.length * t.size * 0.9 + 305} textAnchor="middle" fontFamily={FIG} fontWeight={600} fontSize={28} fill={BRAND.paper} fillOpacity=".8">{`@${c.settings.instagram.replace(/^@/, "")}`}</text>}
      <StickerSlot x={290} y={1460} w={500} h={140} label="Espacio para el sticker de enlace" guides={c.guides} />
    </g>
  );
}

const RENDER: Record<StoryDesign["template"], (c: Ctx) => ReactNode> = {
  premium: Premium, estado: Premium, personaje: Personaje, catalogo: (c) => Grid(c, "catalogo"), grilla: (c) => Grid(c, "grilla"), grupos: (c) => Grid(c, "grupos"), nuevos: Nuevos, accesible: Accesible, encuesta: Encuesta,
  adivina: (c) => Adivina(c, false), revela: (c) => Adivina(c, true), traigamos: (c) => Multi(c, "traigamos"), elegi: (c) => Multi(c, "elegi"), cierre: Cierre, precio: Precio, oferta: Precio,
};

/**
 * Marco de cada formato. La historia (1080 × 1920) se dibuja tal cual. En publicación (1080 × 1350) y cuadrado (1080 × 1080) las grillas se
 * componen en el alto real; el resto toma la zona útil de la historia (y 236 → 1636) y la ajusta a escala, con el fondo cubriendo todo el lienzo.
 */
export function frameFor(template: StoryDesign["template"], format: CampaignSettings["format"]): Frame {
  const h = formatOf(format).h;
  if (h === H || NATIVE.has(template)) return { h, s: 1, tx: 0, ty: 0 };
  const top = 236, span = 1400, pad = 26;
  const s = (h - pad * 2) / span;
  return { h, s, tx: (W - W * s) / 2, ty: pad - top * s };
}

/** La historia (o publicación) completa en SVG: 1080 de ancho y el alto del formato. */
export function StorySvg(props: StoryRenderProps & { className?: string; title?: string; exportUid?: string }) {
  const m = props.measure ?? estimate;
  const id = props.idPrefix;
  const fr = frameFor(props.design.template, props.settings.format);
  const story = fr.h === H;
  const ctx: Ctx = { ...props, m, id, o: props.design.overrides, fr, h: fr.h, story };
  const body = <>{RENDER[props.design.template](ctx)}<Sign c={ctx} /></>;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink" width={W} height={fr.h} viewBox={`0 0 ${W} ${fr.h}`} className={props.className} role="img" aria-label={props.title ?? (story ? "Historia de Instagram" : "Publicación de Instagram")} data-historia={props.design.uid} data-export={props.exportUid}>
      <Defs p={props.palette} id={id} fonts={props.fonts} />
      {fr.s !== 1 ? <g transform={`translate(${fr.tx} ${fr.ty}) scale(${fr.s})`}>{body}</g> : body}
      {story && <SafeGuides guides={props.guides} />}
    </svg>
  );
}
