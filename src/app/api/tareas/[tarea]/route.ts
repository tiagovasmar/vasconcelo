import { getDb } from "@/db/client";
import { latestBuild } from "@/features/card-market/japan";
import { refreshBatch } from "@/features/card-market/store";
import { refreshDue } from "@/features/mercado/service";
import { errorJson, json } from "@/server/http";
import { tareaFirmada } from "@/server/tarea-firmada";

export const runtime = "nodejs";

/** Tareas programadas en Cloudflare (cloudflare/worker.ts). Hacen lo mismo que netlify/functions/precios-*.ts. */
const TAREAS: Record<string, (hora: number) => Promise<unknown>> = {
  "precios-cartas": async (hora) => {
    const r = await refreshBatch(getDb(), await latestBuild(), Math.min(6, Math.floor(new Date(hora).getUTCMinutes() / 8)));
    if (r.failed.length) throw new Error("Revisar colecciones: " + r.failed.join(", "));
    return r;
  },
  "precios-mercado": () => refreshDue(getDb()),
};

export async function POST(req: Request, { params }: { params: Promise<{ tarea: string }> }) {
  const { tarea } = await params;
  if (!Object.hasOwn(TAREAS, tarea) || !tareaFirmada(req, tarea)) return errorJson(401, "unauthorized", "No autorizado.");
  const hora = Number(req.headers.get("x-tarea-hora"));
  try {
    return json({ ok: true, resultado: await TAREAS[tarea](Number.isFinite(hora) && hora > 0 ? hora : Date.now()) });
  } catch (e) {
    console.error(tarea, e);
    return errorJson(500, "task_failed", e instanceof Error ? e.message : "La tarea falló.");
  }
}
