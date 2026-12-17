import type { StoryDesign, StoryItem } from "./tipos";

/**
 * Reglas de exportación (puras, compartidas por el editor y las pruebas).
 * Desde el 17/12/2026 el dueño declaró que tiene autorización para usar TODAS las fotos (propias y de proveedores): no hay marca de agua
 * ni bloqueo por permiso. Se conservan las funciones para no romper a quien las llama; siempre permiten la exportación definitiva.
 */
export type PhotoOverrides = Record<string, { authorized: boolean } | undefined>;

export const photoAuthorized = (...args: [StoryItem, PhotoOverrides?]): true => { void args; return true; };

export function isDraftStory(...args: [StoryDesign, Map<string, StoryItem>, PhotoOverrides?]): boolean {
  void args;
  return false;
}

/** ¿Se puede exportar la versión DEFINITIVA? Siempre sí (ver arriba). */
export function finalExportBlock(...args: [StoryDesign[], Map<string, StoryItem>, PhotoOverrides?]): string | null {
  void args;
  return null;
}
