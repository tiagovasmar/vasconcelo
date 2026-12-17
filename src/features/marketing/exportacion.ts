import type { StoryDesign, StoryItem } from "./tipos";

/**
 * Reglas de exportación (puras, compartidas por el editor y las pruebas).
 * Una historia es BORRADOR (marca de agua, exportación definitiva bloqueada) si muestra alguna foto sin permiso de uso:
 * referencias privadas de proveedor o fotos reemplazadas a mano sin confirmar el permiso.
 */
export type PhotoOverrides = Record<string, { authorized: boolean } | undefined>;

export const photoAuthorized = (item: StoryItem, overrides: PhotoOverrides = {}) => (overrides[item.key] ? overrides[item.key]!.authorized : item.imageAuthorized && !item.imageIsSupplierReference);

export function isDraftStory(story: StoryDesign, items: Map<string, StoryItem>, overrides: PhotoOverrides = {}): boolean {
  return story.itemKeys.some((k) => {
    const item = items.get(k);
    if (!item) return false;
    const hasPhoto = Boolean(item.imageSrc) || Boolean(overrides[k]);
    return hasPhoto && !photoAuthorized(item, overrides);
  });
}

/** ¿Se puede exportar la versión DEFINITIVA de estas historias? Devuelve el motivo si no. */
export function finalExportBlock(stories: StoryDesign[], items: Map<string, StoryItem>, overrides: PhotoOverrides = {}): string | null {
  const drafts = stories.filter((s) => isDraftStory(s, items, overrides)).length;
  return drafts ? `${drafts} ${drafts === 1 ? "historia usa" : "historias usan"} fotos sin permiso de uso: se exportan como borrador con marca de agua.` : null;
}
