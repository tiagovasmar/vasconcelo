import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { adminSettings, shipments } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

// Preferencia del panel. Nunca interviene en el estado ni el seguimiento de la mercadería.
const prefix = "hidden_dispatch:";

export async function hiddenDispatches(db: Db, ids: string[]) {
  const rows = ids.length ? await db.select({ key: adminSettings.key }).from(adminSettings)
    .where(inArray(adminSettings.key, ids.map((id) => prefix + id))) : [];
  return new Set(rows.map(({ key }) => key.slice(prefix.length)));
}

export async function setDispatchHidden(db: Db, id: string, hidden: unknown, email: string) {
  if (typeof hidden !== "boolean") throw new SaleError(400, "invalid_input", "Indicá si querés ocultar el despacho.");
  const [row] = await db.select({ id: shipments.id }).from(shipments).where(eq(shipments.id, id));
  if (!row) throw new SaleError(404, "not_found", "El despacho no existe.");
  const key = prefix + id;
  if (hidden) {
    await db.insert(adminSettings).values({ key, value: "1", updatedAt: Date.now(), updatedByEmail: email }).onConflictDoNothing();
  } else {
    await db.delete(adminSettings).where(eq(adminSettings.key, key));
  }
  return { hidden };
}
