import { eq, lt } from "drizzle-orm";
import type { Db } from "../../db/client";
import { marketPicks } from "../../db/schema";
import initial from "./snapshot.json";
import { downloadGroup, japanGroups, type Snapshot } from "./japan";

const seed: Record<string, Snapshot> = initial;

export async function marketFor(db: Db, id: string): Promise<Snapshot | undefined> {
  const fallback = seed[id];
  if (!fallback) return;
  try {
    const [row] = await db.select().from(marketPicks).where(eq(marketPicks.expansionId, id));
    if (row && row.updated > fallback.updated) return { updated: row.updated, cards: JSON.parse(row.cards) };
  } catch {
    console.warn("Precios de cartas: se usa la última referencia incluida.", id);
  }
  return fallback;
}

// Tres colecciones por ejecución para acotar la duración de cada función programada.
export async function refreshBatch(db: Db, updated: string, batch: number, download = downloadGroup) {
  const entries = Object.entries(japanGroups).slice(batch * 3, batch * 3 + 3);
  const failed: string[] = [];
  let changed = 0;
  for (const [id, group] of entries) {
    try {
      const current = await marketFor(db, id);
      if (current && current.updated >= updated) continue;
      const { cards } = await download(group, updated);
      if (cards.length < 3) throw new Error("Datos insuficientes");
      const values = { updated, cards: JSON.stringify(cards) };
      await db.insert(marketPicks).values({ expansionId: id, ...values }).onConflictDoUpdate({
        target: marketPicks.expansionId, set: values, setWhere: lt(marketPicks.updated, updated)
      });
      changed++;
    } catch {
      failed.push(id);
    }
  }
  return { changed, failed };
}
