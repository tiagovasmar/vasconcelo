import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { existingInternalIds } from "./internal-articles";

/** Link donde el dueño compra cada producto (pedido del 31/12/2026). Uno por producto, privado: solo se ve en «Armar lista». */
const PREFIX = "link_compra:";
const MAX = 2000;
const bad = (message: string) => new SaleError(400, "invalid_input", message);

/**
 * Link limpio a partir de lo que se pegó; `null` si está vacío. Las apps de Taobao y Tmall copian un texto con la dirección en el medio, a veces
 * pegada a letras chinas: se toma la primera dirección http(s) y se corta en el primer espacio o carácter chino.
 */
export function parseBuyLink(text: string): string | null {
  const input = text.trim();
  if (!input) return null;
  const invalid = "Pegá un link que empiece con http:// o https://.";
  if (/^(javascript|data|vbscript|file|blob):/i.test(input)) throw bad(invalid);
  // Dirección sin esquema: «item.taobao.com/…». Va primero porque puede llevar otra dirección adentro.
  const bare = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(input);
  const found = /https?:\/\/[^\s<>"\u2e80-\u9fff\uff00-\uffef]+/i.exec(bare ? `https://${input}` : input)?.[0].replace(/[.,;:!']+$/, "");
  if (!found) throw bad(invalid);
  let url: URL;
  try { url = new URL(found); } catch { throw bad("Ese link no es válido."); }
  if (!url.hostname.includes(".")) throw bad("Ese link no es válido.");
  if (url.username || url.password) throw bad("El link no puede llevar usuario ni contraseña.");
  if (url.href.length > MAX) throw bad(`El link es demasiado largo (máximo ${MAX} caracteres).`);
  return url.href;
}

export async function loadBuyLinks(db: Db, productIds: string[]): Promise<Map<string, string>> {
  if (!productIds.length) return new Map();
  const rows = await db.select({ key: adminSettings.key, value: adminSettings.value }).from(adminSettings)
    .where(inArray(adminSettings.key, productIds.map((id) => PREFIX + id)));
  return new Map(rows.map((r) => [r.key.slice(PREFIX.length), r.value]));
}

/** Guarda, reemplaza o borra (vacío) el link de un producto. */
export async function saveBuyLink(db: Db, body: unknown, email: string, now = Date.now()) {
  const parsed = z.object({ productId: z.string().min(1).max(120), link: z.string().max(5000, "El texto es demasiado largo: pegá solo el link.") }).safeParse(body);
  if (!parsed.success) throw bad(parsed.error.issues.find((i) => i.path[0] === "link")?.message ?? "Elegí un producto.");
  const { productId } = parsed.data, key = PREFIX + productId;
  const url = parseBuyLink(parsed.data.link);
  if (!catalog.products.some((p) => p.id === productId) && !(await existingInternalIds(db, [productId])).size) throw new SaleError(404, "not_found", "Ese producto no existe.");
  if (url === null) await db.delete(adminSettings).where(eq(adminSettings.key, key));
  else {
    const values = { value: url, updatedAt: now, updatedByEmail: email };
    await db.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  }
  return { productId, url };
}
