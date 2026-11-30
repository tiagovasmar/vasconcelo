import { eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings, customers } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

export const customerMergeKey = (id: string) => `customer.merge.${id}`;
export const visibleCustomerFilter = () => sql`not exists (select 1 from ${adminSettings} where ${adminSettings.key} = 'customer.merge.' || ${customers.id})`;

/** Conserva el perfil anterior como alias y permite abrir sus enlaces históricos. */
export async function canonicalCustomerId(db: Db | Tx, id: string): Promise<string> {
  const seen = new Set<string>(); let current = id;
  while (!seen.has(current) && seen.size < 20) {
    seen.add(current);
    const [alias] = await db.select().from(adminSettings).where(eq(adminSettings.key, customerMergeKey(current)));
    if (!alias) return current;
    const value = JSON.parse(alias.value) as { targetId: string };
    if (!value.targetId) throw new SaleError(409, "order_rule", "Revisá la asociación de perfiles del cliente.");
    current = value.targetId;
  }
  throw new SaleError(409, "order_rule", "Revisá la asociación de perfiles del cliente.");
}
