import "server-only";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { adminSettings } from "@/db/schema";
import { getWhatsappNumber, parseWhatsappNumber } from "@/features/inquiries/config";
import { SaleError } from "@/features/sales/errors";

const KEY = "wholesale_order_whatsapp";

export async function readWholesaleWhatsapp(db: Db) {
  const [row] = await db.select({ value: adminSettings.value }).from(adminSettings).where(eq(adminSettings.key, KEY));
  return parseWhatsappNumber(row?.value) ?? await getWhatsappNumber();
}

export async function saveWholesaleWhatsapp(db: Db, raw: unknown, email: string) {
  const text = typeof raw === "string" ? raw.trim() : "";
  const phone = text.length <= 30 && /^\+?[\d\s().-]+$/.test(text) ? parseWhatsappNumber(text.replace(/\D/g, "")) : null;
  if (!phone || phone.startsWith("0")) throw new SaleError(400, "invalid_input", "Ingresá un número de WhatsApp con código de país y característica.");
  const values = { value: phone, updatedAt: Date.now(), updatedByEmail: email };
  await db.insert(adminSettings).values({ key: KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return { saved: true };
}
