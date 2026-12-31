import { sql, eq } from "drizzle-orm";
import { stockMovements as move, sales, saleLines } from "@/db/schema";
import { saleAccountingDay } from "@/features/contabilidad/period";
import { profitReport } from "@/features/costos/service";
import { daysIdle, realized } from "@/features/costos/insights";
import { localDay } from "@/features/metricas/model";
import type { Db } from "@/db/client";
import { profitProducts } from "./profit";

export async function insightsData(db:Db) {
  const [{ rows, samurai, resto, rate }, entries, sold, report] = await Promise.all([
    profitProducts(db),
    db.select({id:move.productId, at:sql<number>`max(${move.createdAt})`.mapWith(Number)}).from(move)
      .where(sql`coalesce(${move.stockBefore},0) <= 0 and ${move.stockAfter} > 0`).groupBy(move.productId),
    db.select({id:saleLines.productId, day:sql<string>`max(${saleAccountingDay})::text`}).from(saleLines)
      .innerJoin(sales, eq(sales.id,saleLines.saleId)).where(eq(sales.status,"registrada")).groupBy(saleLines.productId),
    profitReport(db),
  ]);
  const starts = new Map(entries.map(e=>[e.id,localDay(e.at)])), latest = new Map(sold.map(e=>[e.id,e.day]));
  const today = localDay(Date.now());
  for (const r of rows) r.idle = daysIdle(today, starts.get(r.id), latest.get(r.id));
  return {rows,samurai,resto,rate,history:realized(report.rows)};
}
