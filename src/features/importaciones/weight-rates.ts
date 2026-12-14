import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import type { WeightRate } from "@/lib/miami-weight";

export const weightKey = (id: string) => "dispatch_weight:" + id;
export async function weightRates(db: Db | Tx, ids: string[]) {
  const rows = ids.length ? await db.select().from(adminSettings).where(inArray(adminSettings.key, ids.map(weightKey))) : [];
  return new Map(rows.map((r) => [r.key.slice(weightKey("").length), JSON.parse(r.value) as WeightRate]));
}
