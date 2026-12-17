import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

/** Porcentaje predeterminado de la comisión de Taobao (en centésimas de punto: 300 = 3 %). Se edita en Configuración → Cotizaciones. */
export const TAOBAO_FEE_KEY = "compras.taobao_fee_bps";
export const TAOBAO_FEE_DEFAULT_BPS = 300;

export async function getTaobaoFeeBps(db: Db): Promise<{ bps: number; custom: boolean; updatedAt: number | null; updatedByEmail: string | null }> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, TAOBAO_FEE_KEY));
  const n = row ? Number(row.value) : NaN;
  if (!row || !Number.isInteger(n) || n < 0 || n > 10_000) return { bps: TAOBAO_FEE_DEFAULT_BPS, custom: false, updatedAt: null, updatedByEmail: null };
  return { bps: n, custom: true, updatedAt: row.updatedAt, updatedByEmail: row.updatedByEmail };
}

const Input = z.object({ bps: z.number({ error: "Escribí el porcentaje." }).int("Usá hasta dos decimales.").min(0, "No puede ser negativo.").max(2_000, "Hasta 20 %.") });

export async function setTaobaoFeeBps(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = Input.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá el porcentaje.");
  const values = { value: String(parsed.data.bps), updatedAt: now, updatedByEmail: email };
  await db.insert(adminSettings).values({ key: TAOBAO_FEE_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return getTaobaoFeeBps(db);
}

/** «300» → «3», «250» → «2,5» (texto para el campo del formulario). */
export const bpsText = (bps: number) => String(bps / 100).replace(".", ",");
