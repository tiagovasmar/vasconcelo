import { vistaDeSubida } from "@/server/vista-previa";

export const runtime = "nodejs";

/** Vista previa para compartir (1200×630) de una foto subida desde el panel. El nombre es el hash de la foto: no cambia. */
export async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  let data: Buffer | null;
  try {
    data = await vistaDeSubida((await ctx.params).name);
  } catch (e) {
    console.error("No se pudo armar la vista previa", e instanceof Error ? e.message : e);
    return new Response(null, { status: 302, headers: { Location: new URL("/vistas/singles.jpg", req.url).pathname, "Cache-Control": "no-store" } });
  }
  if (!data) return new Response("No encontrado", { status: 404, headers: { "Cache-Control": "public, max-age=30" } });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
