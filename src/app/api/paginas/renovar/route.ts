import { getDb } from "@/db/client";
import { lastOpening } from "@/features/fx/convert";
import { getFxRow, refreshRate } from "@/features/fx/service";
import { errorJson, json } from "@/server/http";
import { renewStorefront } from "@/server/paginas";
import { verifyText } from "@/server/secret";

export const runtime = "nodejs";

/**
 * Renovación diaria de la tienda: trae el dólar del día y rehace las páginas guardadas. La llama la tarea programada (netlify/functions/renovar-paginas.ts) con la
 * fecha y hora firmadas con el secreto del servidor: no hace falta configurar otra clave. La firma vence a los 5 minutos.
 */
export async function POST(req: Request) {
  const at = req.headers.get("x-renovar-at") ?? "";
  const age = Math.abs(Date.now() - Number(at));
  if (!/^\d{13}$/.test(at) || age > 5 * 60_000 || !verifyText(`renovar-paginas:${at}`, req.headers.get("x-renovar-firma") ?? "")) return errorJson(401, "unauthorized", "No autorizado.");
  const db = getDb();
  const now = Date.now();
  const row = await getFxRow(db, now);
  const opening = lastOpening(now);
  // Se consulta si falta la del día, o si la que hay todavía era la publicada antes de la apertura (el proveedor a veces tarda en actualizar).
  const pending = row.autoFetchedAt === null || row.autoFetchedAt < opening || (row.autoProviderUpdatedAt !== null && row.autoProviderUpdatedAt < opening);
  const r = pending ? await refreshRate(db, { force: true }) : null;
  renewStorefront(); // siempre: a la medianoche terminan las ofertas con fecha
  return json({ ok: true, dolar: r === null ? "al día" : "ok" in r && r.ok ? "actualizado" : "sin cambios" });
}
