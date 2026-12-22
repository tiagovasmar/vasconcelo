// Separa del fondo blanco las cuatro cajas de Fusion World (FB11, FB12, SB01, SB02). Son cajas cerradas (silueta convexa): la máscara es la
// envolvente convexa del producto, así el blanco del envase no se pierde. Solo cambia el canal alfa; el original queda intacto.
import sharp from "sharp";

// En SB01 y SB02 la tapa blanca toca el fondo y se pierde la esquina superior trasera: los cuatro renders comparten geometría, así que se
// toma esa esquina (el punto más alto) de FB11.
let backCorner;
const dir = "public/images/products/vasconcelo-dic/";
for (const key of ["fb11", "fb12", "sb01", "sb02"]) {
  const { data, info } = await sharp(`${dir}${key}.webp`).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const dark = (i) => Math.min(data[i * 3], data[i * 3 + 1], data[i * 3 + 2]) < 238;
  // Componente conectada más grande: descarta lo que está suelto en el fondo.
  const seen = new Uint8Array(w * h);
  let best = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !dark(s)) continue;
    const group = [s]; seen[s] = 1;
    for (let k = 0; k < group.length; k++) {
      const x = group[k] % w, y = (group[k] / w) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = x + dx, Y = y + dy, i = Y * w + X;
        if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[i] && dark(i)) { seen[i] = 1; group.push(i); }
      }
    }
    if (group.length > best.length) best = group;
  }
  const raw = best.map((i) => [i % w, (i / w) | 0]);
  if (key === "fb11") backCorner = raw.reduce((a, b) => (b[1] < a[1] ? b : a));
  if (key.startsWith("sb")) raw.push(backCorner);
  const pts = raw.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const chain = (list) => { const c = []; for (const p of list) { while (c.length > 1 && cross(c.at(-2), c.at(-1), p) <= 0) c.pop(); c.push(p); } return c.slice(0, -1); };
  const hull = [...chain(pts), ...chain([...pts].reverse())];
  const points = hull.map(([x, y]) => `${x + 0.5},${y + 0.5}`).join(" ");
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><polygon points="${points}" fill="#fff"/></svg>`);
  await sharp(data, { raw: { width: w, height: h, channels: 3 } }).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).webp({ quality: 92 }).toFile(`${dir}${key}-sin-fondo.webp`);
  console.log(key, w, h, "vértices", hull.length);
}
