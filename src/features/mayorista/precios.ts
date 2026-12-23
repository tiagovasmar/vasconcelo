import { mayorista } from "@/content/politicas";
import { CouponCode } from "@/features/promos/campaign-model";
import { resolveCustomer } from "@/features/customers/service";
import { listCampaigns, reserveCampaignUses } from "@/features/promos/campaign-service";
import { priceCampaigns } from "@/features/promos/campaign-pricing";
import { priceCart, COMBO_OFF } from "@/features/promos/combo";
import type { ProductKind } from "@/content/schema";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings, inquiries, inquiryEvents, inquiryLines, wholesaleTiers } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { listAllProducts, listProducts } from "@/features/catalog/data";
import type { Actor } from "@/features/catalog/overrides";
import { currentRate } from "@/features/fx/service";
import { usdToArsMinor, type EffectiveRate } from "@/features/fx/convert";
import { newReference } from "@/features/inquiries/service";
import { isFullName, normalizeName } from "@/features/inquiries/schemas";
import { SaleError, type SaleErrorCode } from "@/features/sales/errors";
import { wholesaleStatusFor } from "@/features/wholesale/service";
import { ensureTrack, trackLock } from "@/features/pedidos/service";
import { formatARS } from "@/lib/format";
import { hasBasePrice, missingForOpening, quote, type Quote, type WholesaleRow, type WholesaleRules } from "./calc";

/**
 * Catálogo y precios MAYORISTAS. Reglas:
 *  - Solo cuentas aprobadas (manual, por el dueño) ven precios mayoristas; la decisión es SIEMPRE del servidor, con la sesión y la base: nada que mande el navegador la altera.
 *  - Mayorista es exclusivamente POR PEDIDO: el stock minorista no representa stock mayorista, y un pedido mayorista no descuenta ni reserva stock.
 *  - El precio depende de la cantidad (tramos por producto). Los fija el dueño; la referencia interna conversada es costo final × 1,5 (recargo del 50% sobre costo,
 *    NO un margen sobre venta y NO un «30% menos que el minorista»). Sin tramo o sin costo: «A cotizar».
 *  - Los beneficios minoristas quedan fuera de la venta mayorista. Pago por transferencia o efectivo.
 *  - Mientras el dueño no defina compra mínima, regla de combinación de productos y demora estimada, el catálogo NO se abre (los campos existen y se prueban con datos ficticios).
 */
const fail = (status: number, code: SaleErrorCode, message: string, details?: unknown): never => { throw new SaleError(status, code, message, details); };
function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) return fail(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/* ---------- Reglas comerciales (configurables; vacías hasta que el dueño decida) ---------- */

const K = { minBoxes: "wholesale.minBoxes", minUnits: "wholesale.minUnits", minAmount: "wholesale.minAmountMinor", combine: "wholesale.combine", delayText: "wholesale.delayText", delayFrom: "wholesale.delayFrom", refundPeriod: "wholesale.refundPeriod", cancellationPolicy: "wholesale.cancellationPolicy", open: "wholesale.open" } as const;

export async function getRules(db: Pick<Db, "select">): Promise<WholesaleRules> {
  const rows = await db.select().from(adminSettings).where(inArray(adminSettings.key, Object.values(K)));
  const g = (k: string) => rows.find((r) => r.key === k)?.value ?? null;
  const int = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : null);
  const combine = g(K.combine);
  return { minBoxes: int(g(K.minBoxes)), minUnits: int(g(K.minUnits)), minAmountMinor: int(g(K.minAmount)), combine: combine === "producto" || combine === "pedido" ? combine : null, delayText: g(K.delayText), delayFrom: g(K.delayFrom), refundPeriod: g(K.refundPeriod), cancellationPolicy: g(K.cancellationPolicy), open: g(K.open) === "1" };
}

export const RulesSchema = z.object({
  minBoxes: z.number().int().min(1).max(100_000).nullable().optional(),
  minUnits: z.number().int().min(1).max(100_000).nullable(),
  minAmountMinor: z.number().int().min(100).max(1_000_000_000_00).nullable(),
  combine: z.enum(["producto", "pedido"]).nullable(),
  delayText: z.string().trim().min(3).max(200).nullable().default(mayorista.delay.text),
  delayFrom: z.string().trim().min(3).max(120).nullable().default(mayorista.delay.from),
  refundPeriod: z.string().trim().min(3).max(500).nullable().default(null),
  cancellationPolicy: z.string().trim().min(3).max(1000).nullable().default(null),
  open: z.boolean().optional(),
});

async function validateCatalogOpening(db: Pick<Db, "select">, rules: WholesaleRules) {
  const published = await db.select({ productId: wholesaleTiers.productId }).from(wholesaleTiers).where(eq(wholesaleTiers.state, "publicado")).limit(1);
  const missing = missingForOpening(rules, published.length);
  if (missing.length) fail(409, "order_rule", `Para habilitar el catálogo, completá ${missing.join(", ")}.`);
}

export async function setWholesaleCatalogOpen(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const { open } = parseOr400(z.object({ open: z.boolean() }), body);
  await db.transaction(async (tx) => {
    await lockKey(tx, "wholesale-rules");
    if (open) {
      await validateCatalogOpening(tx, await getRules(tx));
      const values = { value: "1", updatedAt: now, updatedByEmail: actor.email };
      await tx.insert(adminSettings).values({ key: K.open, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    } else {
      await tx.delete(adminSettings).where(eq(adminSettings.key, K.open));
    }
  });
  return { open };
}

export async function saveRules(db: Db, body: unknown, actor: Actor, now = Date.now()): Promise<WholesaleRules> {
  const v = parseOr400(RulesSchema, body);
  await db.transaction(async (tx) => {
    await lockKey(tx, "wholesale-rules");
    const current = await getRules(tx);
    const next = { ...v, minBoxes: v.minBoxes === undefined ? current.minBoxes : v.minBoxes, open: v.open ?? current.open };
    if (next.open) await validateCatalogOpening(tx, next);
    const put = async (key: string, value: string | null) => {
      if (value === null) { await tx.delete(adminSettings).where(eq(adminSettings.key, key)); return; }
      const vals = { value, updatedAt: now, updatedByEmail: actor.email };
      await tx.insert(adminSettings).values({ key, ...vals }).onConflictDoUpdate({ target: adminSettings.key, set: vals });
    };
    if (v.minBoxes !== undefined) await put(K.minBoxes, v.minBoxes === null ? null : String(v.minBoxes));
    await put(K.minUnits, v.minUnits === null ? null : String(v.minUnits));
    await put(K.minAmount, v.minAmountMinor === null ? null : String(v.minAmountMinor));
    await put(K.combine, v.combine);
    await put(K.delayText, v.delayText);
    await put(K.delayFrom, v.delayFrom);
    await put(K.refundPeriod, v.refundPeriod);
    await put(K.cancellationPolicy, v.cancellationPolicy);
    if (v.open !== undefined) await put(K.open, v.open ? "1" : null);
  });
  return getRules(db);
}

/* ---------- Tramos ---------- */

export const TierSchema = z.object({
  productId: z.string().min(1).max(80),
  minQty: z.number({ error: "Escribí la cantidad desde la que rige el precio." }).int().min(1, "La cantidad mínima es 1.").max(1_000_000),
  unitPriceUsdMinor: z.number({ error: "Escribí el precio unitario en USD." }).int().min(1, "El precio debe ser mayor que cero.").max(100_000_000),
});

/** Guarda un tramo como BORRADOR (lo ve solo el panel). Un tramo ya publicado vuelve a borrador al cambiarlo: hay que revisarlo y publicarlo de nuevo. */
export async function saveTier(db: Db, body: unknown, actor: Actor, now = Date.now()): Promise<{ changed: boolean }> {
  const v = parseOr400(TierSchema, body);
  if (!catalog.products.some((p) => p.id === v.productId)) return fail(404, "not_found", "El producto no existe.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `wholesale-tier:${v.productId}`);
    const [cur] = await tx.select().from(wholesaleTiers).where(and(eq(wholesaleTiers.productId, v.productId), eq(wholesaleTiers.minQty, v.minQty)));
    if (cur && cur.unitPriceUsdMinor === v.unitPriceUsdMinor) return { changed: false };
    const vals = { unitPriceUsdMinor: v.unitPriceUsdMinor, state: "borrador", updatedAt: now, updatedByEmail: actor.email };
    await tx.insert(wholesaleTiers).values({ productId: v.productId, minQty: v.minQty, ...vals }).onConflictDoUpdate({ target: [wholesaleTiers.productId, wholesaleTiers.minQty], set: vals });
    return { changed: true };
  });
}

export async function deleteTier(db: Db, productId: string, minQty: number): Promise<{ changed: boolean }> {
  const gone = await db.delete(wholesaleTiers).where(and(eq(wholesaleTiers.productId, productId), eq(wholesaleTiers.minQty, minQty))).returning({ p: wholesaleTiers.productId });
  return { changed: gone.length > 0 };
}

/** Publica los tramos de un producto: exige que el precio unitario BAJE (o se mantenga) al crecer la cantidad. */
export async function publishTiers(db: Db, productId: string, actor: Actor, now = Date.now()): Promise<{ published: number }> {
  return db.transaction(async (tx) => {
    await lockKey(tx, `wholesale-tier:${productId}`);
    const tiers = await tx.select().from(wholesaleTiers).where(eq(wholesaleTiers.productId, productId)).orderBy(asc(wholesaleTiers.minQty));
    if (!tiers.length) return fail(404, "not_found", "El producto no tiene tramos cargados.");
    for (let i = 1; i < tiers.length; i++) if (tiers[i].unitPriceUsdMinor > tiers[i - 1].unitPriceUsdMinor) return fail(409, "order_rule", `Los precios deberían bajar al comprar más: ${tiers[i].minQty} unidades cuesta más que ${tiers[i - 1].minQty}. Revisalos antes de publicar.`);
    const done = await tx.update(wholesaleTiers).set({ state: "publicado", updatedAt: now, updatedByEmail: actor.email }).where(and(eq(wholesaleTiers.productId, productId), eq(wholesaleTiers.state, "borrador"))).returning({ p: wholesaleTiers.productId });
    return { published: done.length };
  });
}

export const unpublishTiers = async (db: Db, productId: string, actor: Actor, now = Date.now()) =>
  (await db.update(wholesaleTiers).set({ state: "borrador", updatedAt: now, updatedByEmail: actor.email }).where(and(eq(wholesaleTiers.productId, productId), eq(wholesaleTiers.state, "publicado"))).returning({ p: wholesaleTiers.productId })).length;

/* ---------- Catálogo para cuentas aprobadas ---------- */

export type WholesaleAccess = { ok: true } | { ok: false; reason: "no_session" | "sin_solicitud" | "pendiente" | "rechazada" | "cerrado"; missing?: string[] };

/** ¿Puede esta cuenta ver y pedir precios mayoristas? Valida solicitud aprobada + catálogo abierto + condiciones definidas. */
export async function wholesaleAccess(db: Db, userId: string | null): Promise<WholesaleAccess> {
  if (!userId) return { ok: false, reason: "no_session" };
  const status = await wholesaleStatusFor(db, userId);
  if (status === null) return { ok: false, reason: "sin_solicitud" };
  if (status === "pendiente") return { ok: false, reason: "pendiente" };
  if (status === "rechazada") return { ok: false, reason: "rechazada" };
  const rules = await getRules(db);
  const tiers = (await db.select({ p: wholesaleTiers.productId }).from(wholesaleTiers).where(eq(wholesaleTiers.state, "publicado"))).length;
  const missing = missingForOpening(rules, tiers);
  if (!rules.open || missing.length) return { ok: false, reason: "cerrado", missing };
  return { ok: true };
}

/**
 * Acceso de INVITADOS (landing `/mayorista-directo`): no exige cuenta, pero respeta la apertura del catálogo que decide el dueño
 * (interruptor + condiciones definidas + al menos un tramo publicado). Con el catálogo cerrado no se consulta ni un precio.
 */
export async function guestWholesaleAccess(db: Db): Promise<{ ok: true } | { ok: false; missing: string[] }> {
  const rules = await getRules(db);
  const tiers = (await db.select({ p: wholesaleTiers.productId }).from(wholesaleTiers).where(eq(wholesaleTiers.state, "publicado")).limit(1)).length;
  const missing = missingForOpening(rules, tiers);
  return rules.open && !missing.length ? { ok: true } : { ok: false, missing };
}

/** El catálogo para clientes usa tramos publicados. La exportación privada del dueño puede usar los tramos cargados. */
export async function wholesaleCatalog(db: Db, { includeDrafts = false, source }: { includeDrafts?: boolean; source?: ReturnType<typeof listProducts> } = {}): Promise<{ rows: WholesaleRow[]; rules: WholesaleRules; rate10k: number | null; fx: EffectiveRate }> {
  const [rules, tiers, products, fx] = await Promise.all([
    getRules(db),
    db.select().from(wholesaleTiers)
      .where(includeDrafts ? inArray(wholesaleTiers.state, ["publicado", "borrador"]) : eq(wholesaleTiers.state, "publicado"))
      .orderBy(asc(wholesaleTiers.minQty)),
    source ?? (includeDrafts ? listAllProducts(undefined, db) : listProducts(db)),
    currentRate(db),
  ]);
  const rate = fx.rate10k ?? null;
  const rows: WholesaleRow[] = [];
  const byProduct = new Map<string, typeof tiers>();
  for (const tier of tiers) {
    const group = byProduct.get(tier.productId);
    if (group) group.push(tier);
    else byProduct.set(tier.productId, [tier]);
  }
  for (const p of products) {
    if (p.retired || p.kind === "single") continue; // los singles nunca entran al catálogo mayorista
    const mine = byProduct.get(p.id) ?? [];
    const img = p.images[0];
    rows.push({ productId: p.id, slug: p.slug, sku: p.sku, title: p.title, game: p.game ?? "pokemon", language: p.language, kind: p.kind, image: img && img.status !== "demo" ? { src: img.src, alt: img.alt } : null, tiers: mine.map((t) => ({ minQty: t.minQty, unitUsdMinor: t.unitPriceUsdMinor, unitArsMinor: rate ? usdToArsMinor(t.unitPriceUsdMinor, rate) : null })) });
  }
  rows.sort((a, b) => Number(hasBasePrice(b)) - Number(hasBasePrice(a)) || a.title.localeCompare(b.title, "es"));
  return { rows, rules, rate10k: rate, fx };
}

/* ---------- Pedido mayorista ---------- */

export const WholesaleOrderSchema = z.object({
  couponCode: CouponCode.optional(),
  expectedTotalMinor: z.number().int().nonnegative().optional(),
  lines: z.array(z.object({ productId: z.string().min(1).max(80), quantity: z.number({ error: "La cantidad debe ser un número." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(100_000) })).min(1, "Elegí al menos un producto.").max(60),
  contactName: z.string({ error: "Escribí el nombre y apellido." }).transform(normalizeName).refine(isFullName, "Escribí el nombre y apellido (solo letras)."),
  contactPhone: z.string().trim().max(20).nullish().transform((v) => (v ? v : null)).refine((v) => v === null || (/^[0-9+()\-\s]+$/.test(v) && v.replace(/\D/g, "").length >= 6), "Teléfono: usá solo números, espacios, + y guiones (mínimo 6 dígitos)."),
  note: z.string().trim().max(500).nullish().transform((v) => (v ? v : null)),
  idempotencyKey: z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/),
});

/**
 * Crea el pedido mayorista como una CONSULTA del sistema existente (`orderKind = mayorista`, líneas `mayorista`), con seguimiento abierto en «Solicitud recibida».
 * Guarda el precio por tramo que se mostró (con la cotización del momento), sin descuentos minoristas. No reserva ni descuenta stock. Idempotente por clave.
 * El importe acordado lo confirma la tienda después (disponibilidad e importe), y recién entonces corresponde la seña mayorista del 10%.
 */
export async function quoteWholesalePromotions(db: Db, userId: string, body: unknown, now = Date.now()) {
  const v = parseOr400(WholesaleOrderSchema.pick({ lines: true, couponCode: true }), body);
  const access = await wholesaleAccess(db, userId);
  if (!access.ok) return fail(403, "forbidden", "El catálogo mayorista no está habilitado para esta cuenta.");
  if (new Set(v.lines.map((l) => l.productId)).size !== v.lines.length) return fail(400, "invalid_input", "No repitas productos.");
  return priceWholesale(db, v.lines, v.couponCode, now);
}

/**
 * Cálculo mayorista completo del SERVIDOR (tramos publicados, mínimos de la regla vigente, cotización única del sitio y promociones del canal mayorista).
 * Lo comparten el catálogo de cuentas aprobadas y la landing directa de invitados: quien llama ya verificó el acceso.
 */
export async function priceWholesale(db: Db, lines: Array<{ productId: string; quantity: number }>, couponCode: string | undefined, now = Date.now()) {
  const { rows, rules, rate10k } = await wholesaleCatalog(db);
  const q = quote(rows, rules, lines, rate10k);
  const pricingInput = q.lines.filter((l) => l.status === "ok").map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceMinor: l.unitArsMinor!, kind: rows.find((r) => r.productId === l.productId)!.kind as ProductKind }));
  const result = priceCampaigns(pricingInput, priceCart(pricingInput, COMBO_OFF), await listCampaigns(db), { channel: "mayorista", couponCode, rate10k, now });
  const grossUsd = q.lines.reduce((sum, l) => sum + (l.unitUsdMinor ?? 0) * l.quantity, 0);
  // Conserva la relación entre el total USD original y su equivalente ARS ya redondeado.
  const totalUsdMinor = q.totalArsMinor ? Math.max(0, Math.round(grossUsd * result.pricing.totalMinor / q.totalArsMinor)) : 0;
  return { ...q, subtotalArsMinor: q.totalArsMinor, totalArsMinor: result.pricing.totalMinor, totalUsdMinor, pricing: result.pricing, couponError: result.couponError, rate10k };
}

async function savedWholesaleQuote(db: Db, row: typeof inquiries.$inferSelect): Promise<Quote> {
  const saved = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, row.id));
  return { lines: saved.map((l) => ({ productId: l.productId, title: l.title, quantity: l.quantity, tier: null, unitUsdMinor: l.unitPriceUsdMinor, unitArsMinor: l.unitPriceMinor, totalArsMinor: l.lineSubtotalMinor, status: "ok" })),
    units: saved.reduce((n, l) => n + l.quantity, 0), totalArsMinor: row.subtotalMinor - row.discountMinor - row.comboDiscountMinor - row.promotionDiscountMinor, ok: true, problems: [] };
}

export async function createWholesaleOrder(db: Db, userId: string, body: unknown, now = Date.now()): Promise<{ reference: string; replayed: boolean; quote: Quote }> {
  const v = parseOr400(WholesaleOrderSchema, body);
  const access = await wholesaleAccess(db, userId);
  if (!access.ok) return fail(403, "forbidden", access.reason === "cerrado" ? "El catálogo mayorista todavía no está habilitado." : "Tu cuenta mayorista no está aprobada.");
  const ids = v.lines.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) return fail(400, "invalid_input", "Un producto no puede repetirse: sumá las cantidades en una sola línea.");
  const key = `mayorista-${v.idempotencyKey}`;
  const hash = sha(JSON.stringify([userId, v.lines.map((l) => [l.productId, l.quantity]).sort(), v.contactName, ...(v.couponCode ? [v.couponCode] : [])]));
  const [dup] = await db.select().from(inquiries).where(eq(inquiries.idempotencyKey, key));
  if (dup) return dup.contentHash === hash && dup.userId === userId ? { reference: dup.id, replayed: true, quote: await savedWholesaleQuote(db, dup) } : fail(422, "idempotency_conflict", "Esa clave ya se usó con otro pedido.");
  const promoted = await quoteWholesalePromotions(db, userId, v, now);
  if (!promoted.ok) return fail(409, "order_rule", promoted.problems[0] ?? "Revisá las condiciones mayoristas.");
  if (promoted.couponError) return fail(409, "order_rule", promoted.couponError);
  if (v.expectedTotalMinor !== undefined && v.expectedTotalMinor !== promoted.totalArsMinor) return fail(409, "stale", "Cambió un precio o una promoción. Revisá el total actualizado antes de enviar.");
  const applied = promoted.pricing;
  const finalQuote = { ...promoted, totalArsMinor: promoted.totalArsMinor };
  const id = newReference();
  const msg = [`Pedido MAYORISTA ${id} (por pedido: no usa stock minorista).`, ...promoted.lines.map((l) => `${l.quantity} × ${l.title} — ${formatARS(l.unitArsMinor!)} c/u`), ...(applied.promotionDiscountMinor > 0 ? [`Cupones y promociones (${applied.promotions.map((p) => p.code || p.name).join(", ")}): −${formatARS(applied.promotionDiscountMinor)}`] : []), `Total estimado: ${formatARS(promoted.totalArsMinor)} (a confirmar disponibilidad e importe).`, "Pago: transferencia o efectivo, sin descuento adicional.", `Tarda de ${mayorista.delay.text} desde ${mayorista.delay.from}.`, ...(v.note ? [`Nota: ${v.note}`] : [])].join("\n");
  try {
    await db.transaction(async (tx) => {
      await lockKey(tx, `wholesale-order:${key}`);
      const customer = await resolveCustomer(tx, { customer: { name: v.contactName, phone: v.contactPhone } }, "tienda-web", now);
      await tx.insert(inquiries).values({
        id, customerId: customer?.id ?? null, idempotencyKey: key, contentHash: hash, sessionTokenHash: sha(randomBytes(24).toString("hex")), userId, status: "consulta_mayorista", currency: "ARS", subtotalMinor: promoted.subtotalArsMinor, discountMinor: 0, comboDiscountMinor: 0, promotionDiscountMinor: applied.promotionDiscountMinor, promotionsJson: JSON.stringify(applied.promotions),
        fxRate10k: promoted.rate10k, fxMode: null, fxSource: null, fxAsOf: now, deliveryMethod: "a_coordinar", deliveryJson: JSON.stringify({ method: "a_coordinar" }), paymentPreference: "mayorista",
        contactName: v.contactName, contactPhone: v.contactPhone, message: msg, createdAt: now, source: "web", crmStatus: "pendiente", orderKind: "mayorista",
      });
      await reserveCampaignUses(tx, id, applied.promotions, now);
      await tx.insert(inquiryLines).values(promoted.lines.map((l) => {
        const p = catalog.products.find((x) => x.id === l.productId)!;
        return { inquiryId: id, productId: p.id, sku: p.sku, title: p.title, language: p.language, quantity: l.quantity, fulfillment: "mayorista", unitPriceUsdMinor: l.unitUsdMinor, unitPriceMinor: l.unitArsMinor!, lineSubtotalMinor: l.totalArsMinor!, promotionDiscountMinor: applied.lines.find((p) => p.productId === l.productId)?.promotionDiscountMinor ?? 0, baseCurrency: "USD" };
      }));
      await tx.insert(inquiryEvents).values({ inquiryId: id, kind: "created", detail: "Pedido mayorista creado desde el catálogo mayorista.", actorEmail: null, createdAt: now });
      await trackLock(tx, id);
      await ensureTrack(tx, id, now, { text: "Recibimos tu solicitud de pedido mayorista." });
    });
  } catch (e) {
    const [raced] = await db.select().from(inquiries).where(eq(inquiries.idempotencyKey, key));
    if (raced && raced.contentHash === hash && raced.userId === userId) return { reference: raced.id, replayed: true, quote: await savedWholesaleQuote(db, raced) };
    throw e;
  }
  return { reference: id, replayed: false, quote: finalQuote };
}

export async function listTiersForAdmin(db: Db) {
  return db.select().from(wholesaleTiers).orderBy(asc(wholesaleTiers.productId), asc(wholesaleTiers.minQty));
}

export { missingForOpening, quote, suggestedFromCost, tierFor, type Quote, type QuoteLine, type Tier, type WholesaleRow, type WholesaleRules } from "./calc";
