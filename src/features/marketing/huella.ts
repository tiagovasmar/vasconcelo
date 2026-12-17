/** Huella corta de la foto (FNV-1a sobre la dirección) para saber si el recorte guardado corresponde a la foto actual. */
export function photoFingerprint(src: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${src.length.toString(36)}-${h.toString(36)}`;
}
