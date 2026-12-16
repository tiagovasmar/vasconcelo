import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { aiReadings, aiUsage } from "@/db/schema";
import { estimateCostMicroUsd } from "./modelo";

export type AiUsageInput = {
  feature: string; model: string; images: number; inputTokens: number | null; outputTokens: number | null;
  cached?: boolean; refId?: string | null; actorEmail: string; now?: number;
};

/** Registra el consumo estimado. Nunca hace fallar la operación principal. */
export async function recordAiUsage(db: Db, u: AiUsageInput): Promise<void> {
  await db.insert(aiUsage).values({
    feature: u.feature.slice(0, 40), model: u.model.slice(0, 60), images: u.images,
    inputTokens: u.inputTokens, outputTokens: u.outputTokens,
    costMicroUsd: u.cached ? 0 : estimateCostMicroUsd(u.model, u.inputTokens, u.outputTokens),
    cached: u.cached ? 1 : 0, refId: u.refId?.slice(0, 80) ?? null, actorEmail: u.actorEmail, createdAt: u.now ?? Date.now(),
  }).catch(() => undefined);
}

export async function cachedReading<T>(db: Db, key: string): Promise<{ model: string; output: T } | null> {
  const [row] = await db.select().from(aiReadings).where(eq(aiReadings.key, key)).limit(1);
  return row ? { model: row.model, output: row.output as T } : null;
}

export async function saveReading(db: Db, key: string, purpose: string, model: string, output: unknown, now = Date.now()): Promise<void> {
  await db.insert(aiReadings).values({ key, purpose, model, output, createdAt: now })
    .onConflictDoUpdate({ target: aiReadings.key, set: { model, output, createdAt: now } });
}

/** Resumen para el panel: operaciones, imágenes y costo estimado (USD) de un período. */
export async function aiUsageSummary(db: Db, sinceMs: number) {
  const rows = await db.select({
    feature: aiUsage.feature,
    ops: sql<number>`count(*)::int`, images: sql<number>`coalesce(sum(${aiUsage.images}),0)::int`,
    cost: sql<number>`coalesce(sum(${aiUsage.costMicroUsd}),0)::bigint`,
  }).from(aiUsage).where(sql`${aiUsage.createdAt} >= ${sinceMs}`).groupBy(aiUsage.feature);
  return rows.map((r) => ({ ...r, costUsd: Number(r.cost) / 1_000_000 }));
}
