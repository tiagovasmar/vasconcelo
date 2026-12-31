import { CustomerInput, resolveCustomer } from "@/features/customers/service";
import type { Tx } from "@/db/lock";
import { queueMetaPurchase } from "@/features/meta/server";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { salePayments, importAllocations, inquiries, inquiryLines, inquirySales, productOverrides, saleLines, sales, stockMovements } from "@/db/schema";
import { discountKindOf } from "@/features/promos/combo";
import { assertConvertible, attachSale, closeLinkOnVoid, lockInquiry } from "@/features/consultas/links";
import { SaleError } from "./errors";
import { saleAmountsInPesos, SaleUsdRate } from "./amounts";
import { accountingDateFilter, saleAccountingDay, type AccountingPeriod } from "@/features/contabilidad/period";
import { catalog } from "@/content/catalog";
import { legacyPaymentLabels, paymentMethods } from "@/content/checkout-options";
import type { Language, Product } from "@/content/schema";
import { AdminError, writeStock, type Actor } from "@/features/catalog/overrides";
import { listAllProducts } from "@/features/catalog/data";
import { defaultStock } from "@/features/catalog/commercial";
import { currentRate } from "@/features/fx/service";
import { snapshotSaleCosts } from "@/features/costos/service";
import { usdToArsExactMinor, type EffectiveRate } from "@/features/fx/convert";
import { releaseDueImportStock } from "@/features/importaciones/service";
import { isSingleProductId, loadSingleProducts } from "@/features/singles/productos";
import { snapshotSingleSaleCosts } from "@/features/singles/costos";

/**
 * Ventas manuales (incluidas las hechas fuera de la web) y movimientos de stock.
 *
 * Reglas que NO se negocian (todas se hacen cumplir acá, en el servidor, dentro de UNA transacción):
 *  - registrar una venta descuenta el stock una sola vez y deja venta + líneas + movimientos + historial de cambios, o no deja nada;
 *  - nunca se vende más de lo que hay (ni stock pendiente/desconocido) y el stock nunca queda negativo;
 *  - un doble clic o un reintento con la misma clave de idempotencia devuelve la MISMA venta, no una segunda;
 *  - los precios guardados son los realmente cobrados y no cambian aunque después cambien el catálogo o la cotización;
 *  - ventas, líneas y movimientos no se editan ni se borran (también lo impide la base); un error se corrige anulando la venta, que devuelve el stock.
 * Una consulta por WhatsApp o un carrito armado NO pasan por acá: nunca descuentan stock.
 */
export const SALE_PAYMENT_IDS = [...paymentMethods.map((p) => p.id), "tarjeta", "tarjeta-cuotas"] as const;
export const paymentLabelOf = (id: string) => id === "tarjeta" ? "Tarjeta · un pago" : id === "tarjeta-cuotas" ? "Tarjeta · cuotas" : paymentMethods.find((p) => p.id === id)?.label ?? legacyPaymentLabels[id] ?? id;

export { SaleError, type SaleErrorCode } from "./errors";

const KEY = z.string().min(16, "Falta la clave de la operación.").max(64).regex(/^[A-Za-z0-9_-]+$/, "La clave de la operación no es válida.");

export const SaleInputSchema = z.object({
  customerId: z.string().optional(), customer: CustomerInput.optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(80),
        quantity: z.number({ error: "La cantidad debe ser un número." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(999, "La cantidad es demasiado alta."),
        /** Centavos de la moneda de la venta. */
        unitPriceMinor: z.number({ error: "Escribí el precio de venta." }).int().positive().max(1_000_000_000, "El precio es demasiado alto."),
        discountMinor: z.number({ error: "El descuento debe ser un número." }).int().min(0).max(1_000_000_000).optional().default(0),
      }),
    )
    .min(1, "Elegí al menos un producto.")
    .max(30, "Demasiados productos en una sola venta."),
  paymentMethod: z.enum([...SALE_PAYMENT_IDS, "pendiente"], { error: "Elegí un método de pago." }),
  usdRate10k: SaleUsdRate.optional(),
  scheduledFor: z.iso.date({ error: "Ingresá una fecha válida para la entrega." }).optional(),
  customerContact: z.string().trim().max(160).optional(),
  soldOn: z.iso.date({ error: "Ingresá una fecha de venta válida." }).optional(),
  receivedMinor: z.number().int().min(0).max(30_000_000_000_000).optional(),
  installments: z.number().int().min(2).max(48).optional(),
  note: z.string().trim().max(300, "La observación es demasiado larga (máximo 300).").optional().transform((v) => (v ? v : undefined)),
  /** Si la venta convierte una consulta: la venta, el descuento de stock y el vínculo se guardan en la MISMA transacción. */
  inquiryId: z.string().trim().min(1).max(40).optional(),
  idempotencyKey: KEY,
});
export type SaleInput = z.input<typeof SaleInputSchema>;

export type PreviewLine = {
  productId: string; sku: string; title: string; quantity: number; unitPriceMinor: number; discountMinor: number; lineTotalMinor: number;
  unitPriceUsdMinor: number | null; discountUsdMinor: number | null;
  /** Stock actual (null = pendiente) y cómo quedaría. */
  stockNow: number | null; stockAfter: number | null; problem: string | null;
};
export type SalePreview = { lines: PreviewLine[]; totalMinor: number; totalUsdMinor: number | null; ok: boolean };

export type SaleView = {
  revision?: string;
  customerId?: string | null;
  id: string; status: string; paymentMethod: string; paymentLabel: string; note: string | null; totalMinor: number; createdAt: number; createdByEmail: string;
  soldOn: string | null; receivedMinor: number | null; installments: number | null;
  totalUsdMinor?: number | null; receivedUsdMinor?: number | null; fxRate10k?: number | null;
  scheduledFor?: string | null; customerContact?: string | null; stockFromImport?: boolean;
  voidedAt: number | null; voidedByEmail: string | null; voidReason: string | null;
  /** Consulta de origen (y su persona), si la venta salió de una consulta o se vinculó a una. */
  inquiry?: { id: string; name: string | null; kind: string; active: boolean } | null;
  lines: Array<{ productId: string; sku: string; title: string; language: Language; quantity: number; unitPriceMinor: number; unitPriceUsdMinor?: number | null; catalogPriceMinor: number | null; catalogPriceUsdMinor: number | null; lineTotalMinor: number; discountMinor: number; discountUsdMinor?: number | null; discountKind: string | null; baseCurrency: string | null; packSize: number | null }>;
};

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export function newSaleId(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return "VT-" + Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join("");
}

type Parsed = z.output<typeof SaleInputSchema>;
const hashOf = (i: Parsed) => sha(JSON.stringify({ items: [...i.items].map((x) => [x.productId, x.quantity, x.unitPriceMinor, x.discountMinor]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))), p: i.paymentMethod, n: i.note ?? "", q: i.inquiryId ?? "", fecha: i.soldOn, recibido: i.receivedMinor, cuotas: i.installments, entrega: i.scheduledFor, contacto: i.customerContact, usdRate10k: i.usdRate10k, ...(i.customerId ? { customerId: i.customerId } : {}), ...(i.customer ? { customer: i.customer } : {}) }));

function parse(body: unknown): Parsed {
  const r = SaleInputSchema.safeParse(body);
  if (!r.success) throw new SaleError(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos de la venta.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  const { paymentMethod, scheduledFor, soldOn, inquiryId, customerContact } = r.data;
  if (scheduledFor ? paymentMethod !== "pendiente" || soldOn || inquiryId : paymentMethod === "pendiente" || customerContact !== undefined) {
    throw new SaleError(400, "invalid_input", "Revisá los datos de la entrega y del cobro.");
  }
  if (r.data.usdRate10k && inquiryId) throw new SaleError(400, "invalid_input", "La consulta se registra en la moneda de la cotización acordada.");
  for (const line of r.data.items) {
    if (!r.data.usdRate10k && (line.unitPriceMinor % 100 || line.discountMinor % 100)) throw new SaleError(400, "invalid_input", "Ingresá el precio y el descuento en pesos enteros.");
    if (line.discountMinor > line.unitPriceMinor * line.quantity) throw new SaleError(400, "invalid_input", "El descuento de una línea no puede superar su importe.");
  }
  validatePayment(r.data, r.data.items.reduce((sum, line) => sum + line.quantity * line.unitPriceMinor - line.discountMinor, 0));
  const ids = r.data.items.map((i) => i.productId);
  if (new Set(ids).size !== ids.length) throw new SaleError(400, "invalid_input", "Un producto no puede repetirse en la misma venta: sumá las cantidades en una sola línea.");
  return r.data;
}

function validatePayment({ paymentMethod, receivedMinor, installments }: { paymentMethod: string; receivedMinor?: number | null; installments?: number | null }, total: number) {
  const card = paymentMethod.startsWith("tarjeta");
  if ((paymentMethod === "tarjeta" || paymentMethod === "tarjeta-cuotas") && receivedMinor == null) throw new SaleError(400, "invalid_input", "Indicá el importe neto recibido con tarjeta.");
  if (paymentMethod === "tarjeta-cuotas" && installments == null) throw new SaleError(400, "invalid_input", "Indicá la cantidad de cuotas.");
  if ((!card && receivedMinor != null) || (paymentMethod !== "tarjeta-cuotas" && installments != null)) throw new SaleError(400, "invalid_input", "Revisá los datos del cobro con tarjeta.");
  if (receivedMinor != null && receivedMinor > total) throw new SaleError(400, "invalid_input", "El monto recibido no puede superar el total de la venta.");
}

const productOf = (id: string): Product => {
  const p = catalog.products.find((x) => x.id === id);
  if (!p) throw new SaleError(404, "not_found", "Hay un producto que no existe en el catálogo.");
  if (p.retired) throw new SaleError(409, "retired", `«${p.title}» está retirado de la oferta: no se puede registrar una venta.`);
  return p;
};

/**
 * Resuelve productos del catálogo por código y singles (cartas individuales, `single-<id>`) en una sola pasada. Un single en borrador o excluido sin venta no es
 * un producto de la tienda: no se puede vender. Las entradas y ajustes manuales siguen usando `productOf` (un single no admite stock distinto de 0/1).
 */
export async function productsOf(q: Db | Tx, ids: string[]): Promise<Map<string, Product>> {
  const singleIds = ids.filter(isSingleProductId);
  const singles = singleIds.length ? new Map((await loadSingleProducts(q, singleIds)).products.map((p) => [p.id, p])) : new Map<string, Product>();
  return new Map(ids.map((id) => {
    if (!isSingleProductId(id)) return [id, productOf(id)];
    const p = singles.get(id);
    if (!p) throw new SaleError(404, "not_found", "Esa carta individual no está publicada ni reservada: no se puede vender.");
    return [id, p];
  }));
}

/** Vista previa SIN escribir nada: qué stock hay ahora y cómo quedaría. El servidor es la autoridad; el navegador solo la muestra. */
export async function previewSale(db: Db, body: unknown): Promise<SalePreview> {
  const input = parse(body);
  const amounts = saleAmountsInPesos(input.items, input.usdRate10k);
  await releaseDueImportStock(db);
  if (input.inquiryId) {
    const [inq] = await db.select({ id: inquiries.id }).from(inquiries).where(eq(inquiries.id, input.inquiryId));
    if (!inq) throw new SaleError(404, "not_found", "La consulta no existe.");
    const [active] = await db.select().from(inquirySales).where(and(eq(inquirySales.inquiryId, input.inquiryId), eq(inquirySales.active, true)));
    if (active) throw new SaleError(409, "already_converted", `Esta consulta ya tiene una venta vigente (${active.saleId}).`, { saleId: active.saleId });
  }
  const rows = new Map((await db.select().from(productOverrides).where(inArray(productOverrides.productId, input.items.map((i) => i.productId)))).map((r) => [r.productId, r]));
  const resolved = await productsOf(db, input.items.map((i) => i.productId));
  const lines = amounts.items.map((it): PreviewLine => {
    const p = resolved.get(it.productId)!;
    const row = rows.get(p.id);
    const stockNow = row ? row.stockQuantity : defaultStock(p);
    const orderOnly = row ? row.orderOnly : Boolean(p.orderOnly);
    let problem: string | null = null;
    if (stockNow === null) problem = "El stock está pendiente: cargalo en Productos o con un ajuste antes de vender.";
    else if (orderOnly && stockNow === 0) problem = "Este producto es solo por encargo y no tiene stock cargado: registrá primero la entrada.";
    else if (it.quantity > stockNow) problem = `Stock insuficiente: hay ${stockNow} y querés vender ${it.quantity}.`;
    return { ...it, sku: p.sku, title: row?.title ?? p.title, stockNow, stockAfter: problem || stockNow === null ? null : stockNow - it.quantity, problem };
  });
  return { lines, totalMinor: amounts.totalMinor, totalUsdMinor: amounts.totalUsdMinor, ok: lines.every((l) => !l.problem) };
}

export async function loadSale(db: Db, id: string): Promise<SaleView | null> {
  const [s] = await db.select().from(sales).where(eq(sales.id, id));
  if (!s) return null;
  const [origin] = await originsOf(db, [id]);
  return { ...toView(s, await db.select().from(saleLines).where(eq(saleLines.saleId, id)).orderBy(saleLines.id)), inquiry: origin?.inquiry ?? null };
}

/** Consulta de origen de cada venta (si la tiene), con el nombre de la persona. */
async function originsOf(db: Db, saleIds: string[]): Promise<Array<{ saleId: string; inquiry: NonNullable<SaleView["inquiry"]> }>> {
  if (!saleIds.length) return [];
  const rows = await db
    .select({ saleId: inquirySales.saleId, inquiryId: inquirySales.inquiryId, kind: inquirySales.kind, active: inquirySales.active, name: inquiries.contactName })
    .from(inquirySales).innerJoin(inquiries, eq(inquiries.id, inquirySales.inquiryId)).where(inArray(inquirySales.saleId, saleIds));
  return rows.map((r) => ({ saleId: r.saleId, inquiry: { id: r.inquiryId, name: r.name, kind: r.kind, active: r.active } }));
}

function toView(s: typeof sales.$inferSelect, lines: Array<typeof saleLines.$inferSelect>): SaleView {
  return {
    revision: s.status === "agendada" ? reservationVersion(s, lines) : undefined,
    id: s.id, status: s.status, paymentMethod: s.paymentMethod, paymentLabel: paymentLabelOf(s.paymentMethod), note: s.note, totalMinor: s.totalMinor, createdAt: s.createdAt, createdByEmail: s.createdByEmail,
    soldOn: s.soldOn, receivedMinor: s.receivedMinor, installments: s.installments,
    totalUsdMinor: s.totalUsdMinor, receivedUsdMinor: s.receivedUsdMinor, fxRate10k: s.fxRate10k,
    scheduledFor: s.scheduledFor, customerContact: s.customerContact, customerId: s.customerId, stockFromImport: s.stockFromImport,
    voidedAt: s.voidedAt, voidedByEmail: s.voidedByEmail, voidReason: s.voidReason,
    lines: lines.map((l) => ({ productId: l.productId, sku: l.sku, title: l.title, language: l.language as Language, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, unitPriceUsdMinor: l.unitPriceUsdMinor, catalogPriceMinor: l.catalogPriceMinor, catalogPriceUsdMinor: l.catalogPriceUsdMinor, lineTotalMinor: l.lineTotalMinor, discountMinor: l.discountMinor, discountUsdMinor: l.discountUsdMinor, discountKind: l.discountKind, baseCurrency: l.baseCurrency, packSize: l.packSize })),
  };
}

/** Descuenta del stock las unidades de una línea, con su movimiento. El candado del producto (`override:`) ya tiene que estar tomado. */
export async function takeStock(tx: Tx, p: Product, row: typeof productOverrides.$inferSelect | undefined, quantity: number, saleId: string, reason: string, actor: Actor, now: number): Promise<{ title: string }> {
  const stock = row ? row.stockQuantity : defaultStock(p);
  const orderOnly = row ? row.orderOnly : Boolean(p.orderOnly);
  if (stock === null) throw new SaleError(409, "stock_pending", `El stock de «${p.title}» está pendiente: cargalo antes de vender.`, { productId: p.id });
  if (orderOnly && stock === 0) throw new SaleError(409, "order_only", `«${p.title}» es solo por encargo y no tiene stock cargado.`, { productId: p.id });
  if (quantity > stock) throw new SaleError(409, "insufficient_stock", `Stock insuficiente de «${p.title}»: hay ${stock} y querés vender ${quantity}.`, { productId: p.id, stock, quantity });
  const title = row?.title ?? p.title;
  const w = await writeStock(tx, p, row, stock - quantity, actor, `${actor.email} (${reason})`, now);
  await tx.insert(stockMovements).values({ productId: p.id, sku: p.sku, title, kind: "venta", delta: -quantity, stockBefore: stock, stockAfter: stock - quantity, reason, saleId, userId: actor.id, userEmail: actor.email, createdAt: w.version });
  return { title };
}

/**
 * Registra la venta y descuenta el stock en UNA transacción. Toma los candados `override:<producto>` (los mismos que usa el panel al editar un
 * producto) en orden fijo, así dos ventas o una venta y una edición simultáneas se serializan sin interbloqueos y la segunda ve el stock ya descontado.
 */
export async function registerSale(db: Db, body: unknown, actor: Actor, ctx: { fx?: EffectiveRate; products?: Product[]; now?: number; deferMetaPurchase?: boolean } = {}): Promise<{ sale: SaleView; replayed: boolean }> {
  const input = parse(body);
  const hash = hashOf(input);
  const existing = await loadByKey(db, input.idempotencyKey);
  if (existing) return replay(existing, hash);
  const { items, totalMinor: total, totalUsdMinor } = saleAmountsInPesos(input.items, input.usdRate10k);
  const receivedUsdMinor = input.usdRate10k ? input.receivedMinor ?? null : null;
  const receivedMinor = input.usdRate10k && receivedUsdMinor !== null ? usdToArsExactMinor(receivedUsdMinor, input.usdRate10k) : input.receivedMinor ?? null;

  // Referencia de catálogo (solo informativa): precio vigente en pesos y en dólares al momento de vender.
  const fx = ctx.fx ?? (await currentRate(db));
  const current = new Map((ctx.products ?? (await listAllProducts(fx, db))).map((p) => [p.id, p]));
  const resolved = await productsOf(db, input.items.map((i) => i.productId));
  const catalogProducts = input.items.map((i) => resolved.get(i.productId)!);
  const now = ctx.now ?? Date.now();
  const id = newSaleId();
  const ordered = [...input.items].sort((a, b) => a.productId.localeCompare(b.productId));

  try {
    await db.transaction(async (tx) => {
      await lockKey(tx, `sale:${input.idempotencyKey}`);
      const again = await tx.select({ id: sales.id }).from(sales).where(eq(sales.idempotencyKey, input.idempotencyKey));
      if (again.length) throw new Replayed();
      // Orden de candados: clave → consulta → productos. La consulta se verifica bajo su candado: dos conversiones simultáneas no pueden pasar las dos.
      let inquiry: Awaited<ReturnType<typeof assertConvertible>> | null = null;
      if (input.inquiryId) {
        await lockInquiry(tx, input.inquiryId);
        inquiry = await assertConvertible(tx, input.inquiryId);
      }
      const customer = await resolveCustomer(tx, { customerId: input.customerId ?? inquiry?.customerId, customer: input.customer ?? (inquiry?.contactName ? { name: inquiry.contactName, phone: inquiry.contactPhone } : undefined) }, actor.email, now);
      if (inquiry?.customerId && customer?.id !== inquiry.customerId) throw new SaleError(409, "order_rule", "La consulta pertenece a otro cliente. Corregí su asociación antes de convertirla en venta.");
      for (const it of ordered) await lockKey(tx, `override:${it.productId}`);
      const rows = new Map((await tx.select().from(productOverrides).where(inArray(productOverrides.productId, ordered.map((i) => i.productId)))).map((r) => [r.productId, r]));
      // Si la venta convierte una consulta, el detalle del descuento sale de ESA consulta (no se recalcula nada): si coincide con lo que se cotizó, conserva su tipo.
      const inquiryLinesByProduct = new Map<string, typeof inquiryLines.$inferSelect>();
      if (inquiry) for (const l of await tx.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiry.id))) inquiryLinesByProduct.set(l.productId, l);
      await tx.insert(sales).values({
        id, customerId: customer?.id ?? null, idempotencyKey: input.idempotencyKey, contentHash: hash, paymentMethod: input.paymentMethod, note: input.note ?? null, totalMinor: total,
        soldOn: input.soldOn ?? null, receivedMinor, receivedUsdMinor, totalUsdMinor, installments: input.installments ?? null,
        scheduledFor: input.scheduledFor ?? null, customerContact: input.customerContact || null,
        fxRate10k: input.usdRate10k ?? fx.rate10k, status: input.scheduledFor ? "agendada" : "registrada", createdAt: now, createdByUserId: actor.id, createdByEmail: actor.email,
      });
      for (const it of items) {
        const p = catalogProducts.find((x) => x.id === it.productId)!;
        const row = rows.get(p.id);
        const { title } = await takeStock(tx, p, row, it.quantity, id, input.scheduledFor ? `Reserva de stock · ${id}` : `Venta ${id}`, actor, now);
        const live = current.get(p.id);
        await tx.insert(saleLines).values({ ...it, saleId: id, sku: p.sku, title, language: p.language, catalogPriceMinor: live?.priceMinor ?? null, catalogPriceUsdMinor: live?.priceUsdMinor ?? null,
          baseCurrency: (live?.priceUsdMinor ?? null) !== null ? "USD" : "ARS", packSize: p.packSize ?? null,
          discountKind: it.discountMinor === 0 ? null : (() => { const q = inquiryLinesByProduct.get(p.id); return q && q.comboDiscountMinor + q.transferDiscountMinor + q.promotionDiscountMinor === it.discountMinor ? discountKindOf(q) : "manual"; })() });
      }
      if (!input.scheduledFor) {
        await snapshotSaleCosts(tx, id, now, fx.rate10k);
        await snapshotSingleSaleCosts(tx, id, now);
      }
      if (inquiry) {
        if (customer && !inquiry.customerId) await tx.update(inquiries).set({ customerId: customer.id }).where(eq(inquiries.id, inquiry.id));
        await attachSale(tx, { inquiry, saleId: id, kind: "convertida", totalMinor: total, actor, now });
        if (!input.scheduledFor && !ctx.deferMetaPurchase) await queueMetaPurchase(tx, inquiry.id, totalUsdMinor ?? total, totalUsdMinor !== null ? "USD" : "ARS", input.soldOn ? Date.parse(`${input.soldOn}T12:00:00-03:00`) : now, now);
      }
    });
  } catch (e) {
    if (e instanceof Replayed) {
      const raced = await loadByKey(db, input.idempotencyKey);
      if (raced) return replay(raced, hash);
    }
    throw e;
  }
  return { sale: (await loadSale(db, id))!, replayed: false };
}

const ScheduledPayment = z.object({
  paymentMethod: z.enum(SALE_PAYMENT_IDS, { error: "Elegí un método de pago." }),
  soldAt: z.number().int().positive().max(4_102_444_800_000),
  receivedMinor: z.number().int().min(0).max(30_000_000_000_000).nullish(),
  installments: z.number().int().min(2).max(48).nullish(),
});

/** Línea que salió del stock dentro de una venta en camino: sin unidades de una compra y con su movimiento de venta. */
const fromStock = sql<boolean>`(not exists (select 1 from import_allocations fs where fs.sale_line_id = ${saleLines.id})
  and exists (select 1 from stock_movements sm where sm.sale_id = ${saleLines.saleId} and sm.product_id = ${saleLines.productId} and sm.kind = 'venta'))`;

export async function completeScheduledSale(db: Db, saleId: string, body: unknown, now = Date.now()) {
  const parsed = ScheduledPayment.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá los datos del cobro.");
  const { paymentMethod, soldAt, receivedMinor: received, installments } = parsed.data;
  const localDay = (time: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(time);
  const soldOn = localDay(soldAt);
  if (soldOn > localDay(now)) throw new SaleError(400, "invalid_input", "Ingresá la fecha real de la venta.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `sale-void:${saleId}`);
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    if (!sale) throw new SaleError(404, "not_found", "La entrega no existe.");
    if (sale.status === "registrada" && (sale.scheduledFor || sale.stockFromImport) && sale.soldOn === soldOn && sale.paymentMethod === paymentMethod &&
        (sale.totalUsdMinor !== null ? sale.receivedUsdMinor : sale.receivedMinor) === (received ?? null) && sale.installments === (installments ?? null)) return { replayed: true };
    if (sale.status !== "agendada") throw new SaleError(409, "order_rule", "La entrega ya se cerró.");
    if (sale.stockFromImport) {
      const [pending] = await tx.select({ id: saleLines.id }).from(saleLines).where(and(eq(saleLines.saleId, sale.id), sql`not ${fromStock} and
        coalesce((select sum(p.accepted) from import_allocations a join import_parcels p on p.allocation_id = a.id
          where a.sale_line_id = ${saleLines.id}), 0) < ${saleLines.quantity}
      `)).limit(1);
      if (pending) throw new SaleError(409, "order_rule", "Confirmá la recepción de todas las unidades de esta venta antes de cerrarla.");
    }
    validatePayment(parsed.data, sale.totalUsdMinor ?? sale.totalMinor);
    const receivedUsdMinor = sale.totalUsdMinor !== null ? received ?? null : null;
    const receivedMinor = sale.fxRate10k && receivedUsdMinor !== null ? usdToArsExactMinor(receivedUsdMinor, sale.fxRate10k) : received ?? null;
    await tx.update(sales).set({ status: "registrada", soldOn, paymentMethod, receivedMinor, receivedUsdMinor, installments: installments ?? null }).where(eq(sales.id, sale.id));
    await snapshotSaleCosts(tx, sale.id, now, sale.fxRate10k);
    await snapshotSingleSaleCosts(tx, sale.id, now);
    const [origin] = await tx.select({ inquiryId: inquirySales.inquiryId }).from(inquirySales).where(and(eq(inquirySales.saleId, sale.id), eq(inquirySales.active, true)));
    if (origin) await queueMetaPurchase(tx, origin.inquiryId, sale.totalUsdMinor ?? sale.totalMinor, sale.totalUsdMinor !== null ? "USD" : "ARS", soldAt, now);
    return { replayed: false };
  });
}

class Replayed extends Error {}

async function loadByKey(db: Db, key: string) {
  const [s] = await db.select().from(sales).where(eq(sales.idempotencyKey, key));
  if (!s) return null;
  return { s, lines: await db.select().from(saleLines).where(eq(saleLines.saleId, s.id)).orderBy(saleLines.id) };
}
function replay(found: NonNullable<Awaited<ReturnType<typeof loadByKey>>>, hash: string): { sale: SaleView; replayed: true } {
  if (found.s.contentHash !== hash) throw new SaleError(422, "idempotency_conflict", "Esa operación ya se registró con otros datos. Armá la venta de nuevo.");
  return { sale: toView(found.s, found.lines), replayed: true };
}

/** Anula una venta registrada: devuelve el stock, deja el motivo y la marca de anulada. Una sola vez, de forma atómica. */
export async function voidSale(db: Db, saleId: string, reasonRaw: string, actor: Actor, now = Date.now()): Promise<SaleView> {
  const reason = (reasonRaw ?? "").trim();
  if (reason.length < 5 || reason.length > 200) throw new SaleError(400, "invalid_input", "Escribí el motivo de la anulación (entre 5 y 200 caracteres).");
  // Orden de candados: consulta (si la venta está vinculada) → venta → productos. El vínculo se mira antes de bloquear y se confirma después; si cambió justo en
  // ese instante (alguien vinculó la venta), se reintenta con el candado correcto en lugar de tocar la consulta sin su candado.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await voidOnce(db, saleId, reason, actor, now);
      return (await loadSale(db, saleId))!;
    } catch (e) {
      if (e instanceof LinkChanged && attempt < 3) continue;
      throw e;
    }
  }
  throw new SaleError(409, "not_found", "No se pudo anular la venta por un cambio simultáneo. Intentá de nuevo.");
}

class LinkChanged extends Error {}

async function voidOnce(db: Db, saleId: string, reason: string, actor: Actor, now: number): Promise<void> {
  await db.transaction(async (tx) => {
    const [peek] = await tx.select().from(inquirySales).where(and(eq(inquirySales.saleId, saleId), eq(inquirySales.active, true)));
    if (peek) await lockInquiry(tx, peek.inquiryId);
    await lockKey(tx, `sale-void:${saleId}`);
    const [link] = await tx.select().from(inquirySales).where(and(eq(inquirySales.saleId, saleId), eq(inquirySales.active, true)));
    if ((link?.inquiryId ?? null) !== (peek?.inquiryId ?? null)) throw new LinkChanged();
    const [s] = await tx.select().from(sales).where(eq(sales.id, saleId));
    if (!s) throw new SaleError(404, "not_found", "La venta no existe.");
    if (s.status === "anulada") throw new SaleError(409, "already_voided", "Esa venta ya está anulada.");
    const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, saleId)).orderBy(saleLines.productId);
    // Una venta en camino puede incluir también unidades que salieron del stock: esas vuelven al stock y las otras a su compra.
    const stockLines = s.stockFromImport ? await tx.select().from(saleLines).where(and(eq(saleLines.saleId, saleId), fromStock)).orderBy(saleLines.productId) : lines;
    if (s.stockFromImport) {
      await tx.update(importAllocations).set({ destination: "reventa", saleLineId: null, visibility: "privado" })
        .where(inArray(importAllocations.saleLineId, lines.map((line) => line.id)));
    }
    for (const l of stockLines) await lockKey(tx, `override:${l.productId}`);
    const rows = new Map((await tx.select().from(productOverrides).where(inArray(productOverrides.productId, stockLines.map((l) => l.productId)))).map((r) => [r.productId, r]));
    const singles = new Map((await loadSingleProducts(tx, stockLines.map((l) => l.productId).filter(isSingleProductId))).products.map((p) => [p.id, p]));
    for (const l of stockLines) {
      const p = isSingleProductId(l.productId) ? singles.get(l.productId) : catalog.products.find((x) => x.id === l.productId);
      if (!p) throw new SaleError(404, "not_found", `El producto ${l.sku} ya no está en el catálogo.`);
      const row = rows.get(p.id);
      const stock = row ? row.stockQuantity : defaultStock(p);
      if (stock === null) throw new SaleError(409, "stock_pending", `El stock de «${l.title}» quedó pendiente: fijalo con un ajuste antes de anular.`, { productId: p.id });
      const w = await writeStock(tx, p, row, stock + l.quantity, actor, `${actor.email} (anulación de ${saleId})`, now);
      await tx.insert(stockMovements).values({ productId: p.id, sku: p.sku, title: l.title, kind: "anulacion", delta: l.quantity, stockBefore: stock, stockAfter: stock + l.quantity, reason: `Anulación de ${saleId}: ${reason}`, saleId, userId: actor.id, userEmail: actor.email, createdAt: w.version });
    }
    await tx.update(sales).set({ status: "anulada", voidedAt: now, voidedByEmail: actor.email, voidReason: reason }).where(eq(sales.id, saleId));
    if (link) await closeLinkOnVoid(tx, link, { saleId, reason, stockReturned: stockLines.length > 0, actor, now });
  });
}

/**
 * Vincula una venta que YA estaba registrada (descontó su stock cuando se registró) a una consulta. No toca el stock ni la venta: solo agrega el vínculo y marca la
 * consulta como convertida. Repetirlo con la misma consulta no hace nada; una venta anulada o ya vinculada a otra consulta se rechaza.
 */
export async function linkSaleToInquiry(db: Db, saleId: string, inquiryId: string, actor: Actor, now = Date.now()): Promise<{ sale: SaleView; replayed: boolean }> {
  const replayed = await db.transaction(async (tx) => {
    await lockInquiry(tx, inquiryId);
    await lockKey(tx, `sale-void:${saleId}`);
    const [s] = await tx.select().from(sales).where(eq(sales.id, saleId));
    if (!s) throw new SaleError(404, "not_found", "La venta no existe.");
    const [existing] = await tx.select().from(inquirySales).where(eq(inquirySales.saleId, saleId));
    if (existing) {
      if (existing.inquiryId === inquiryId && existing.active) return true; // reintento: ya estaba vinculada a esta consulta
      throw new SaleError(409, "already_linked", existing.inquiryId === inquiryId ? "Esa venta ya estuvo vinculada a esta consulta y fue anulada." : `Esa venta ya está vinculada a la consulta ${existing.inquiryId}.`);
    }
    if (s.status !== "registrada") throw new SaleError(409, "voided", "Elegí una venta confirmada para vincularla a una consulta.");
    const inquiry = await assertConvertible(tx, inquiryId);
    if (inquiry.customerId && s.customerId && inquiry.customerId !== s.customerId) throw new SaleError(409, "order_rule", "La venta y la consulta pertenecen a clientes distintos.");
    if (inquiry.customerId && !s.customerId) await tx.update(sales).set({ customerId: inquiry.customerId }).where(eq(sales.id, s.id));
    if (s.customerId && !inquiry.customerId) await tx.update(inquiries).set({ customerId: s.customerId }).where(eq(inquiries.id, inquiryId));
    await attachSale(tx, { inquiry, saleId, kind: "vinculada", totalMinor: s.totalMinor, actor, now });
    return false;
  });
  return { sale: (await loadSale(db, saleId))!, replayed };
}

/* ---------- Entradas y ajustes de stock ---------- */

export const StockMoveSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("entrada"), productId: z.string().min(1).max(80), quantity: z.number({ error: "Escribí cuántas unidades entraron." }).int("La cantidad debe ser un número entero.").min(1, "Tiene que entrar al menos 1 unidad.").max(100000, "La cantidad es demasiado alta."), reason: z.string().trim().min(3, "Escribí el motivo (mínimo 3 caracteres).").max(200, "El motivo es demasiado largo (máximo 200)."), idempotencyKey: KEY }),
  z.object({ kind: z.literal("ajuste"), productId: z.string().min(1).max(80), newQuantity: z.number({ error: "Escribí la cantidad que hay realmente." }).int("La cantidad debe ser un número entero.").min(0, "El stock no puede ser negativo.").max(1_000_000, "La cantidad es demasiado alta."), reason: z.string().trim().min(3, "Escribí el motivo (mínimo 3 caracteres).").max(200, "El motivo es demasiado largo (máximo 200)."), idempotencyKey: KEY }),
]);
export type StockMoveInput = z.input<typeof StockMoveSchema>;

/**
 * Entrada de mercadería (suma) o ajuste a la cantidad realmente contada (fija el valor). Ambos exigen motivo y quedan en el historial con quién y cuándo.
 * La clave de idempotencia evita repetir el mismo movimiento por un doble clic: la marca vive en la razón del movimiento (`[op:<clave>]`) bajo el mismo candado.
 */
export async function moveStock(db: Db, body: unknown, actor: Actor, now = Date.now()): Promise<{ stockBefore: number | null; stockAfter: number; replayed: boolean }> {
  const r = StockMoveSchema.safeParse(body);
  if (!r.success) throw new SaleError(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return db.transaction((tx) => moveStockInTransaction(tx, r.data, actor, now));
}

/** La recepción usa la misma entrada de stock, en su propia transacción. */
export async function moveStockInTransaction(tx: Tx, input: StockMoveInput, actor: Actor, now: number, correctionDelta?: number, enableImportStock = false) {
  const p = productOf(input.productId);
  const mark = `[op:${input.idempotencyKey}]`;
  try {
    await lockKey(tx, `override:${p.id}`);
    const done = await tx.select().from(stockMovements).where(sql`${stockMovements.productId} = ${p.id} and position(${mark} in ${stockMovements.reason}) > 0`);
    if (done.length) return { stockBefore: done[0].stockBefore, stockAfter: done[0].stockAfter, replayed: true };
    const [row] = await tx.select().from(productOverrides).where(eq(productOverrides.productId, p.id));
    const stock = row ? row.stockQuantity : defaultStock(p);
    let after: number;
    if (input.kind === "entrada") {
      if (stock === null && !enableImportStock) throw new SaleError(409, "stock_pending", "El stock de este producto está pendiente: usá «Ajuste» para fijar la cantidad contada.");
      after = (stock ?? 0) + input.quantity;
    } else {
      after = correctionDelta === undefined ? input.newQuantity : (stock ?? 0) + correctionDelta;
      if (correctionDelta !== undefined && (stock === null || after < 0)) throw new SaleError(409, "stock_pending", "La corrección supera el stock contado. Revisá los movimientos antes de corregir.");
      if (stock === after) throw new SaleError(400, "invalid_input", "El stock ya es esa cantidad: no hay nada que ajustar.");
    }
    const label = input.kind === "entrada" ? "entrada" : "ajuste";
    const w = await writeStock(tx, p, row, after, actor, `${actor.email} (${label} de stock)`, now, (enableImportStock && input.kind === "entrada") || after > 0);
    await tx.insert(stockMovements).values({ productId: p.id, sku: p.sku, title: row?.title ?? p.title, kind: input.kind, delta: after - (stock ?? 0), stockBefore: stock, stockAfter: after, reason: `${input.reason} ${mark}`, saleId: null, userId: actor.id, userEmail: actor.email, createdAt: w.version });
    return { stockBefore: stock, stockAfter: after, replayed: false };
  } catch (e) {
    if (e instanceof AdminError) throw new SaleError(e.status, "invalid_input", e.message);
    throw e;
  }
}

/* ---------- Listados ---------- */

export async function listSales(db: Db, limit = 50, period?: AccountingPeriod, scheduled = false): Promise<SaleView[]> {
  const rows = await db.select().from(sales).where(scheduled
    ? eq(sales.status, "agendada")
    : and(sql`${sales.status} <> 'agendada'`, period ? accountingDateFilter(saleAccountingDay, period) : undefined))
    .orderBy(scheduled ? sales.scheduledFor : desc(period ? saleAccountingDay : sales.createdAt), desc(sales.createdAt), desc(sales.id))
    .limit(Math.min(limit, 500));
  if (!rows.length) return [];
  const ids = rows.map((s) => s.id);
  const [lines, origins] = await Promise.all([db.select().from(saleLines).where(inArray(saleLines.saleId, ids)).orderBy(saleLines.id), originsOf(db, ids)]);
  return rows.map((s) => ({ ...toView(s, lines.filter((l) => l.saleId === s.id)), inquiry: origins.find((o) => o.saleId === s.id)?.inquiry ?? null }));
}

export type MovementView = typeof stockMovements.$inferSelect;
/** El marcador interno de idempotencia `[op:…]` no se muestra. */
export const cleanReason = (r: string) => r.replace(/\s*\[op:[A-Za-z0-9_-]+\]$/, "");
function reservationVersion(s: typeof sales.$inferSelect, lines: Array<typeof saleLines.$inferSelect>) {
  return sha(JSON.stringify([s.id, s.scheduledFor, s.customerContact, s.note, lines.map(l => [l.id,l.quantity,l.unitPriceMinor,l.unitPriceUsdMinor,l.discountMinor,l.discountUsdMinor])]));
}

/** Solo reservas. Comparte el bloqueo de confirmar/anular y mueve únicamente la diferencia. */
export async function editReservation(db: Db, id: string, body: unknown, actor: Actor) {
  const parsed = SaleInputSchema.pick({ items:true, scheduledFor:true, customerContact:true, note:true })
    .extend({ revision:z.string().length(64) }).strict().safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0].message);
  const v = parsed.data;
  return db.transaction(async tx => {
    await lockKey(tx, "sale-void:" + id);
    const [sale] = await tx.select().from(sales).where(eq(sales.id,id));
    if (!sale || sale.status !== "agendada" || sale.paymentMethod !== "pendiente") throw new SaleError(409,"order_rule","Solo podés editar una reserva pendiente.");
    const prior = await tx.select().from(saleLines).where(eq(saleLines.saleId,id)).orderBy(saleLines.id);
    if (reservationVersion(sale,prior) !== v.revision) throw new SaleError(409,"order_rule","La reserva cambió. Actualizá antes de volver a editar.");
    if ((await tx.select({id:salePayments.id}).from(salePayments).where(eq(salePayments.saleId,id)).limit(1)).length ||
        (await tx.select().from(inquirySales).where(and(eq(inquirySales.saleId,id),eq(inquirySales.active,true))).limit(1)).length)
      throw new SaleError(409,"order_rule","Esta reserva tiene cobros o un pedido vinculado. Revisá el registro original.");
    const rate = sale.totalUsdMinor == null ? undefined : sale.fxRate10k ?? undefined;
    if (sale.totalUsdMinor != null && !rate) throw new SaleError(409,"order_rule","Falta la cotización original.");
    if (!v.scheduledFor && !sale.stockFromImport) throw new SaleError(400,"invalid_input","Elegí la fecha de entrega.");
    const input = parse({items:v.items, scheduledFor:v.scheduledFor ?? new Date().toISOString().slice(0,10), paymentMethod:"pendiente", usdRate10k:rate, idempotencyKey:"reserva-edicion-interna"});
    const {items,totalMinor,totalUsdMinor} = saleAmountsInPesos(input.items,rate);
    const old = new Map(prior.map(l=>[l.productId,l]));
    if (old.size !== prior.length) throw new SaleError(409,"order_rule","La reserva tiene varias partidas del mismo producto. Revisá sus asignaciones.");
    const next = new Map(items.map(l=>[l.productId,l]));
    const ids = [...new Set([...old.keys(),...next.keys()])].sort((a,b)=>a.localeCompare(b));
    const now = Date.now();
    if (!sale.stockFromImport) for (const key of ids) await lockKey(tx,"override:"+key);
    await tx.execute(sql`select set_config('vas.reserva', ${id}, true)`);
    const products = sale.stockFromImport ? null : await productsOf(tx,ids);
    for (const key of ids) {
      const before = old.get(key), after = next.get(key);
      const delta = (before?.quantity ?? 0) - (after?.quantity ?? 0);
      if (sale.stockFromImport && delta !== 0) throw new SaleError(409,"order_rule","Las cantidades en camino se gestionan desde la compra vinculada.");
      const p = products?.get(key);
      if (p && delta) {
        const [row] = await tx.select().from(productOverrides).where(eq(productOverrides.productId,key));
        const stock = row ? row.stockQuantity : defaultStock(p);
        if (stock == null || stock+delta < 0 || (isSingleProductId(key) && stock+delta > 1))
          throw new SaleError(409,"insufficient_stock","Revisá el stock de "+p.title+". Disponible: "+(stock ?? "pendiente")+".");
        const reason = "Edición de reserva " + id;
        const w = await writeStock(tx,p,row,stock+delta,actor,actor.email+" ("+reason+")",now);
        await tx.insert(stockMovements).values({productId:key,sku:p.sku,title:row?.title ?? p.title,kind:delta>0?"anulacion":"venta",delta,stockBefore:stock,stockAfter:stock+delta,reason,saleId:id,userId:actor.id,userEmail:actor.email,createdAt:w.version});
      }
      if (!after && before) await tx.delete(saleLines).where(eq(saleLines.id,before.id));
      if (after) {
        const fields = {...after, discountKind:after.discountMinor ? "manual" : null};
        if (before) await tx.update(saleLines).set(fields).where(eq(saleLines.id,before.id));
        else if (p) await tx.insert(saleLines).values({...fields,saleId:id,sku:p.sku,title:p.title,language:p.language,packSize:p.packSize ?? null,baseCurrency:rate?"USD":"ARS"});
      }
    }
    await tx.update(sales).set({totalMinor,totalUsdMinor, scheduledFor:v.scheduledFor ?? null, note:v.note ?? null,customerContact:v.customerContact || null}).where(eq(sales.id,id));
    return { id, totalMinor, totalUsdMinor };
  });
}

export async function soldUnits(db: Db, period: AccountingPeriod) {
  const units = sql<number>`sum(${saleLines.quantity})`.mapWith(Number);
  return db.select({productId:saleLines.productId, sku:sql<string>`max(${saleLines.sku})`, title:sql<string>`max(${saleLines.title})`, units,
    selected:sql<number>`sum(case when ${accountingDateFilter(saleAccountingDay,period) ?? sql`true`} then ${saleLines.quantity} else 0 end)`.mapWith(Number)})
    .from(saleLines).innerJoin(sales,eq(sales.id,saleLines.saleId))
    .where(eq(sales.status,"registrada")).groupBy(saleLines.productId).orderBy(desc(units),saleLines.productId);
}

export async function listMovements(db: Db, opts: { productId?: string; kind?: string; limit?: number } = {}): Promise<MovementView[]> {
  const conds = [opts.productId ? eq(stockMovements.productId, opts.productId) : undefined, opts.kind ? eq(stockMovements.kind, opts.kind) : undefined].filter((c): c is NonNullable<typeof c> => Boolean(c));
  const q = db.select().from(stockMovements);
  const filtered = conds.length ? q.where(conds.length === 1 ? conds[0] : sql.join(conds, sql` and `)) : q;
  return filtered.orderBy(desc(stockMovements.createdAt), desc(stockMovements.id)).limit(Math.min(opts.limit ?? 100, 1000));
}
