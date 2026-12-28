// Achica las fotos fijas de public/images para Cloudflare: .open-next/assets/_fotos/<ancho>/… (archivos estáticos, sin costo por visita).
// (Cloudflare conserva .next/cache entre compilaciones.) Guarda lo ya hecho en .next/cache/fotos-cloudflare por contenido: solo se procesan las fotos nuevas o cambiadas.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
const ANCHOS = [128, 256, 384, 640, 828, 1200], RAIZ = "public/images", CACHE = ".next/cache/fotos-cloudflare", SALIDA = ".open-next/assets/_fotos";
fs.mkdirSync(CACHE, { recursive: true });
sharp.concurrency(1);
const fotos = fs.readdirSync(RAIZ, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(webp|jpe?g|png)$/i.test(f.name)).map((f) => path.join(f.parentPath, f.name));
let archivos = 0, nuevos = 0, i = 0;
const una = async (f) => {
  const data = fs.readFileSync(f), sha = createHash("sha256").update(data).digest("hex").slice(0, 24), { width } = await sharp(data).metadata();
  for (const w of ANCHOS.filter((a) => a < width)) {
    const c = path.join(CACHE, `${sha}-${w}.webp`), rel = path.relative("public", f).replace(/\.\w+$/, ".webp"), destino = path.join(SALIDA, String(w), rel);
    if (!fs.existsSync(c)) { fs.writeFileSync(c + ".tmp", await sharp(data).rotate().resize({ width: w }).webp({ quality: 75 }).toBuffer()); fs.renameSync(c + ".tmp", c); nuevos++; }
    if (fs.statSync(c).size >= data.length) continue; // la original ya pesa menos
    fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.copyFileSync(c, destino); archivos++;
  }
};
fs.rmSync(SALIDA, { recursive: true, force: true });
await Promise.all(Array.from({ length: 10 }, async () => { while (i < fotos.length) await una(fotos[i++]); }));
console.log(`Fotos: ${fotos.length} originales, ${archivos} versiones (${nuevos} nuevas).`);
