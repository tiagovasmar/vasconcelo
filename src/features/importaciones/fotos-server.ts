import "server-only";
import { and, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { costPurchaseItems, costPurchases } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { rememberedMap } from "./factura-server";
import { matchInvoiceLine, type MatchableProduct } from "./factura-samurai";
import { listInternalArticles } from "./internal-articles";
import type { LineMatch, ReviewLine } from "./fotos";

const FORMAT: Partial<Record<ReviewLine["kind"], string>> = { caja: "booster box", sobre: "booster pack" };

/** Propone el producto de cada renglón: primero lo que el dueño ya confirmó para ese nombre, después código y palabras del nombre en inglés. */
export async function matchPhotoLines(db: Db, lines: ReviewLine[]): Promise<LineMatch[]> {
  const [memory, internal] = await Promise.all([rememberedMap(db), listInternalArticles(db)]);
  const products: MatchableProduct[] = catalog.products.filter((p) => !("retired" in p && p.retired)).map((p) => ({
    id: p.id, title: p.title, sku: p.sku, kind: p.kind, language: p.language,
    aliases: "aliases" in p ? (p.aliases as readonly string[] | undefined) : undefined, originalTitle: "originalTitle" in p ? (p.originalTitle as string | undefined) : undefined,
  }));
  for (const a of internal) products.push({ id: a.id, title: a.title, sku: a.code ?? a.id, kind: "interno" });
  return lines.map((l) => {
    const saved = memory[l.memoryKey];
    if (saved && products.some((p) => p.id === saved)) return { productId: saved, confidence: "recordado" };
    if (l.excluded || l.kind === "carta" || l.kind === "carta_gradeada") return { productId: null, confidence: null };
    const lang = l.language === "zh" || l.language === "zh-TW" || l.language === "ja" || l.language === "en" ? l.language : null;
    const options = lang ? products.filter((p) => !p.language || p.language === lang || p.language === "na") : products;
    const name = [l.translatedName, l.code ?? "", FORMAT[l.kind] ?? ""].join(" ");
    const m = matchInvoiceLine({ name }, options);
    return m.productId ? { productId: m.productId, confidence: "propuesto" } : { productId: null, confidence: null };
  });
}

export const DuplicateQuery = z.object({
  supplier: z.string().trim().max(80).default(""),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  currency: z.enum(["RMB", "JPY", "USD", "ARS"]).nullish(),
  totalMinor: z.number().int().min(0).max(1_000_000_000_00).nullish(),
  references: z.array(z.string().regex(/^[A-Za-z0-9-]{4,60}$/)).max(50).default([]),
});
export type DuplicatePurchase = { id: string; number: number; supplier: string; reference: string | null; reason: "referencia" | "proveedor_fecha_importe"; match: string };

/**
 * Compras que posiblemente ya están registradas: misma referencia (número de pedido) o mismo proveedor + misma fecha + mismo importe de mercadería.
 * Solo avisa: nunca bloquea ni modifica nada.
 */
export async function findDuplicatePurchases(db: Db, body: unknown): Promise<DuplicatePurchase[]> {
  const q = DuplicateQuery.parse(body);
  const out: DuplicatePurchase[] = [];
  if (q.references.length) {
    const rows = await db.select({ id: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier, reference: costPurchases.reference })
      .from(costPurchases).where(or(...q.references.map((r) => ilike(costPurchases.reference, `%${r}%`))));
    for (const r of rows) {
      const match = q.references.find((ref) => r.reference?.toLowerCase().includes(ref.toLowerCase()));
      if (match) out.push({ ...r, reason: "referencia", match });
    }
  }
  if (q.supplier.length >= 2 && q.date && q.currency && q.totalMinor) {
    const day = Date.parse(`${q.date}T12:00:00-03:00`);
    const rows = await db.select({ id: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier, reference: costPurchases.reference,
      total: sql<string>`sum(${costPurchaseItems.quantity}::bigint * ${costPurchaseItems.unitPriceOriginalMinor})` })
      .from(costPurchases).innerJoin(costPurchaseItems, eq(costPurchaseItems.purchaseId, costPurchases.id))
      .where(and(ilike(costPurchases.supplier, `%${q.supplier.replace(/[%_]/g, "")}%`), eq(costPurchases.currency, q.currency),
        gte(costPurchases.purchasedAt, day - 36 * 3_600_000), lte(costPurchases.purchasedAt, day + 36 * 3_600_000)))
      .groupBy(costPurchases.id);
    for (const r of rows) if (Number(r.total) === q.totalMinor && !out.some((o) => o.id === r.id))
      out.push({ id: r.id, number: r.number, supplier: r.supplier, reference: r.reference, reason: "proveedor_fecha_importe", match: `${q.date}` });
  }
  return out.slice(0, 20);
}
