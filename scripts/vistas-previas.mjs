// Arma las imágenes que se ven al compartir un enlace (public/vistas, 1200×630) y el fondo que usa el servidor para las fotos del panel.
// Correr `node --import tsx scripts/vistas-previas.mjs` después de agregar productos o fotos al catálogo (solo arma lo que falta; con --todo, rehace todas).
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import sharp from "sharp";
const { catalog } = await import("../src/content/catalog.ts");

const todo = process.argv.includes("--todo"), SALIDA = "public/vistas";
const ANCHO = 760, ALTO = 530, CENTRO_X = 600, CENTRO_Y = 305; // iguales a src/server/vista-previa.ts
const dato = (f, t) => `data:${t};base64,${fs.readFileSync(f).toString("base64")}`;
const foto = (f) => dato(f.startsWith("scripts/") ? f : `public/images/products/${f}`, "image/webp");
const css = `@font-face{font-family:A;src:url(${dato("public/fonts/historias/anton.woff2", "font/woff2")})}@font-face{font-family:F;font-weight:300 900;src:url(${dato("public/fonts/historias/figtree.woff2", "font/woff2")})}
*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;position:relative;color:#f3f0e7;font-family:F;background:radial-gradient(620px 430px at 50% 50%,#1b7a5d 0,#0f5a45 45%,#0b4032 100%)}
.fantasma{position:absolute;inset:0 0 40px;display:grid;place-items:center;font:400 232px/1 A;color:#ffffff14;transform:skewX(-8deg);white-space:nowrap}
.marca{position:absolute;left:44px;bottom:34px;font:400 46px/1 A;transform:skewX(-8deg);transform-origin:left bottom}.marca i{font:700 15px/1 F;letter-spacing:.28em;color:#d4b872;margin-left:16px;font-style:normal}
.dominio{position:absolute;right:44px;bottom:40px;font:600 21px/1 F;color:#f3f0e7cc}.linea{position:absolute;inset:0 0 auto;height:10px;background:#d4b872}
h1{position:absolute;inset:48px 0 auto;text-align:center;font:400 128px/1 A;text-transform:uppercase;transform:skewX(-8deg);text-shadow:0 6px 30px #0006}
h2{position:absolute;inset:196px 0 auto;text-align:center;font:600 31px/1.2 F;color:#ead9a8}img{position:absolute;filter:drop-shadow(0 20px 22px #0009)}`;
const pagina = (x, marca = "VASCONCELO") => `<style>${css}</style><body><div class=linea></div>${x}${marca && `<div class=marca>${marca}</div>`}<div class=dominio>vasconcelo.shop</div>`;
const p = (f, x, y, alto, giro = 0) => `<img src="${foto(f)}" style="left:${x}px;top:${y}px;height:${alto}px;transform:translateX(-50%) rotate(${giro}deg)">`;
const DREAM = "mega-dream-ex/sobre-original-limpio.webp", AURA = "aura-seeker/caja-sin-fondo.webp", NIHIL = "japon-cajas/nihil-zero-closed-v2.webp", BLACK = "black-bolt/caja-referencia-2-original-sin-fondo.webp", PIECE = "one-piece-eb-05-ja/envase-v2.webp";
const DIA = "dragon-ball-fb05-ja/referencia.webp", CHINO = "zh/zh-xingcai-jingli-sobre-5-1.webp";
const secciones = {
  inicio: pagina(`<h1 style="top:36px;font-size:160px">Vasconcelo</h1><h2 style="top:220px">Pokémon · One Piece · Dragon Ball</h2>${p(DREAM, 235, 275, 300, -9)}${p(PIECE, 965, 268, 300, 6)}${p(AURA, 600, 292, 270)}`, ""),
  mayorista: pagina(`<h1>Mayoristas</h1><h2>Cajas japonesas y chinas para tu tienda</h2>${p(NIHIL, 300, 285, 225)}${p(BLACK, 890, 285, 225)}${p(AURA, 600, 325, 245)}`),
  singles: pagina(`<h1>Singles</h1><h2>Cartas individuales, únicas</h2>${p("scripts/vistas/single-a.webp", 425, 272, 325, -8)}${p("scripts/vistas/single-b.webp", 775, 272, 325, 8)}${p("scripts/vistas/single-c.webp", 600, 258, 345)}`),
  sellados: pagina(`<h1>Sellados</h1><h2>Cajas y sobres originales</h2>${p(CHINO, 265, 262, 275, -8)}${p(PIECE, 945, 268, 290, 6)}${p(NIHIL, 600, 300, 265)}`),
  proximamente: pagina(`<h1>Próximamente</h1><h2>Lo que está por llegar</h2>${p(DREAM, 265, 262, 275, -8)}${p(DIA, 945, 262, 320, 4)}${p(BLACK, 600, 305, 260)}`),
};
fs.mkdirSync(SALIDA, { recursive: true });
const falta = (f) => todo || !fs.existsSync(f);
if (falta("src/generated/fondo-vista.ts") || Object.keys(secciones).some((s) => falta(`${SALIDA}/${s}.jpg`))) {
  const nav = await chromium.launch(), hoja = await nav.newPage({ viewport: { width: 1200, height: 630 } });
  const sacar = async (html) => { await hoja.setContent(html); await hoja.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())])); return hoja.screenshot(); };
  for (const [s, html] of Object.entries(secciones)) fs.writeFileSync(`${SALIDA}/${s}.jpg`, await sharp(await sacar(html)).jpeg({ quality: 84, mozjpeg: true }).toBuffer());
  const fondo = await sharp(await sacar(pagina("<div class=fantasma>VASCONCELO</div>", "VASCONCELO<i>TCG STORE</i>"))).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  fs.writeFileSync("src/generated/fondo-vista.ts", `/** Generado por scripts/vistas-previas.mjs (JPG 1200×630 en base64). No editar. */\nexport const FONDO_VISTA = "${fondo.toString("base64")}";\n`);
  await nav.close();
}
const fondo = Buffer.from(/"([^"]+)"/.exec(fs.readFileSync("src/generated/fondo-vista.ts", "utf8"))[1], "base64");
const fotos = [...new Set(catalog.products.filter((x) => !x.retired).flatMap((x) => x.images.map((i) => i.src)))].filter((s) => s.startsWith("/images/") && fs.existsSync(`public${s}`));
let n = 0, i = 0;
const una = async (s) => {
  const destino = `${SALIDA}/${s.slice(8).replace(/\.\w+$/, ".jpg")}`;
  if (!falta(destino)) return;
  const { data, info } = await sharp(`public${s}`).rotate().resize({ width: ANCHO, height: ALTO, fit: "inside" }).png().toBuffer({ resolveWithObject: true });
  const left = Math.round(CENTRO_X - info.width / 2), top = Math.round(CENTRO_Y - info.height / 2);
  const sombra = await sharp(data).ensureAlpha().linear([0, 0, 0, 0.55], [0, 0, 0, 0]).extend({ top: 40, bottom: 40, left: 40, right: 40, background: { r: 0, g: 0, b: 0, alpha: 0 } }).blur(14).png().toBuffer();
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const capa = await sharp({ create: { width: 1400, height: 900, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: sombra, left: left - 40 + 100, top: top - 40 + 16 + 100 }, { input: data, left: left + 100, top: top + 100 }]).png().toBuffer();
  fs.writeFileSync(destino, await sharp(fondo).composite([{ input: await sharp(capa).extract({ left: 100, top: 100, width: 1200, height: 630 }).png().toBuffer(), left: 0, top: 0 }]).jpeg({ quality: 80, mozjpeg: true }).toBuffer());
  n++;
};
await Promise.all(Array.from({ length: 4 }, async () => { while (i < fotos.length) await una(fotos[i++]); }));
console.log(`Vistas previas: ${Object.keys(secciones).length} de secciones, ${fotos.length} de productos (${n} nuevas).`);
