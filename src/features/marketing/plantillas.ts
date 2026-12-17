import type { StoryItem, TemplateId } from "./tipos";

/**
 * Registro de plantillas. El motor es genérico: cada plantilla declara cuántos productos usa y cómo se reparte una selección
 * (`split`). El dibujo vive en `src/components/marketing/story-svg.tsx` con la misma clave. Para sumar una plantilla
 * (cajas, preventas, mayoristas…) se agrega acá y su componente allá.
 */
export type TemplateInfo = {
  id: TemplateId;
  name: string;
  description: string;
  group: "producto" | "varias" | "interactiva" | "cierre";
  min: number;
  max: number;
  /** Deja espacio libre para un sticker real de Instagram (encuesta, pregunta, enlace). No simula que funcione. */
  stickerSlot?: "encuesta" | "pregunta" | "enlace";
};

export const TEMPLATES: readonly TemplateInfo[] = [
  { id: "premium", name: "Single Premium", description: "Una carta protagonista: nuevo ingreso, nombre, calificación, colección y precio.", group: "producto", min: 1, max: 1 },
  { id: "personaje", name: "Personaje destacado", description: "Fondo con los colores de la carta y el nombre del personaje gigante, como los banners del inicio.", group: "producto", min: 1, max: 1 },
  { id: "catalogo", name: "Catálogo 2×2", description: "Hasta 4 cartas por historia con foto, nombre, calificación y precio. La última se adapta a 1, 2 o 3.", group: "varias", min: 1, max: 4 },
  { id: "nuevos", name: "Nuevos ingresos", description: "De 3 a 7 cápsulas en abanico para abrir la secuencia (o «Próximamente» si están en camino).", group: "varias", min: 1, max: 7 },
  { id: "accesible", name: "Precio accesible", description: "«Gradeadas desde…»: el mínimo sale solo de las seleccionadas disponibles.", group: "varias", min: 1, max: 4 },
  { id: "precio", name: "Cambio de precio", description: "Un producto con su precio nuevo; si bajó, el anterior aparece tachado.", group: "producto", min: 1, max: 1 },
  { id: "estado", name: "Vendido / Reservado / Agotado", description: "La misma composición con un sello de estado.", group: "producto", min: 1, max: 1 },
  { id: "encuesta", name: "¿Cuál elegís?", description: "Dos cartas enfrentadas con espacio para el sticker de encuesta.", group: "interactiva", min: 2, max: 2, stickerSlot: "encuesta" },
  { id: "adivina", name: "¿Cuánto creés que vale?", description: "La carta sin precio y espacio para el sticker de pregunta. Se suma sola la historia con la respuesta.", group: "interactiva", min: 1, max: 1, stickerSlot: "pregunta" },
  { id: "revela", name: "Respuesta del precio", description: "La misma carta con el precio revelado (va después de «¿Cuánto creés que vale?»).", group: "interactiva", min: 1, max: 1 },
  { id: "traigamos", name: "¿Cuál te gustaría que traigamos?", description: "3 o 4 cartas numeradas y espacio para el sticker de encuesta.", group: "interactiva", min: 2, max: 4, stickerSlot: "encuesta" },
  { id: "elegi", name: "Elegí una para tu colección", description: "Cartas de precio parecido, con espacio para el sticker de encuesta.", group: "interactiva", min: 2, max: 4, stickerSlot: "encuesta" },
  { id: "cierre", name: "Cierre", description: "¿Cuál sumarías a tu colección? Con espacio para el sticker de enlace.", group: "cierre", min: 0, max: 3, stickerSlot: "enlace" },
];

export const templateInfo = (id: TemplateId): TemplateInfo => TEMPLATES.find((t) => t.id === id)!;
export const isTemplateId = (v: unknown): v is TemplateId => typeof v === "string" && TEMPLATES.some((t) => t.id === v);

/** Parte `n` en grupos de a lo sumo `max`, lo más parejos posible y nunca menores que `min` (si alcanza). */
export function balancedChunks<T>(list: T[], max: number, min = 1): T[][] {
  if (!list.length) return [];
  let groups = Math.ceil(list.length / max);
  while (groups > 1 && Math.floor(list.length / groups) < min) groups--;
  const out: T[][] = [];
  let start = 0;
  for (let g = 0; g < groups; g++) {
    const size = Math.ceil((list.length - start) / (groups - g));
    out.push(list.slice(start, start + size));
    start += size;
  }
  return out;
}

/** Grupos de 4 en orden; el último se queda con lo que sobra (1, 2 o 3) y su composición se adapta. */
export function catalogChunks<T>(list: T[], size = 4): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Cómo se reparte una selección al aplicar una plantilla «a todos». Devuelve los grupos de claves, una historia por grupo. */
export function splitForTemplate(template: TemplateId, items: StoryItem[]): string[][] {
  const keys = items.map((i) => i.key);
  switch (template) {
    case "premium": case "personaje": case "estado": case "adivina": case "revela": case "precio": return keys.map((k) => [k]);
    case "catalogo": return catalogChunks(keys, 4);
    case "nuevos": return balancedChunks(keys, 7, 3);
    case "accesible": return balancedChunks(keys, 4, 2);
    case "encuesta": return balancedChunks(keys, 2, 2);
    case "traigamos": case "elegi": return balancedChunks(keys, 4, 3);
    case "cierre": return [keys.slice(0, 3)];
  }
}
