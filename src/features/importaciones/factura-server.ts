import "server-only";
import { and, eq, ilike } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings, costPurchases } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { SaleError } from "@/features/sales/errors";
import { existingInternalIds, listInternalArticles } from "./internal-articles";
import { invoiceKey, matchInvoiceLine, parseSamuraiInvoice, type MatchableProduct, type PdfText } from "./factura-samurai";

const MAP_KEY = "invoice_product_map_samurai";
export const SAMURAI_SUPPLIER = "Samurai Sword Tokyo";

/** Texto con posición de cada página del PDF (solo lectura, sin ejecutar nada del archivo). */
export async function pdfText(bytes: Uint8Array): Promise<PdfText[]> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes, { verbosity: 0, disableFontFace: true });
  const out: PdfText[] = [];
  for (let page = 1; page <= Math.min(pdf.numPages, 10); page++) {
    const content = await (await pdf.getPage(page)).getTextContent();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      out.push({ page, x: item.transform[4], y: item.transform[5], str: item.str });
    }
  }
  return out;
}

export async function rememberedMap(db: Db): Promise<Record<string, string>> {
  const [row] = await db.select({ value: adminSettings.value }).from(adminSettings).where(eq(adminSettings.key, MAP_KEY));
  try { return row ? z.record(z.string(), z.string()).parse(JSON.parse(row.value)) : {}; } catch { return {}; }
}

/** Lee la factura y arma el borrador: renglones con el producto propuesto, cargos del resumen y avisos de control. No guarda nada. */
export async function readSamuraiInvoice(db: Db, bytes: Uint8Array) {
  const invoice = parseSamuraiInvoice(await pdfText(bytes));
  if (!invoice.lines.length) throw new SaleError(422, "invalid_input", invoice.warnings[0] ?? "No pudimos leer productos en ese PDF. ¿Es una factura de Samurai Sword Tokyo?");
  const products: MatchableProduct[] = catalog.products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, kind: p.kind, language: p.language,
    aliases: "aliases" in p ? (p.aliases as readonly string[] | undefined) : undefined, originalTitle: "originalTitle" in p ? (p.originalTitle as string | undefined) : undefined }));
  // Artículos internos (cartas sueltas, accesorios): se recuerdan y se proponen por nombre como cualquier producto, sin publicarse.
  for (const a of await listInternalArticles(db)) products.push({ id: a.id, title: a.title, sku: a.code ?? a.id, kind: "interno" });
  const remembered = await rememberedMap(db);
  const lines = invoice.lines.map((l) => ({ ...l, key: invoiceKey(l.name), ...matchInvoiceLine(l, products, remembered) }));
  const duplicate = invoice.reference ? (await db.select({ id: costPurchases.id }).from(costPurchases)
    .where(and(ilike(costPurchases.supplier, "%samurai%"), ilike(costPurchases.reference, `%${invoice.reference}%`))).limit(1))[0]?.id ?? null : null;
  return { ...invoice, lines, supplier: SAMURAI_SUPPLIER, duplicate };
}

/** Guarda qué producto eligió el dueño para cada nombre de la factura, para proponerlo la próxima vez. */
export async function rememberInvoiceProducts(db: Db, body: unknown, email: string) {
  const parsed = z.object({ pairs: z.array(z.object({ key: z.string().min(2).max(160), productId: z.string().min(1).max(80) })).min(1).max(100) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "No hay asociaciones para guardar.");
  const map = await rememberedMap(db);
  const internal = await existingInternalIds(db, parsed.data.pairs.map((p) => p.productId));
  for (const { key, productId } of parsed.data.pairs) if (catalog.products.some((p) => p.id === productId) || internal.has(productId)) map[key] = productId;
  const entries = Object.entries(map).slice(-1000);
  const value = JSON.stringify(Object.fromEntries(entries));
  const now = Date.now();
  await db.insert(adminSettings).values({ key: MAP_KEY, value, updatedAt: now, updatedByEmail: email }).onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: now, updatedByEmail: email } });
  return { saved: parsed.data.pairs.length };
}

