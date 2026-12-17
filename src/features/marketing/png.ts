/** Ancho y alto de un PNG leyendo su cabecera IHDR (para verificar que cada historia salga exactamente de 1080 × 1920). */
export async function pngSize(blob: Blob): Promise<{ width: number; height: number }> {
  const head = new DataView(await blob.slice(0, 24).arrayBuffer());
  if (head.byteLength < 24 || head.getUint32(0) !== 0x89504e47) throw new Error("No es un PNG.");
  return { width: head.getUint32(16), height: head.getUint32(20) };
}
