import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { boxToOriginal, boxToView, joinRotation, normalizeRotation, padBox, splitRotation } from "@/lib/crop-geometry";
import { prepareStoreImage } from "@/features/singles/fotos";

describe("giro del recorte: vueltas de 90° y ajuste fino", () => {
  it("normaliza y separa el giro", () => {
    expect(normalizeRotation(270)).toBe(-90);
    expect(normalizeRotation(-180)).toBe(180);
    expect(normalizeRotation(450.04)).toBe(90);
    expect(normalizeRotation(Number.NaN)).toBe(0);
    expect(splitRotation(92.5)).toEqual({ quarter: 1, fine: 2.5 });
    expect(splitRotation(-91)).toEqual({ quarter: 3, fine: -1 });
    expect(splitRotation(-3)).toEqual({ quarter: 0, fine: -3 });
    expect(splitRotation(180)).toEqual({ quarter: 2, fine: 0 });
    expect(joinRotation(3, 1.5)).toBe(-88.5);
    expect(joinRotation(1, -0.3)).toBe(89.7);
  });

  it("convierte el recuadro entre la foto original y la vista girada, ida y vuelta", () => {
    const b = { x: 0.1, y: 0.2, w: 0.3, h: 0.5 };
    expect(boxToView(b, 1)).toEqual({ x: 0.3, y: 0.1, w: 0.5, h: 0.3 });
    expect(boxToView(b, 2)).toEqual({ x: 0.6, y: 0.3, w: 0.3, h: 0.5 });
    for (const q of [0, 1, 2, 3]) expect(boxToOriginal(boxToView(b, q), q)).toEqual(b);
  });

  it("el margen no se sale de la foto", () => {
    expect(padBox({ x: 0, y: 0.5, w: 0.5, h: 0.5 }, 0.1)).toEqual({ x: 0, y: 0.45, w: 0.55, h: 0.55 });
  });

  it("la versión de la tienda gira 90°: una foto acostada queda vertical", async () => {
    // Foto apaisada (con marco negro, para que el recorte de bordes parejos no la achique) con la mitad izquierda roja y la derecha azul: girada 90° horario, el rojo queda arriba.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1000"><rect width="700" height="1000" fill="#d00"/><rect x="700" width="700" height="1000" fill="#00d"/><rect x="5" y="5" width="1390" height="990" fill="none" stroke="#000" stroke-width="10"/></svg>`;
    const original = await sharp(Buffer.from(svg)).jpeg().toBuffer();
    const out = await prepareStoreImage(original, { crop: null, rotation: 90 });
    const { data, info } = await sharp(out.data).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 2]]; };
    const [rTop, bTop] = px(Math.round(info.width / 2), Math.round(info.height * 0.25));
    const [rBottom, bBottom] = px(Math.round(info.width / 2), Math.round(info.height * 0.75));
    expect(rTop).toBeGreaterThan(bTop);
    expect(bBottom).toBeGreaterThan(rBottom);
  });
});
