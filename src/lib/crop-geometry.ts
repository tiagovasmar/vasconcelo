/**
 * Geometría del recorte con giro (pedido del dueño, 17/12/2026: «poder rotar las imágenes para que queden perfectas»).
 *
 * El giro guardado es un solo número de grados en sentido horario, en (-180, 180]: vueltas de 90° (foto de costado o al revés) más un ajuste fino
 * para enderezar. El recuadro siempre se guarda en fracciones 0–1 de la foto ORIGINAL; primero se recorta y después se gira.
 * En el editor la foto se muestra ya girada en vueltas de 90°, así que el recuadro se convierte entre la vista y el original.
 */
export type Box = { x: number; y: number; w: number; h: number };

export const FINE_LIMIT = 20;

const round = (n: number, step = 10) => Math.round(n * step) / step;

/** Lleva cualquier ángulo a (-180, 180], con un decimal. */
export function normalizeRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let r = round(deg) % 360;
  if (r > 180) r -= 360;
  if (r <= -180) r += 360;
  return Object.is(r, -0) ? 0 : r;
}

/** Separa el giro en vueltas de 90° (0–3, horario) y ajuste fino (entre -45 y 45). */
export function splitRotation(deg: number): { quarter: number; fine: number } {
  const r = normalizeRotation(deg);
  const q = Math.round(r / 90);
  return { quarter: ((q % 4) + 4) % 4, fine: round(r - q * 90) };
}

export function joinRotation(quarter: number, fine: number): number {
  return normalizeRotation((((quarter % 4) + 4) % 4) * 90 + fine);
}

/** Recuadro de la foto original → recuadro sobre la vista girada `quarter` vueltas de 90° en sentido horario. */
export function boxToView(b: Box, quarter: number): Box {
  let r = b;
  for (let i = 0; i < (((quarter % 4) + 4) % 4); i++) r = { x: 1 - (r.y + r.h), y: r.x, w: r.h, h: r.w };
  return clean(r);
}

/** Recuadro marcado sobre la vista girada → recuadro de la foto original. */
export function boxToOriginal(b: Box, quarter: number): Box {
  let r = b;
  for (let i = 0; i < (((quarter % 4) + 4) % 4); i++) r = { x: r.y, y: 1 - (r.x + r.w), w: r.h, h: r.w };
  return clean(r);
}

const clean = (b: Box): Box => ({ x: round(b.x, 1e6), y: round(b.y, 1e6), w: round(b.w, 1e6), h: round(b.h, 1e6) });

/** Agranda el recuadro un poco hacia cada lado (sin salirse de la foto), para no cortar el borde de una cápsula. */
export function padBox(b: Box, pad: number): Box {
  const x0 = Math.max(0, b.x - b.w * pad), y0 = Math.max(0, b.y - b.h * pad);
  const x1 = Math.min(1, b.x + b.w * (1 + pad)), y1 = Math.min(1, b.y + b.h * (1 + pad));
  return clean({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
}
