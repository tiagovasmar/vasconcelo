import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { lockKey } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { DEFAULT_META_CONFIG, META_PIXEL_PATTERN, META_SETTING_KEY } from "./model";

const configSchema = z.object({ enabled: z.boolean(), pixelId: z.string().trim().max(25).refine((id) => id === "" || META_PIXEL_PATTERN.test(id), "Pegá solo el ID numérico del píxel.") }).refine((v) => !v.enabled || META_PIXEL_PATTERN.test(v.pixelId), "Para activar Meta Ads cargá primero el ID del píxel.");
export async function readMetaConfig(db: Db | Tx) {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, META_SETTING_KEY));
  try { return { config: configSchema.parse(JSON.parse(row?.value ?? "null")), version: row?.updatedAt ?? 0 }; }
  catch { return { config: DEFAULT_META_CONFIG, version: row?.updatedAt ?? 0 }; }
}
export async function saveMetaConfig(db: Db, body: unknown, email: string, now = Date.now()) {
  const input = z.object({ config: configSchema, expectedVersion: z.number().int().nonnegative() }).safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", input.error.issues[0]?.message ?? "Revisá la configuración.");
  return db.transaction(async (tx) => {
    await lockKey(tx, "meta-config");
    const before = await readMetaConfig(tx);
    if (before.version !== input.data.expectedVersion) throw new SaleError(409, "stale", "La configuración cambió. Recargá antes de guardar.");
    const version = Math.max(now, before.version + 1);
    const values = { value: JSON.stringify(input.data.config), updatedAt: version, updatedByEmail: email };
    await tx.insert(adminSettings).values({ key: META_SETTING_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return { config: input.data.config, version };
  });
}
