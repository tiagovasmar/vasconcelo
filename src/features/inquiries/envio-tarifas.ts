import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { DEFAULT_SHIPPING_RATES, type ShippingRates } from "./envio";

/** Costo aproximado del correo por zona. Lo edita el dueño en /admin/tienda; sin guardar nada valen los de referencia. */
const KEY = "shipping_rates";
const rate = z.number({ error: "Ingresá un importe." }).int().min(10_000, "El importe es demasiado bajo.").max(100_000_000, "El importe es demasiado alto.");
const RatesSchema = z.object({ zone1Minor: rate, zone2Minor: rate, zone3Minor: rate });

export async function getShippingRates(db: Db): Promise<{ rates: ShippingRates; updatedAt: number | null }> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, KEY));
  if (row) {
    try {
      const parsed = RatesSchema.safeParse(JSON.parse(row.value));
      if (parsed.success) return { rates: parsed.data, updatedAt: row.updatedAt };
    } catch { /* ilegible: se usan los de referencia */ }
  }
  return { rates: DEFAULT_SHIPPING_RATES, updatedAt: null };
}

export async function saveShippingRates(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = RatesSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá los importes.");
  const value = JSON.stringify(parsed.data);
  await db.insert(adminSettings).values({ key: KEY, value, updatedAt: now, updatedByEmail: email }).onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: now, updatedByEmail: email } });
  return { saved: true };
}
