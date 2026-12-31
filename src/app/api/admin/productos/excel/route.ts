import { getDb } from "@/db/client";
import { averageCostSheet } from "@/features/costos/average-sheet";
import { profitProducts } from "@/features/costos/profit";
import { costsWorkbook, incomingWorkbook, profitWorkbook } from "@/features/costos/sheet-excel";
import { costParams, filterCosts, incomingGuesses, profitGoal, profitMode, profitView } from "@/features/costos/sheet-views";
import { incomingProfit } from "@/features/importaciones/incoming-profit";
import { localDay } from "@/features/metricas/model";
import { adminFromRequest } from "@/server/admin";

export const dynamic = "force-dynamic";

/** Descarga en Excel de las planillas de Productos, con los mismos filtros que la pantalla. Solo lee. */
export async function GET(req: Request) {
  const admin = await adminFromRequest(req);
  if (!("user" in admin)) return Response.json({ code: admin.code, message: admin.message }, { status: admin.status });
  const params = Object.fromEntries(new URL(req.url).searchParams), db = getDb();
  let file: Buffer, name: string;
  if (params.planilla === "en-camino") {
    const { rows, rate10k } = await incomingProfit(db, ...incomingGuesses(params));
    [file, name] = [await incomingWorkbook(rows, rate10k), "stock-en-camino"];
  } else if (params.planilla === "costos") {
    const { rows, rate10k } = await averageCostSheet(db);
    [file, name] = [await costsWorkbook(filterCosts(rows, costParams(params)), rate10k), "costos"];
  } else if (params.planilla === "rentabilidad") {
    const goals = profitGoal(params.objetivo ?? "57", params.descuento ?? "0", params.riesgo ?? "20");
    if (!goals.valid) return Response.json({ code: "invalid", message: "El margen o el descuento no son válidos." }, { status: 400 });
    const { rows, samurai, rate } = await profitProducts(db), filters = { q: params.q ?? "", mode: profitMode(params.ver), ...goals };
    [file, name] = [await profitWorkbook(profitView(rows, filters), rate, goals, Date.now(), profitView(samurai, filters)), "costos-y-rentabilidad"];
  } else return Response.json({ code: "invalid", message: "Esa planilla no existe." }, { status: 400 });
  return new Response(new Uint8Array(file), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${name}-${localDay(Date.now())}.xlsx"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
