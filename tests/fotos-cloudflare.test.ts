import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import workers, { abrirPng, armarPng, leerEncabezado } from "@/server/fotos-cloudflare";
import { FONDO_VISTA } from "@/generated/fondo-vista";
import { contextoWorkers, unaPorPedido } from "@/server/plataforma";

// Cloudflare Images simulado con sharp, con las mismas reglas: orienta por EXIF y aplica los pasos en orden.
type T = { width?: number; height?: number; rotate?: number; trim?: { left: number; top: number; width: number; height: number } };
const images = { input: (s: ReadableStream<Uint8Array>) => {
  const pasos: T[] = [];
  const cadena = { transform: (t: T) => { pasos.push(t); return cadena; }, output: async (o: { format: string; quality?: number }) => {
    let b: Buffer = await sharp(Buffer.from(await new Response(s).arrayBuffer())).rotate().toBuffer();
    for (const t of pasos) {
      if (t.rotate) b = await sharp(b).rotate(t.rotate).toBuffer();
      if (t.trim) b = await sharp(b).extract({ left: t.trim.left, top: t.trim.top, width: t.trim.width, height: t.trim.height }).toBuffer();
      if (t.width) b = await sharp(b).resize({ width: t.width, height: t.height, fit: "fill" }).toBuffer();
    }
    const out = await sharp(b).toFormat(o.format.slice(6) as "png", o.quality ? { quality: o.quality } : {}).toBuffer();
    return { response: () => new Response(new Uint8Array(out)) };
  } };
  return cadena;
} };
const clave = Symbol.for("__cloudflare-context__"), g = globalThis as Record<symbol, unknown>;
beforeAll(() => { g[clave] = { env: { IMAGES: images }, ctx: {} }; });
afterAll(() => { delete g[clave]; });

/** Carta roja con una esquina azul (arriba a la izquierda) sobre fondo claro parejo. */
const foto = (w = 600, h = 800) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 240, g: 240, b: 240 } } }).composite([
  { input: { create: { width: Math.round(w / 2), height: Math.round(h / 2), channels: 3, background: { r: 200, g: 20, b: 20 } } }, left: Math.round(w / 4), top: Math.round(h / 4) },
  { input: { create: { width: 60, height: Math.min(60, h >> 1), channels: 3, background: { r: 20, g: 20, b: 200 } } }, left: Math.round(w / 4), top: Math.round(h / 4) },
]).removeAlpha();
const parecidas = async (a: Buffer, b: Buffer, max = 3) => {
  const [x, y] = await Promise.all([a, b].map((i) => sharp(i).ensureAlpha().raw().toBuffer({ resolveWithObject: true })));
  expect([x.info.width, x.info.height]).toEqual([y.info.width, y.info.height]);
  let dif = 0; for (let i = 0; i < x.data.length; i++) dif += Math.abs(x.data[i] - y.data[i]);
  expect(dif / x.data.length).toBeLessThan(max);
};

describe("motor de fotos para Cloudflare contra sharp", () => {
  it("lee formato, medidas, orientación y transparencia", async () => {
    for (const f of ["jpeg", "png", "webp"] as const) for (const o of [1, 6]) {
      const b = await foto(300, 400).toFormat(f).withMetadata({ orientation: o }).toBuffer();
      expect(leerEncabezado(b), `${f} ${o}`).toMatchObject({ format: f, width: 300, height: 400, pages: 1, alpha: false });
      expect(leerEncabezado(b).orientation ?? 1).toBe(o);
    }
    for (const f of ["png", "webp"] as const) expect(leerEncabezado(await sharp({ create: { width: 90, height: 70, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.4 } } }).toFormat(f).toBuffer())).toMatchObject({ width: 90, height: 70, alpha: true });
    expect(leerEncabezado(await foto().webp({ lossless: true }).toBuffer())).toMatchObject({ width: 600, height: 800 });
  });
  it("arma igual la vista previa para compartir (fondo, foto achicada y centrada, JPG)", async () => {
    const fondo = Buffer.from(FONDO_VISTA, "base64"), f = await foto(900, 1200).webp({ quality: 90 }).toBuffer();
    const armar = async (motor: typeof sharp) => {
      const { data, info } = await motor(f).rotate().resize({ width: 760, height: 530, fit: "inside" }).png().toBuffer({ resolveWithObject: true });
      return motor(fondo).composite([{ input: data, left: Math.round(600 - info.width / 2), top: Math.round(305 - info.height / 2) }]).jpeg({ quality: 82 }).toBuffer();
    };
    await parecidas(await armar(workers as unknown as typeof sharp), await armar(sharp));
  });
  it("rechaza archivos dañados", async () => {
    await expect(workers(Buffer.from("esto no es una foto, de verdad que no lo es")).metadata()).rejects.toThrow();
    const b = await foto().jpeg().toBuffer();
    await expect(workers(b.subarray(0, 100), { failOn: "error" }).toBuffer()).rejects.toThrow();
  });
  it("PNG: abre y arma los mismos píxeles", async () => {
    const png = await foto(323, 277).png().toBuffer(), p = abrirPng(png);
    expect(Buffer.from(p.data).equals(await sharp(png).ensureAlpha().raw().toBuffer())).toBe(true);
    expect((await sharp(Buffer.from(armarPng(p))).ensureAlpha().raw().toBuffer()).equals(Buffer.from(p.data))).toBe(true);
    const paleta = await foto(264, 264).png({ palette: true }).toBuffer();
    expect(Buffer.from(abrirPng(paleta).data).equals(await sharp(paleta).ensureAlpha().raw().toBuffer())).toBe(true);
  });
  it("orienta, achica y no agranda", async () => {
    const b = await foto().jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const de = (s: typeof sharp) => s(b).rotate().resize({ width: 400, height: 400, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    const [x, y] = [await de(workers as unknown as typeof sharp), await de(sharp)];
    expect(x.info).toMatchObject({ width: y.info.width, height: y.info.height, channels: 3 });
    await parecidas(x.data, y.data);
    expect((await workers(b).rotate().resize({ width: 5000, height: 5000, fit: "inside", withoutEnlargement: true }).jpeg().toBuffer({ resolveWithObject: true })).info).toMatchObject({ width: 800, height: 600 });
  });
  it.each([90, 180, 270, -90, 7.5, -3.2, 0.1])("gira %s° en el mismo sentido y con las mismas medidas", async (a) => {
    const b = await foto().png().toBuffer(), bg = { background: { r: 244, g: 241, b: 234, alpha: 1 } };
    const x = await workers(b).rotate(a, bg).toBuffer({ resolveWithObject: true }), y = await sharp(b).rotate(a, bg).png().toBuffer({ resolveWithObject: true });
    expect(Math.abs(x.info.width - y.info.width)).toBeLessThanOrEqual(1); expect(Math.abs(x.info.height - y.info.height)).toBeLessThanOrEqual(1);
    await parecidas(await sharp(x.data).resize(300, 300, { fit: "fill" }).png().toBuffer(), await sharp(y.data).resize(300, 300, { fit: "fill" }).png().toBuffer());
  });
  it("recorta, quita bordes parejos (con el desplazamiento) y compone", async () => {
    const b = await foto().png().toBuffer();
    await parecidas(await workers(b).extract({ left: 100, top: 150, width: 200, height: 300 }).toBuffer(), await sharp(b).extract({ left: 100, top: 150, width: 200, height: 300 }).png().toBuffer(), 0.5);
    const x = await workers(b).trim({ threshold: 14 }).toBuffer({ resolveWithObject: true }), y = await sharp(b).trim({ threshold: 14 }).toBuffer({ resolveWithObject: true });
    expect(x.info).toMatchObject({ width: y.info.width, height: y.info.height, trimOffsetLeft: y.info.trimOffsetLeft, trimOffsetTop: y.info.trimOffsetTop });
    const arma = (s: typeof sharp) => s({ create: { width: 500, height: 500, channels: 4, background: { r: 244, g: 241, b: 234, alpha: 1 } } }).composite([{ input: x.data, left: 100, top: 50 }]).jpeg({ quality: 92 }).toBuffer();
    await parecidas(await arma(workers as unknown as typeof sharp), await arma(sharp));
  });
  it("una foto de 12 MP se recorta sobre el original, sin perder resolución", async () => {
    const b = await foto(3000, 4000).jpeg().toBuffer();
    expect((await workers(b).rotate().extract({ left: 700, top: 900, width: 1500, height: 2100 }).toBuffer({ resolveWithObject: true })).info).toMatchObject({ width: 1500, height: 2100 });
  });
});

describe("una conexión por pedido en Cloudflare", () => {
  it("se reutiliza dentro del pedido y no se comparte con otro", () => {
    let n = 0; const dame = unaPorPedido(() => ({ n: ++n })), antes = g[clave];
    const a = dame(); expect(dame()).toBe(a);
    g[clave] = { env: {}, ctx: {} }; expect(dame()).not.toBe(a);
    delete g[clave]; expect(contextoWorkers()).toBeNull(); const nodo = dame(); expect(dame()).toBe(nodo);
    g[clave] = antes; expect(dame()).toBe(a);
  });
});
