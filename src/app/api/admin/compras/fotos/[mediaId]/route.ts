import { getDb } from "@/db/client";
import { readItemMediaWithRow } from "@/features/importaciones/item-media";
import { adminFromRequest } from "@/server/admin";
import { StorageError } from "@/server/storage";

export const runtime = "nodejs";

/** Foto o captura de un renglón de compra: SOLO el administrador, desde el almacén privado, sin caché. Nunca pública. */
export async function GET(req: Request, { params }: { params: Promise<{ mediaId: string }> }) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return new Response("No autorizado", { status: auth.status, headers: { "Cache-Control": "no-store" } });
  const raw = (await params).mediaId;
  if (!/^\d{1,10}$/.test(raw)) return new Response("No encontrado", { status: 404 });
  try {
    const found = await readItemMediaWithRow(getDb(), Number(raw));
    if (!found) return new Response("No encontrado", { status: 404, headers: { "Cache-Control": "no-store" } });
    return new Response(new Uint8Array(found.data), { headers: {
      "Content-Type": found.row.mime, "Content-Disposition": `inline; filename="compra-foto-${found.row.id}.jpg"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (e) {
    if (e instanceof StorageError) return new Response(e.message, { status: e.status });
    throw e;
  }
}
