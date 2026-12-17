import { catalogChunks, splitForTemplate } from "./plantillas";
import type { OrderMode, StoryDesign, StoryItem, TemplateId } from "./tipos";

let seq = 0;
/** Identificador local de una historia (no es un dato de negocio). */
export const newStoryUid = () => `h${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const design = (template: TemplateId, itemKeys: string[], overrides: StoryDesign["overrides"] = {}): StoryDesign => ({ uid: newStoryUid(), template, itemKeys, overrides });

/** Ordena la selección. «personalizado» respeta el orden recibido; «destacados» pone primero los marcados a mano. Sin precio = al final. */
export function sortItems(items: StoryItem[], order: OrderMode, featuredKeys: string[] = []): StoryItem[] {
  const list = [...items];
  const price = (i: StoryItem) => i.priceUsdMinor ?? (i.priceArsMinor !== null ? i.priceArsMinor / 1000 : null);
  if (order === "precio-asc" || order === "precio-desc") {
    const dir = order === "precio-asc" ? 1 : -1;
    return list.sort((a, b) => {
      const pa = price(a), pb = price(b);
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return (pa - pb) * dir;
    });
  }
  if (order === "recientes") return list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  if (order === "destacados") {
    const rank = (i: StoryItem) => { const r = featuredKeys.indexOf(i.key); return r < 0 ? Number.MAX_SAFE_INTEGER : r; };
    return list.map((item, index) => ({ item, index })).sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index).map((x) => x.item);
  }
  return list;
}

/** Historias para aplicar UNA plantilla a toda la selección (p. ej. 12 cartas en catálogo → 3 historias). «¿Cuánto vale?» suma su respuesta. */
export function storiesForTemplate(template: TemplateId, items: StoryItem[]): StoryDesign[] {
  const groups = splitForTemplate(template, items);
  const out: StoryDesign[] = [];
  for (const keys of groups) {
    out.push(design(template, keys));
    if (template === "adivina") out.push(design("revela", keys));
  }
  if (template === "cierre" && !out.length) out.push(design("cierre", []));
  return out;
}

const SHOWCASE: ReadonlyArray<StoryItem["status"]> = ["disponible", "proximamente", "sin-confirmar", "borrador"];

/** Cuántas cartas van en historia individual destacada según la cantidad seleccionada. */
export const featuredCount = (n: number) => (n <= 2 ? n : n <= 5 ? 1 : n <= 15 ? 2 : 3);

/**
 * Campaña automática, adaptada a la cantidad. Ejemplo con 12: presentación de nuevos ingresos → destacada → 4 cartas → destacada → 4 cartas →
 * últimas 4 → cierre. Con «no repetir» cada producto aparece una sola vez fuera de la presentación y el cierre (que solo los resumen).
 * Lo vendido o reservado no entra en los catálogos: recibe su propia historia con sello antes del cierre.
 */
export function planCampaign(all: StoryItem[], opts: { order: OrderMode; noRepeat: boolean; featuredKeys?: string[] }): StoryDesign[] {
  const featuredKeys = opts.featuredKeys ?? [];
  const sorted = sortItems(all, opts.order, featuredKeys);
  const showcase = sorted.filter((i) => SHOWCASE.includes(i.status));
  const closed = sorted.filter((i) => i.status === "vendido" || i.status === "reservado" || i.status === "agotado");
  const stories: StoryDesign[] = [];
  if (showcase.length) {
    const n = showcase.length;
    // Destacadas: las marcadas a mano y, si faltan, las de mayor precio (empate: orden elegido).
    const manual = featuredKeys.map((k) => showcase.find((i) => i.key === k)).filter((i): i is StoryItem => Boolean(i));
    const byPrice = [...showcase].sort((a, b) => (b.priceUsdMinor ?? -1) - (a.priceUsdMinor ?? -1));
    const featured: StoryItem[] = [];
    for (const i of [...manual, ...byPrice]) if (featured.length < featuredCount(n) && !featured.includes(i)) featured.push(i);
    const upcoming = showcase.every((i) => i.status === "proximamente");
    if (n >= 3) stories.push(design("nuevos", [...featured, ...showcase.filter((i) => !featured.includes(i))].slice(0, 7).map((i) => i.key), upcoming ? { variant: "proximamente" } : {}));
    const rest = opts.noRepeat ? showcase.filter((i) => !featured.includes(i)) : showcase;
    // Con 1 o 2 cartas alcanzan las individuales.
    const pages = n <= 2 ? [] : catalogChunks(rest.map((i) => i.key), 4);
    const singles = featured.map((i, index) => design(index % 2 === 1 ? "personaje" : "premium", [i.key], i.status === "proximamente" ? { eyebrow: "PRÓXIMAMENTE" } : {}));
    // Alternar: destacada, catálogo, destacada, catálogo… y al final los catálogos que queden.
    const max = Math.max(singles.length, pages.length);
    for (let k = 0; k < max; k++) {
      if (singles[k]) stories.push(singles[k]);
      if (pages[k]) stories.push(design("catalogo", pages[k]));
    }
  }
  for (const i of closed) stories.push(design("estado", [i.key], { stamp: i.status === "vendido" ? "vendido" : i.status === "reservado" ? "reservado" : "agotado" }));
  stories.push(design("cierre", showcase.slice(0, 3).map((i) => i.key)));
  return stories;
}

/** Productos que aparecen en historias «de producto» (sin contar presentación ni cierre). */
export const coveredKeys = (stories: StoryDesign[]) => stories.filter((s) => s.template !== "nuevos" && s.template !== "cierre").flatMap((s) => s.itemKeys);
