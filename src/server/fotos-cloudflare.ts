import { deflateSync, inflateSync } from "node:zlib";
import { contextoWorkers } from "./plataforma";

/**
 * Reemplazo de `sharp` para Cloudflare Workers, donde no hay módulos nativos. next.config.ts lo pone en su lugar SOLO al compilar para Cloudflare.
 * Decodificar, achicar, girar de a 90° y codificar lo hace Cloudflare Images (`env.IMAGES`); recortar, enderezar, quitar bordes y componer se hace acá sobre los píxeles.
 * Cubre únicamente las operaciones que usa la tienda. Una operación nueva hay que agregarla acá (tests/fotos-cloudflare.test.ts compara contra sharp).
 */
type Color = { r: number; g: number; b: number; alpha?: number };
type Pixeles = { data: Uint8Array; w: number; h: number };
type Formato = "jpeg" | "png" | "webp";
type Medidas = { width: number; height: number };
type Entrada = Uint8Array | { create: Medidas & { channels: number; background: Color } };
type Transform = { width?: number; height?: number; fit?: string; rotate?: number; trim?: Record<string, unknown> };
type Binding = { input(s: ReadableStream<Uint8Array>): Cadena };
type Cadena = { transform(t: Transform): Cadena; output(o: { format: string; quality?: number }): Promise<{ response(): Response }> };
export type Info = Medidas & { format: string; size: number; channels: 3 | 4; trimOffsetLeft?: number; trimOffsetTop?: number };
type Meta = Medidas & { format: Formato; orientation?: number; pages: number; alpha: boolean };

/** Tope de píxeles que se abren en memoria (un Worker tiene 128 MB): una foto más grande se achica antes de trabajarla. */
const MAX_RASTER = 6_000_000;

/** Formato, medidas (sin orientar), orientación EXIF y transparencia, leídos del encabezado del archivo. */
export function leerEncabezado(b: Uint8Array): Meta {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const txt = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  const mal = (): never => { throw new Error("Input buffer contains unsupported or corrupt image"); };
  if (b.length < 30) return mal();
  if (v.getUint32(0) === 0x89504e47 && txt(12, 4) === "IHDR") {
    let alpha = b[25] === 4 || b[25] === 6, orientation: number | undefined;
    for (let i = 8; i + 12 <= b.length;) {
      const n = v.getUint32(i), tipo = txt(i + 4, 4);
      if (tipo === "tRNS") alpha = true;
      if (tipo === "eXIf") orientation = exif(b.subarray(i + 8, i + 8 + n));
      if (tipo === "IEND") break;
      i += 12 + n;
    }
    return { format: "png", width: v.getUint32(16), height: v.getUint32(20), pages: 1, alpha, orientation };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let orientation: number | undefined;
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return mal();
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
      const n = v.getUint16(i + 2);
      if (m === 0xe1 && txt(i + 4, 4) === "Exif") orientation ??= exif(b.subarray(i + 10, i + 2 + n));
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { format: "jpeg", height: v.getUint16(i + 5), width: v.getUint16(i + 7), pages: 1, alpha: false, orientation };
      i += 2 + n;
    }
    return mal();
  }
  if (txt(0, 4) === "RIFF" && txt(8, 4) === "WEBP") {
    const tipo = txt(12, 4);
    if (tipo === "VP8 ") return { format: "webp", width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff, pages: 1, alpha: false };
    if (tipo === "VP8L") { const n = v.getUint32(21, true); return { format: "webp", width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1, pages: 1, alpha: Boolean((n >>> 28) & 1) }; }
    if (tipo === "VP8X") {
      let orientation: number | undefined;
      for (let i = 12; i + 8 <= b.length;) {
        const n = v.getUint32(i + 4, true);
        if (txt(i, 4) === "EXIF") orientation = exif(b.subarray(txt(i + 8, 4) === "Exif" ? i + 14 : i + 8, i + 8 + n));
        i += 8 + n + (n & 1);
      }
      const n24 = (i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + 1;
      return { format: "webp", width: n24(24), height: n24(27), pages: b[20] & 2 ? 2 : 1, alpha: Boolean(b[20] & 16), orientation };
    }
  }
  return mal();
}

function exif(b: Uint8Array): number | undefined {
  if (b.length < 14) return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), le = b[0] === 0x49, ifd = v.getUint32(4, le);
  if (ifd + 2 > b.length) return undefined;
  for (let k = 0, n = v.getUint16(ifd, le); k < n && ifd + 14 + k * 12 <= b.length; k++) {
    const e = ifd + 2 + k * 12;
    if (v.getUint16(e, le) === 0x0112) { const o = v.getUint16(e + 8, le); return o >= 1 && o <= 8 ? o : undefined; }
  }
  return undefined;
}

export function abrirPng(b: Uint8Array): Pixeles {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = v.getUint32(16), h = v.getUint32(20), tipo = b[25];
  const canales = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[tipo];
  if (b[24] !== 8 || !canales || b[28] !== 0) throw new Error("PNG intermedio no admitido");
  const partes: Uint8Array[] = [];
  let paleta = new Uint8Array(), trns = new Uint8Array();
  for (let i = 8; i + 12 <= b.length;) {
    const n = v.getUint32(i), t = String.fromCharCode(...b.subarray(i + 4, i + 8)), d = b.subarray(i + 8, i + 8 + n);
    if (t === "IDAT") partes.push(d); else if (t === "PLTE") paleta = new Uint8Array(d); else if (t === "tRNS") trns = new Uint8Array(d); else if (t === "IEND") break;
    i += 12 + n;
  }
  const s = inflateSync(Buffer.concat(partes)), fila = w * canales, data = new Uint8Array(w * h * 4);
  if (s.length < (fila + 1) * h) throw new Error("PNG intermedio incompleto");
  for (let y = 0; y < h; y++) {
    const f = s[y * (fila + 1)], o = y * (fila + 1) + 1, a = o - fila - 1;
    for (let x = 0; x < fila; x++) {
      const izq = x >= canales ? s[o + x - canales] : 0, arr = y ? s[a + x] : 0, esq = y && x >= canales ? s[a + x - canales] : 0;
      let p = 0;
      if (f === 1) p = izq; else if (f === 2) p = arr; else if (f === 3) p = (izq + arr) >> 1;
      else if (f === 4) { const q = izq + arr - esq, pi = Math.abs(q - izq), pa = Math.abs(q - arr), pe = Math.abs(q - esq); p = pi <= pa && pi <= pe ? izq : pa <= pe ? arr : esq; }
      s[o + x] = s[o + x] + p;
    }
    for (let x = 0, i = o, d = y * w * 4; x < w; x++, i += canales, d += 4) {
      if (tipo === 3) { const c = s[i]; data[d] = paleta[c * 3]; data[d + 1] = paleta[c * 3 + 1]; data[d + 2] = paleta[c * 3 + 2]; data[d + 3] = c < trns.length ? trns[c] : 255; }
      else if (canales < 3) { data[d] = data[d + 1] = data[d + 2] = s[i]; data[d + 3] = canales === 2 ? s[i + 1] : 255; }
      else { data[d] = s[i]; data[d + 1] = s[i + 1]; data[d + 2] = s[i + 2]; data[d + 3] = canales === 4 ? s[i + 3] : 255; }
    }
  }
  return { data, w, h };
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function armarPng({ data, w, h }: Pixeles): Uint8Array {
  const s = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) s.set(data.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
  const bloque = (t: string, d: Uint8Array) => {
    const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer);
    v.setUint32(0, d.length); for (let i = 0; i < 4; i++) o[4 + i] = t.charCodeAt(i); o.set(d, 8);
    let c = 0xffffffff; for (let i = 4; i < d.length + 8; i++) c = CRC[(c ^ o[i]) & 255] ^ (c >>> 8);
    v.setUint32(d.length + 8, (c ^ 0xffffffff) >>> 0); return o;
  };
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer); v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), bloque("IHDR", ihdr), bloque("IDAT", deflateSync(s, { level: 1 })), bloque("IEND", new Uint8Array())]);
}

function recortar(p: Pixeles, left: number, top: number, w: number, h: number): Pixeles {
  if (left < 0 || top < 0 || w < 1 || h < 1 || left + w > p.w || top + h > p.h) throw new Error("extract_area: bad extract area");
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(p.data.subarray(((top + y) * p.w + left) * 4, ((top + y) * p.w + left + w) * 4), y * w * 4);
  return { data, w, h };
}

function enderezar(p: Pixeles, grados: number, f: Color): Pixeles {
  const r = grados * Math.PI / 180, cos = Math.cos(r), sen = Math.sin(r);
  const w = Math.round(p.w * Math.abs(cos) + p.h * Math.abs(sen)), h = Math.round(p.w * Math.abs(sen) + p.h * Math.abs(cos));
  const data = new Uint8Array(w * h * 4), fondo = [f.r, f.g, f.b, (f.alpha ?? 1) * 255];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x + 0.5 - w / 2, dy = y + 0.5 - h / 2, sx = dx * cos + dy * sen + p.w / 2 - 0.5, sy = -dx * sen + dy * cos + p.h / 2 - 0.5;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, d = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) {
      const en = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= p.w || yy >= p.h ? fondo[c] : p.data[(yy * p.w + xx) * 4 + c];
      data[d + c] = Math.round((en(x0, y0) * (1 - fx) + en(x0 + 1, y0) * fx) * (1 - fy) + (en(x0, y0 + 1) * (1 - fx) + en(x0 + 1, y0 + 1) * fx) * fy);
    }
  }
  return { data, w, h };
}

/** Recuadro de lo que se distingue del color de la esquina superior izquierda (null: todo parejo). */
function bordes(p: Pixeles, umbral: number) {
  let l = p.w, t = p.h, r = -1, b = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const i = (y * p.w + x) * 4;
    if (Math.abs(p.data[i] - p.data[0]) > umbral || Math.abs(p.data[i + 1] - p.data[1]) > umbral || Math.abs(p.data[i + 2] - p.data[2]) > umbral || Math.abs(p.data[i + 3] - p.data[3]) > umbral) {
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
    }
  }
  return r < 0 ? null : { l, t, w: r - l + 1, h: b - t + 1 };
}

const flujo = (b: Uint8Array) => new Response(new Uint8Array(b)).body!;
async function convertir(b: Uint8Array, pasos: Transform[], format: Formato, quality?: number): Promise<Uint8Array> {
  const images = contextoWorkers()?.env.IMAGES as Binding | undefined;
  if (!images) throw new Error("Falta el enlace IMAGES de Cloudflare (wrangler.jsonc).");
  let c = images.input(flujo(b));
  for (const t of pasos) c = c.transform(t);
  const res = (await c.output({ format: `image/${format}`, ...(quality && format !== "png" ? { quality } : {}) })).response();
  if (!res.ok) throw new Error(`Cloudflare Images no pudo procesar la foto (HTTP ${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

type Estado = { bytes?: Uint8Array; pix?: Pixeles; w: number; h: number; alpha: boolean; pasos: Transform[]; info: Partial<Info> };
type Paso = (e: Estado) => Promise<Estado> | Estado;

class Foto {
  private pasos: Paso[] = [];
  private salida: { format?: Formato | "raw"; quality?: number } = {};
  constructor(private entrada: Entrada, private opts: { limitInputPixels?: number } = {}) {}

  async metadata() {
    if (!(this.entrada instanceof Uint8Array)) throw new Error("metadata() necesita un archivo");
    const m = leerEncabezado(this.entrada);
    if (!m.width || !m.height || m.width * m.height > (this.opts.limitInputPixels ?? 268_402_689)) throw new Error("Input image exceeds pixel limit");
    return { width: m.width, height: m.height, format: m.format, orientation: m.orientation, pages: m.pages, hasAlpha: m.alpha };
  }
  /** Sin ángulo: aplicar la orientación EXIF, que Cloudflare Images ya aplica siempre. */
  rotate(angulo?: number, o: { background?: Color } = {}) {
    if (!angulo) return this;
    const g = ((angulo % 360) + 360) % 360;
    this.pasos.push(async (e) => {
      if (g === 0) return e;
      if (g % 90 === 0 && !e.pix) return { ...e, w: g === 180 ? e.w : e.h, h: g === 180 ? e.h : e.w, pasos: [...e.pasos, { rotate: g }] };
      const p = enderezar(await pixeles(e), g, o.background ?? { r: 0, g: 0, b: 0 });
      return { ...e, bytes: undefined, pix: p, w: p.w, h: p.h, pasos: [] };
    });
    return this;
  }
  resize(o: { width: number; height: number; fit?: string; withoutEnlargement?: boolean; kernel?: string }) {
    this.pasos.push((e) => {
      let { width, height } = o;
      if (o.fit === "inside") {
        let k = Math.min(width / e.w, height / e.h);
        if (o.withoutEnlargement) k = Math.min(1, k);
        width = Math.max(1, Math.round(e.w * k)); height = Math.max(1, Math.round(e.h * k));
      } else if (o.fit !== "fill") throw new Error(`fit «${o.fit}» no está adaptado para Cloudflare`);
      return width === e.w && height === e.h ? e : { ...e, w: width, h: height, pasos: [...e.pasos, { width, height, fit: "squeeze" }] };
    });
    return this;
  }
  extract(o: { left: number; top: number; width: number; height: number }) {
    this.pasos.push(async (e) => {
      if (!e.pix && e.w * e.h > MAX_RASTER) {
        // Foto muy grande: el recorte lo hace Cloudflare sobre el original, sin abrirla acá ni perder resolución.
        const bytes = await convertir(e.bytes!, [...e.pasos, { trim: { mode: "area", left: o.left, top: o.top, width: o.width, height: o.height } }], "png");
        const m = leerEncabezado(bytes);
        if (Math.abs(m.width - o.width) <= 1 && Math.abs(m.height - o.height) <= 1) return { ...e, bytes, w: m.width, h: m.height, pasos: [] };
      }
      const p = await pixeles(e), k = p.w / e.w;
      const l = Math.round(o.left * k), t = Math.round(o.top * k);
      const r = recortar(p, l, t, Math.min(p.w - l, Math.round(o.width * k)), Math.min(p.h - t, Math.round(o.height * k)));
      return { ...e, bytes: undefined, pix: r, w: r.w, h: r.h, pasos: [] };
    });
    return this;
  }
  trim(o: { threshold?: number } = {}) {
    this.pasos.push(async (e) => {
      const p = await pixeles(e), b = bordes(p, o.threshold ?? 10);
      const r = b ? recortar(p, b.l, b.t, b.w, b.h) : p;
      return { ...e, bytes: undefined, pix: r, w: r.w, h: r.h, pasos: [], info: { trimOffsetLeft: b ? -b.l : 0, trimOffsetTop: b ? -b.t : 0 } };
    });
    return this;
  }
  composite(capas: Array<{ input: Uint8Array; left: number; top: number }>) {
    this.pasos.push(async (e) => {
      const p = await pixeles(e);
      for (const c of capas) {
        const s = await pixeles(await abrir(c.input));
        for (let y = Math.max(0, -c.top); y < s.h && y + c.top < p.h; y++) for (let x = Math.max(0, -c.left); x < s.w && x + c.left < p.w; x++) {
          const i = (y * s.w + x) * 4, d = ((y + c.top) * p.w + x + c.left) * 4, a = s.data[i + 3] / 255, fondo = p.data[d + 3] / 255 * (1 - a), total = a + fondo;
          for (let k = 0; k < 3; k++) p.data[d + k] = total ? Math.round((s.data[i + k] * a + p.data[d + k] * fondo) / total) : 0;
          p.data[d + 3] = Math.round(total * 255);
        }
      }
      return { ...e, bytes: undefined, pix: p, pasos: [] };
    });
    return this;
  }
  webp(o: { quality?: number; alphaQuality?: number; effort?: number } = {}) { this.salida = { format: "webp", quality: o.quality ?? 80 }; return this; }
  jpeg(o: { quality?: number } = {}) { this.salida = { format: "jpeg", quality: o.quality ?? 80 }; return this; }
  png() { this.salida = { format: "png" }; return this; }
  raw() { this.salida = { format: "raw" }; return this; }

  toBuffer(o: { resolveWithObject: true }): Promise<{ data: Buffer; info: Info }>;
  toBuffer(o?: { resolveWithObject?: false }): Promise<Buffer>;
  async toBuffer(o: { resolveWithObject?: boolean } = {}): Promise<Buffer | { data: Buffer; info: Info }> {
    if (this.entrada instanceof Uint8Array) await this.metadata();
    let e = await abrir(this.entrada);
    const original = e.bytes ? leerEncabezado(e.bytes).format : "png";
    for (const p of this.pasos) e = await p(e);
    const format = this.salida.format ?? (e.pix ? "png" : original);
    let data: Uint8Array;
    if (format === "raw") data = (await pixeles(e)).data;
    else if (e.pix && !e.pasos.length && format === "png") data = armarPng(e.pix);
    else data = await convertir(e.pix ? armarPng(e.pix) : e.bytes!, e.pasos, format, this.salida.quality ?? (format === "png" ? undefined : 90));
    const real = format === "raw" ? { width: e.w, height: e.h } : leerEncabezado(data);
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    return o.resolveWithObject ? { data: buf, info: { ...e.info, format, size: buf.length, width: real.width, height: real.height, channels: e.alpha && format !== "jpeg" ? 4 : 3 } } : buf;
  }
}

async function abrir(entrada: Entrada): Promise<Estado> {
  if (entrada instanceof Uint8Array) {
    const m = leerEncabezado(entrada), gira = (m.orientation ?? 1) >= 5;
    return { bytes: entrada, w: gira ? m.height : m.width, h: gira ? m.width : m.height, alpha: m.alpha, pasos: [], info: {} };
  }
  const { width: w, height: h, background: f } = entrada.create, data = new Uint8Array(w * h * 4), color = [f.r, f.g, f.b, Math.round((f.alpha ?? 1) * 255)];
  for (let i = 0; i < data.length; i++) data[i] = color[i & 3];
  return { pix: { data, w, h }, w, h, alpha: color[3] < 255, pasos: [], info: {} };
}

/** Píxeles del estado actual. Una foto enorme se abre achicada (sin pasar el tope de memoria). */
async function pixeles(e: Estado): Promise<Pixeles> {
  if (e.pix && !e.pasos.length) return e.pix;
  const k = Math.min(1, Math.sqrt(MAX_RASTER / (e.w * e.h)));
  const chico = k < 1 ? [{ width: Math.round(e.w * k), height: Math.round(e.h * k), fit: "squeeze" }] : [];
  return abrirPng(await convertir(e.pix ? armarPng(e.pix) : e.bytes!, [...e.pasos, ...chico], "png"));
}

export default function sharp(entrada: Entrada, opts?: { limitInputPixels?: number; failOn?: string }) {
  return new Foto(entrada, opts);
}
