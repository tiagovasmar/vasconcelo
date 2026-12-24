import type { StoryDesign, StoryItem } from "./tipos";

/** Quita tildes y signos: «N's Reshiram» → «Ns-Reshiram». Solo letras, números y guiones. */
export function fileSlug(text: string, max = 40): string {
  const clean = text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[ñÑ]/g, (c) => (c === "ñ" ? "n" : "N"))
    .replace(/['’`]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return clean.slice(0, max).replace(/-+$/, "") || "Historia";
}

const titleCase = (s: string) => s.split("-").map((w) => (w.length > 3 && w === w.toUpperCase() && !/\d/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).join("-");

/** Nombre corto de una carta para el archivo: «Gengar-PCG10». */
function itemSlug(item: StoryItem | undefined): string {
  if (!item) return "Carta";
  const name = fileSlug(item.characterName || item.title, 28);
  const grade = item.gradeLabel ? fileSlug(item.gradeLabel.replace(/\s+/g, ""), 10) : "";
  return titleCase([name, grade].filter(Boolean).join("-"));
}

const LABELS: Record<StoryDesign["template"], string> = {
  premium: "", personaje: "", estado: "", adivina: "Cuanto-Vale", revela: "Precio",
  catalogo: "Singles-Disponibles", nuevos: "Nuevos-Ingresos", accesible: "Precio-Accesible", encuesta: "Encuesta", traigamos: "Que-Traemos", elegi: "Elegi-Una", cierre: "Cierre-Vasconcelo", precio: "Nuevo-Precio",
  oferta: "Oferta", grilla: "Grilla-Singles", grupos: "Lista-Precios",
};

/**
 * Nombres claros y ordenados: `01-Nuevos-Ingresos.png`, `02-Gengar-PCG10.png`, …, `06-Cierre-Vasconcelo.png`.
 * Nunca repetidos dentro de la misma descarga.
 */
export function storyFileNames(stories: StoryDesign[], items: Map<string, StoryItem>): string[] {
  const width = Math.max(2, String(stories.length).length);
  const used = new Set<string>();
  return stories.map((s, index) => {
    const first = items.get(s.itemKeys[0] ?? "");
    let base: string;
    if (s.template === "encuesta") base = `Encuesta-${itemSlug(first)}-vs-${itemSlug(items.get(s.itemKeys[1] ?? ""))}`;
    else if (s.template === "nuevos" && s.overrides.variant === "proximamente") base = "Proximamente";
    else if (s.template === "estado") base = `${itemSlug(first)}-${titleCase(fileSlug((s.overrides.stamp ?? "vendido").toUpperCase()))}`;
    else if (s.template === "adivina" || s.template === "revela" || s.template === "oferta") base = `${LABELS[s.template]}-${itemSlug(first)}`;
    else base = LABELS[s.template] || itemSlug(first);
    let name = `${String(index + 1).padStart(width, "0")}-${base}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${String(index + 1).padStart(width, "0")}-${base}-${n}`;
    used.add(name.toLowerCase());
    return `${name}.png`;
  });
}
