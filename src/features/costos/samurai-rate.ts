import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { parseUsdInput } from "@/features/fx/convert";
import { SaleError } from "@/features/sales/errors";
import { DEFAULT_USD_CENTS_PER_KG } from "@/lib/miami-weight";

/** Tarifa por kilo de Estados Unidos a Argentina (31/12/2026: «pago 38 USD el kg»). Solo sirve para estimar lo que todavía no se pagó. */
const KEY = "samurai_usd_por_kg";
export async function getKiloRate(q: Db | Tx): Promise<number> {
  const [row] = await q.select({ value: adminSettings.value }).from(adminSettings).where(eq(adminSettings.key, KEY));
  const cents = Number(row?.value);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : DEFAULT_USD_CENTS_PER_KG;
}
export async function saveKiloRate(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = z.object({ price: z.string().max(20) }).safeParse(body), cents = parsed.success ? parseUsdInput(parsed.data.price) : null;
  if (!cents || cents > 100_000) throw new SaleError(400, "invalid_input", "Escribí cuántos dólares pagás por kilo, por ejemplo 38.");
  const values = { value: String(cents), updatedAt: now, updatedByEmail: email };
  await db.insert(adminSettings).values({ key: KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return { cents };
}
