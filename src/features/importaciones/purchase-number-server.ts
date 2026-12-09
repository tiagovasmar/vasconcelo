import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { costPurchases } from "@/db/schema";
import { purchaseIdsIn } from "./purchase-number";

/** Números de las compras citadas en uno o varios textos (motivos de movimientos, historial). */
export async function purchaseNumbersFor(q: Db | Tx, texts: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(texts.flatMap(purchaseIdsIn))];
  if (!ids.length) return new Map();
  const rows = await q.select({ id: costPurchases.id, number: costPurchases.number }).from(costPurchases).where(inArray(costPurchases.id, ids));
  return new Map(rows.map((r) => [r.id, r.number]));
}
