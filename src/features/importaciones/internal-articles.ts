import { randomBytes } from "node:crypto";
import { asc, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { internalArticles } from "@/db/schema";
import { catalog } from "@/content/catalog";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";

/**
 * Artículos internos (08/12/2026): cartas sueltas, accesorios u otros productos que se compran pero NO se venden en la tienda.
 * - Se crean desde el formulario de compra (por ejemplo, una carta de la factura de Samurai que no está en el catálogo).
 * - Su id (`interno-…`) va como `product_id` del renglón de compra: registran compra, gastos y costo como cualquier producto.
 * - Nunca se publican: el catálogo público es estático y no los incluye; no tienen precio, stock de tienda ni ficha.
 */
export const INTERNAL_PREFIX = "interno-";
export const isInternalProduct = (productId: string) => productId.startsWith(INTERNAL_PREFIX);
export const INTERNAL_CATEGORY_LABEL = { carta: "Carta individual", accesorio: "Accesorio", otro: "Otro artículo" } as const;
export type InternalCategory = keyof typeof INTERNAL_CATEGORY_LABEL;

const CreateSchema = z.object({
  title: z.string().trim().min(2, "Escribí el nombre del artículo.").max(120, "El nombre es demasiado largo (máximo 120 caracteres)."),
  category: z.enum(["carta", "accesorio", "otro"], { error: "Elegí si es una carta, un accesorio u otro artículo." }),
  code: z.string().trim().max(60).optional().transform((v) => v || null),
  note: z.string().trim().max(300).optional().transform((v) => v || null),
});

const slug = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "articulo";

export async function listInternalArticles(q: Db | Tx) {
  return q.select().from(internalArticles).orderBy(asc(internalArticles.title));
}

export async function existingInternalIds(q: Db | Tx, ids: string[]) {
  const wanted = [...new Set(ids.filter(isInternalProduct))];
  if (!wanted.length) return new Set<string>();
  return new Set((await q.select({ id: internalArticles.id }).from(internalArticles).where(inArray(internalArticles.id, wanted))).map((r) => r.id));
}

/** Crea el artículo interno; si ya existe uno con el mismo nombre y tipo, devuelve ese (no se duplica por un doble clic o una segunda factura). */
export async function createInternalArticle(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0].message);
  const v = parsed.data;
  return db.transaction(async (tx) => {
    const same = (await listInternalArticles(tx)).find((a) => a.category === v.category && a.title.toLowerCase() === v.title.toLowerCase());
    if (same) return { article: same, created: false };
    const id = `${INTERNAL_PREFIX}${slug(v.title)}-${randomBytes(3).toString("hex")}`;
    const [article] = await tx.insert(internalArticles).values({ id, title: v.title, category: v.category, code: v.code, note: v.note, createdAt: now, createdByEmail: actor.email }).returning();
    return { article, created: true };
  });
}

/** Nombre de cualquier producto de una compra: del catálogo o, si es interno, del artículo interno (con su tipo). */
export async function productTitles(q: Db | Tx): Promise<Map<string, string>> {
  const map = new Map<string, string>(catalog.products.map((p) => [p.id, p.title]));
  for (const a of await listInternalArticles(q)) map.set(a.id, `${a.title} (${INTERNAL_CATEGORY_LABEL[a.category as InternalCategory] ?? "interno"}, no se publica)`);
  return map;
}

/** Opciones del selector de productos de una compra: catálogo y artículos internos. */
export async function purchaseProductOptions(q: Db | Tx) {
  const internal = await listInternalArticles(q);
  return [
    ...catalog.products.map((p) => ({ value: p.id, label: `${p.title} · ${p.sku}` })),
    ...internal.map((a) => ({ value: a.id, label: `${a.title} · interno (${INTERNAL_CATEGORY_LABEL[a.category as InternalCategory] ?? "otro"})${a.code ? ` · ${a.code}` : ""}` })),
  ];
}
