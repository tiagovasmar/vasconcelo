import "server-only";
import { z } from "zod";
import type { Db } from "@/db/client";
import { catalog } from "@/content/catalog";
import { SaleError } from "@/features/sales/errors";
import { rememberedMap } from "./factura-server";
import { matchListLine, parseSupplierList, type ListProduct } from "./lista-proveedor";

/** Lista pegada de un proveedor («2x m6a 560»): renglones con cantidad, precio y el producto propuesto por código. No guarda nada. */
export async function readSupplierList(db: Db, body: unknown) {
  const parsed = z.object({ text: z.string().max(20_000) }).safeParse(body);
  if (!parsed.success || !parsed.data.text.trim()) throw new SaleError(400, "invalid_input", "Pegá la lista del proveedor.");
  const lines = parseSupplierList(parsed.data.text).slice(0, 100);
  if (!lines.length) throw new SaleError(422, "invalid_input", "No encontramos renglones con cantidad, código o precio. Ejemplo: «2x m6a 560».");
  const products: ListProduct[] = catalog.products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, kind: p.kind, language: p.language, active: !("retired" in p && p.retired),
    aliases: "aliases" in p ? (p.aliases as readonly string[] | undefined) : undefined, originalTitle: "originalTitle" in p ? (p.originalTitle as string | undefined) : undefined }));
  const remembered = await rememberedMap(db);
  const titles = new Map(products.map((p) => [p.id, p.title]));
  return { lines: lines.map((l) => {
    const m = matchListLine(l, products, remembered);
    return { ...l, ...m, candidates: m.candidates.map((id) => ({ id, title: titles.get(id) ?? id })) };
  }) };
}
