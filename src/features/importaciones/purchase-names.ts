import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings, costPurchases } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

const keyFor = (id: string) => "purchase_name:" + id;
export async function purchaseNames(db: Db, ids: string[]) {
  const rows = ids.length ? await db.select().from(adminSettings).where(inArray(adminSettings.key, ids.map(keyFor))) : [];
  return new Map(rows.map((r) => [r.key.slice(keyFor("").length), r.value]));
}

export async function savePurchaseName(tx: Tx, id: string, value: string, updatedByEmail: string) {
  const key = keyFor(id);
  if (!value) return tx.delete(adminSettings).where(eq(adminSettings.key, key));
  const fields = { value, updatedAt: Date.now(), updatedByEmail };
  await tx.insert(adminSettings).values({ key, ...fields }).onConflictDoUpdate({ target: adminSettings.key, set: fields });
}

export async function renamePurchase(db: Db, body: Record<string, unknown>, email: string) {
  const id = body.purchaseId;
  const name = body.purchaseName === null ? "" : body.purchaseName;
  if (typeof id !== "string" || !id || typeof name !== "string" || name.trim().length > 90)
    throw new SaleError(400, "invalid_input", "Revisá la compra y el nombre (hasta 90 caracteres).");
  return db.transaction(async (tx) => {
    const [purchase] = await tx.select({ id: costPurchases.id }).from(costPurchases).where(eq(costPurchases.id, id)).for("update");
    if (!purchase) throw new SaleError(404, "not_found", "No se encontró la compra.");
    await savePurchaseName(tx, id, name.trim(), email);
    return { id };
  });
}
