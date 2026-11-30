import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { promotionCampaigns, promotionUses, productAudit } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { SaleError } from "@/features/sales/errors";
import { CampaignConfig, type Campaign, type AppliedCampaign } from "./campaign-model";
import { campaignIsCurrent } from "./campaign-pricing";

export async function listCampaigns(db: Db | Tx): Promise<Campaign[]> {
  const rows = await db.select().from(promotionCampaigns).where(isNull(promotionCampaigns.deletedAt));
  const uses = await db.select({ id: promotionUses.promotionId, used: sql<number>`count(*)::int` }).from(promotionUses).groupBy(promotionUses.promotionId);
  return rows.map((r) => ({ ...CampaignConfig.parse(JSON.parse(r.configJson)), id: r.id, version: r.updatedAt, used: uses.find((u) => u.id === r.id)?.used ?? 0 }));
}

export async function campaignAdminState(db: Db) {
  return { campaigns: await listCampaigns(db), now: Date.now() };
}

export async function saveCampaign(db: Db, body: unknown, actor: { id: string; email: string }, now = Date.now()) {
  const parsed = z.object({ id: z.string().max(80).optional(), expectedVersion: z.number().int().nonnegative(), config: CampaignConfig }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la promoción.");
  const { config, expectedVersion } = parsed.data;
  for (const id of config.productIds) if (!catalog.products.some((p) => p.id === id && !p.retired)) throw new SaleError(400, "invalid_input", `Producto inexistente o retirado: ${id}`);
  const id = parsed.data.id ?? randomUUID();
  return db.transaction(async (tx) => {
    // La edición y el consumo usan el mismo candado; los códigos no se reutilizan al archivar.
    await lockKey(tx, "promotion-campaigns");
    const [old] = await tx.select().from(promotionCampaigns).where(eq(promotionCampaigns.id, id));
    if ((old?.updatedAt ?? 0) !== expectedVersion || old?.deletedAt || (parsed.data.id && !old)) throw new SaleError(409, "stale", "La promoción cambió. Recargá la página antes de guardar.");
    if (config.code) {
      const [duplicate] = await tx.select().from(promotionCampaigns).where(eq(promotionCampaigns.code, config.code));
      if (duplicate && duplicate.id !== id) throw new SaleError(409, "duplicate", "Ese código ya existe. Elegí otro, incluso si el anterior está archivado.");
    }
    const stamp = Math.max(now, expectedVersion + 1);
    const data = { name: config.name, code: config.code, enabled: config.enabled, configJson: JSON.stringify(config), updatedAt: stamp, updatedByEmail: actor.email };
    await tx.insert(promotionCampaigns).values({ id, ...data, createdAt: stamp }).onConflictDoUpdate({ target: promotionCampaigns.id, set: data });
    await tx.insert(productAudit).values({ productId: id, sku: "PROMOCION", field: "promotion", oldValue: old?.configJson ?? "null", newValue: data.configJson, userId: actor.id, userEmail: actor.email, createdAt: stamp });
    return { id, version: stamp };
  });
}

export async function archiveCampaign(db: Db, body: unknown, actor: { id: string; email: string }, now = Date.now()) {
  const parsed = z.object({ id: z.string().min(1), expectedVersion: z.number().int().positive() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Indicá la promoción a archivar.");
  return db.transaction(async (tx) => {
    await lockKey(tx, "promotion-campaigns");
    const [row] = await tx.select().from(promotionCampaigns).where(and(eq(promotionCampaigns.id, parsed.data.id), isNull(promotionCampaigns.deletedAt)));
    if (!row || row.updatedAt !== parsed.data.expectedVersion) throw new SaleError(409, "stale", "La promoción cambió. Recargá la página.");
    await tx.update(promotionCampaigns).set({ deletedAt: now, enabled: false, updatedAt: Math.max(now, row.updatedAt + 1), updatedByEmail: actor.email }).where(eq(promotionCampaigns.id, row.id));
    await tx.insert(productAudit).values({ productId: row.id, sku: "PROMOCION", field: "promotion_archive", oldValue: row.configJson, newValue: "archivada", userId: actor.id, userEmail: actor.email, createdAt: now });
    return { ok: true };
  });
}

/** Un uso por pedido generado; reintentos no duplican. Los pedidos anulados conservan el uso. */
export async function reserveCampaignUses(tx: Tx, inquiryId: string, applied: AppliedCampaign[], now: number) {
  if (!applied.length) return;
  await lockKey(tx, "promotion-campaigns");
  const current = await listCampaigns(tx);
  for (const snapshot of applied) {
    const rule = current.find((r) => r.id === snapshot.id);
    if (!rule || rule.version !== snapshot.version || !campaignIsCurrent(rule, now)) throw new SaleError(409, "stale", "Una promoción cambió, venció o agotó sus usos. Actualizá el pedido.");
    await tx.insert(promotionUses).values({ promotionId: snapshot.id, inquiryId, discountMinor: snapshot.discountMinor, createdAt: now });
  }
}
