import { getDb } from "@/db/client";
import { readCycleFile } from "@/features/contabilidad/tarjetas";
import { adminFromRequest } from "@/server/admin";

export const runtime = "nodejs";

/** Captura del resumen: solo el administrador, desde el almacén privado, sin caché. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await adminFromRequest(req);
  if (!("user" in auth)) return new Response("No autorizado", { status: auth.status });
  const found = await readCycleFile(getDb(), (await params).id);
  if (!found) return new Response("No encontrado", { status: 404 });
  return new Response(new Uint8Array(found.data), { headers: { "Content-Type": found.file.contentType, "Content-Disposition": `inline; filename="${found.file.filename.replace(/[^a-zA-Z0-9._ -]/g, "_")}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
