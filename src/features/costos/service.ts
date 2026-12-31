import { freezeDispatchSizes, loadSizes, sizeOf, type SizeMap } from "./product-size";
import { isSamurai } from "./samurai";
import { taobaoFee } from "@/lib/taobao-fee";
import { purchaseNames, savePurchaseName } from "@/features/importaciones/purchase-names";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import {
  singleUnits, customerCreditEntries, saleCollectionPlans, salePayments, orderLosses, appliedCosts, costExpenses, costExpenseShares, costPurchaseItems, costPurchases, importAllocations, importParcels, importPurchaseSuggestions, importReservations, importTransitParcels, inquiries, inquiryLines, inquirySales, orderPayments, orderRefunds, orderTracks, saleCommissions, saleLines, sales, shipments, wholesaleOrderCosts,
} from "@/db/schema";
import { catalog } from "@/content/catalog";
import { existingInternalIds, isInternalProduct } from "@/features/importaciones/internal-articles";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError, type SaleErrorCode } from "@/features/sales/errors";
import { RATE_SCALE } from "@/features/fx/convert";
import { MAX_QUOTE_RATE, MIN_QUOTE_RATE } from "@/lib/taobao-quote";
import { accountingDateFilter, accountingDay, saleAccountingDay, type AccountingChannel, type AccountingPeriod } from "@/features/contabilidad/period";
import { wholesaleResult } from "@/features/pedidos/mayorista-costos";
import { listProductCosts } from "./product-costs";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { effectiveCostsFor } from "@/features/importaciones/order-assignments";

/**
 * Costos PRIVADOS (solo panel). Nada de este módulo se importa desde páginas públicas ni rutas de clientes.
 *
 * Método (visible y verificable):
 *  - costo de un artículo = precio original × cantidad × cotización usada (BigInt, redondeo al centavo) + su parte de los gastos compartidos;
 *  - cada gasto compartido (envío, impuestos, otros) tiene una REGLA de reparto elegida por el dueño: por unidades, por valor o manual (debe sumar el gasto);
 *    se reparte en centavos exactos (método del mayor resto, desempate por orden del artículo) y el reparto queda guardado fila por fila; nunca hay un reparto silencioso;
 *  - al confirmar la compra los costos se congelan;
 *  - el costo que se aplica a una venta es el PROMEDIO de las compras confirmadas al momento de la venta (costo promedio ponderado) y se guarda en la propia venta:
 *    una reposición o un cambio de cotización posterior no modifica la ganancia ya calculada;
 *  - si no hay compras confirmadas, se usa el costo de referencia del producto cuando puede expresarse en ARS.
 */
const fail = (status: number, code: SaleErrorCode, message: string, details?: unknown): never => { throw new SaleError(status, code, message, details); };
function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) return fail(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}
const KEY = z.string().min(16, "Falta la clave de la operación.").max(64).regex(/^[A-Za-z0-9_-]+$/, "La clave de la operación no es válida.");
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** División entera redondeada (mitades hacia arriba) con BigInt. */
export const divRound = (num: bigint, den: bigint): number => Number((num * 2n + den) / (den * 2n));

/** Reparte `total` (centavos) entre `weights` en proporción, con el método del mayor resto: la suma es EXACTA y el resultado es determinista. */
export function allocateProportional(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const exact = weights.map(BigInt);
  const sum = exact.reduce((a, b) => a + b, 0n);
  if (sum <= 0n) return fail(400, "invalid_input", "No hay base para repartir el gasto (cantidades o valores en cero).");
  const weighted = exact.map((w) => BigInt(total) * w);
  const base = weighted.map((w) => Number(w / sum));
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = weighted.map((w, i) => ({ i, frac: w % sum })).sort((a, b) => a.frac === b.frac ? a.i - b.i : a.frac > b.frac ? -1 : 1);
  for (const o of order) { if (rest <= 0) break; base[o.i] += 1; rest--; }
  return base;
}

export const CURRENCIES = ["RMB", "JPY", "USD", "ARS"] as const;
/** Monedas que se compran con referencia «unidades por USD» (yuan y yen). */
export const usesUsdCross = (currency: string) => currency === "RMB" || currency === "JPY";
const PRICE_ORIG = z.number({ error: "Escribí el precio unitario." }).int("El precio debe estar en centavos enteros.").min(1, "El precio debe ser mayor que cero.").max(1_000_000_000_00);

export const PurchaseSchema = z.object({
  ownStock: z.boolean().optional(),
  purchaseName: z.string().trim().max(90).optional(),
  supplier: z.string().trim().min(2, "Escribí el proveedor.").max(80),
  reference: z.string().trim().max(120).nullish().transform((v) => v || null),
  purchasedAt: z.number().int().positive().max(4_102_444_800_000),
  currency: z.enum(CURRENCIES, { error: "Elegí la moneda del precio original." }),
  /** Pesos por unidad de la moneda × 10.000 (obligatorio si no es ARS). */
  rateToArs10k: z.number().int().min(1).max(1_000_000 * RATE_SCALE).nullish().transform((v) => v ?? null),
  rateNote: z.string().trim().max(200).nullish().transform((v) => (v ? v : null)),
  /** Unidades de la moneda original por USD × 10.000 (yuan o yen). */
  rmbPerUsd10k: z.number().int().min(MIN_QUOTE_RATE).max(1_000 * RATE_SCALE).nullish(),
  usdToArs10k: z.number().int().min(1).max(1_000_000 * RATE_SCALE).nullish(),
  taobaoBps: z.number().int().min(1).max(10000).nullish(),
  feeConfirmed: z.boolean().optional(),
  paidUsdMinor: z.number().int().positive().max(1_000_000_000_00).nullish(),
  note: z.string().trim().max(500).nullish().transform((v) => (v ? v : null)),
  items: z.array(z.object({ productId: z.string().min(1).max(80), quantity: z.number().int().min(1, "La cantidad mínima es 1.").max(1_000_000), unitPriceOriginalMinor: PRICE_ORIG })).min(1, "Agregá al menos un producto.").max(100),
  expenses: z.array(z.object({
    kind: z.enum(["envio", "impuestos", "otros"], { error: "Elegí el tipo de gasto." }),
    description: z.string().trim().max(120).nullish().transform((v) => (v ? v : null)),
    /** Moneda en que se escribió el importe: pesos, dólares o la moneda de la compra. El servidor lo pasa a pesos con las cotizaciones de la compra. */
    currency: z.enum(CURRENCIES).default("ARS"),
    /** Importe en la moneda del gasto (centavos de esa moneda). */
    amountMinor: z.number().int().min(0).max(1_000_000_000_00).nullable(),
    certainty: z.enum(["pendiente", "estimado", "definitivo"]).default("definitivo"),
    allocation: z.enum(["unidades", "valor", "manual"], { error: "Elegí la regla de reparto del gasto." }).optional(),
    /** Solo manual: centavos por posición de artículo (0-based). */
    manual: z.record(z.string(), z.number().int().min(0)).nullish().transform((v) => v ?? null),
  }).transform(e=>({...e, allocation:e.allocation ?? (e.kind==="impuestos"?"valor" as const:"unidades" as const)}))).max(20).default([]),
  /** Lista de compra: para qué líneas de pedido se pensó cada producto. Es una sugerencia que se revisa en el pedido; no asigna unidades. */
  suggestions: z.array(z.object({ productId: z.string().min(1).max(80), orderLineId: z.number().int().positive(), quantity: z.number().int().min(1).max(1_000_000) })).max(300).default([]),
  idempotencyKey: KEY,
}).refine((v) => v.currency === "ARS" || v.rateToArs10k !== null, { message: "Cargá la cotización usada para convertir a pesos.", path: ["rateToArs10k"] })
  .refine((v) => v.rmbPerUsd10k == null || (v.currency === "RMB" ? v.rmbPerUsd10k <= MAX_QUOTE_RATE : v.currency !== "JPY" || v.rmbPerUsd10k >= 50 * RATE_SCALE), { message: "Revisá la cotización contra el dólar.", path: ["rmbPerUsd10k"] });

export type PurchaseInput = z.input<typeof PurchaseSchema>;
const purchaseId = (key: string) => `CO-${sha(key).slice(0, 10).toUpperCase()}`;
/** Id de la compra que crea una clave de operación (las importaciones lo usan para reconocer lo que ya importaron). */
export const purchaseIdForKey = purchaseId;

/** Crea o edita el mismo borrador que usa Costos. Las líneas conservan su identidad una vez asignadas. */
export async function createPurchase(db: Db, body: unknown, actor: Actor, now = Date.now(), options: { managedImport?: boolean; editId?: string } = {}): Promise<{ id: string; replayed: boolean }> {
  const v = parseOr400(PurchaseSchema, body);
  // Cada renglón tiene que ser un producto del catálogo o un artículo interno existente. Se indica el renglón exacto para marcarlo en el formulario.
  const internalIds = await existingInternalIds(db, v.items.map((i) => i.productId));
  const unknownRows = v.items.flatMap((i, row) => catalog.products.some((p) => p.id === i.productId) || internalIds.has(i.productId) ? [] : [row]);
  if (unknownRows.length) return fail(400, "invalid_input", `${unknownRows.length === 1 ? `El renglón ${unknownRows[0] + 1} tiene` : `Los renglones ${unknownRows.map((r) => r + 1).join(", ")} tienen`} un producto que no está en el catálogo. Elegí uno existente o creá un artículo interno.`, { rows: unknownRows });
  const base = v.items.map((i) => itemBaseCostMinor(v, i.unitPriceOriginalMinor, i.quantity));
  const exchange = { rmbPerUsd10k: usesUsdCross(v.currency) ? v.rmbPerUsd10k ?? null : null,
    usdToArs10k: v.currency === "USD" ? v.rateToArs10k : v.usdToArs10k ?? null };
  const paidUsdMinor = options.managedImport ? v.paidUsdMinor ?? null : null;
  const expenses: Array<Omit<(typeof v.expenses)[number], "kind"> & { kind: string; originalMinor?: number | null; manualOriginal?: Record<string, number> | null }> = [];
  // Cada gasto se escribe en su moneda y se reparte en pesos. Moneda de la compra → su cotización; dólares → la cotización del dólar de la compra.
  const rateFor = (currency: string) => currency === "ARS" ? RATE_SCALE : currency === v.currency ? v.rateToArs10k : currency === "USD" ? exchange.usdToArs10k : null;
  for (const e of v.expenses) {
    if (e.manual && Object.values(e.manual).reduce((a, b) => a + b, 0) !== (e.amountMinor ?? 0) && e.amountMinor !== null && e.allocation === "manual") {
      return fail(400, "invalid_input", "El reparto manual debe sumar el importe del gasto.");
    }
    if (e.currency === "ARS" || e.amountMinor === null) { expenses.push({ ...e, originalMinor: e.amountMinor, manualOriginal: null }); continue; }
    const rate = rateFor(e.currency);
    if (!rate) return fail(400, "invalid_input", e.currency === "USD" ? "Para un gasto en dólares cargá la cotización del dólar (pesos por USD) de la compra." : `Un gasto en ${e.currency} necesita que la compra esté en ${e.currency}. Pasalo a pesos o a dólares.`);
    const pesos = divRound(BigInt(e.amountMinor) * BigInt(rate), BigInt(RATE_SCALE));
    let manual = e.manual;
    if (e.allocation === "manual" && e.manual) {
      const keys = Object.keys(e.manual);
      const values = keys.map((k) => e.manual![k]);
      const split = values.some((x) => x > 0) ? allocateProportional(pesos, values) : values.map(() => 0);
      manual = Object.fromEntries(keys.map((k, i) => [k, split[i]]));
    }
    expenses.push({ ...e, amountMinor: pesos, manual, originalMinor: e.amountMinor, manualOriginal: e.allocation === "manual" ? e.manual : null });
  }
  // Comisión de Taobao: UNA sola fila (se borra y se vuelve a calcular en cada edición), sobre la mercadería neta (los precios ya llevan los descuentos),
  // repartida por valor. No convive con el total pagado en USD (esa diferencia ya es la comisión real) ni con un cargo de la plataforma leído de la captura.
  if (v.taobaoBps) {
    if (!options.managedImport || v.currency !== "RMB" || paidUsdMinor !== null)
      return fail(400, "invalid_input", "Usá solo una comisión de Taobao en compras en RMB, sin total pagado en USD.");
    if (v.expenses.some(e => e.kind === "otros" && /taobao|comisi[oó]n de la plataforma/i.test(e.description ?? "")))
      return fail(400, "invalid_input", "La comisión ya está cargada como gasto de la compra: desactivá «Aplicar comisión de Taobao» para no contarla dos veces.");
    const original = v.items.reduce((s,i) => s + BigInt(i.quantity) * BigInt(i.unitPriceOriginalMinor), 0n);
    if (original > BigInt(Number.MAX_SAFE_INTEGER)) return fail(400, "invalid_input", "Revisá el total de la compra.");
    const fee = taobaoFee(Number(original), v.taobaoBps);
    const pesos = divRound(BigInt(fee) * BigInt(v.rateToArs10k!), BigInt(RATE_SCALE));
    if (fee > 0) expenses.push({kind:"comisiones_compra", description: `Taobao · ${v.taobaoBps / 100}%`, amountMinor:pesos,
      currency:"RMB", originalMinor:fee, allocation:"valor", certainty:v.feeConfirmed ? "definitivo" : "estimado", manual:null});
  }
  if (paidUsdMinor !== null) {
    const { rmbPerUsd10k, usdToArs10k } = exchange;
    if (!usdToArs10k || (usesUsdCross(v.currency) && !rmbPerUsd10k)) {
      return fail(400, "invalid_input", "Completá las cotizaciones para calcular la diferencia en USD.");
    }
    const original = v.items.reduce((sum, i) => sum + BigInt(i.unitPriceOriginalMinor) * BigInt(i.quantity), 0n);
    const productRate = usesUsdCross(v.currency) ? rmbPerUsd10k! : usdToArs10k;
    const productUsd = v.currency === "USD" ? Number(original) : divRound(original * BigInt(RATE_SCALE), BigInt(productRate));
    if (paidUsdMinor < productUsd) return fail(400, "invalid_input", "El total pagado es menor que la mercadería en USD. Revisá los precios y la cotización aplicada.");
    const commission = divRound(BigInt(paidUsdMinor - productUsd) * BigInt(usdToArs10k), BigInt(RATE_SCALE));
    if (commission > 0) expenses.push({ kind: "comisiones_compra", description: "Diferencia entre mercadería y total pagado", amountMinor: commission, currency: "ARS", allocation: "valor", certainty: "definitivo", manual: null });
  }
  const total = base.reduce((a, b) => a + b, 0) + expenses.reduce((a, e) => a + (e.amountMinor ?? 0), 0);
  if (!Number.isSafeInteger(total)) return fail(400, "invalid_input", "El costo convertido supera el importe admitido.");
  for (const e of expenses) {
    if ((e.amountMinor === null) !== (e.certainty === "pendiente")) return fail(400, "invalid_input", "Dejá sin importe los gastos pendientes y cargá un importe para los demás.");
    if (e.allocation === "valor" && e.amountMinor && !base.some((x) => x > 0)) return fail(400, "invalid_input", "La mercadería convertida no tiene valor para repartir ese gasto.");
    if (e.allocation === "manual" && e.amountMinor !== null) {
      const m = e.manual ?? {};
      if (Object.keys(m).some((k) => !/^(0|[1-9][0-9]*)$/.test(k) || Number(k) >= v.items.length)) return fail(400, "invalid_input", "El reparto manual apunta a un artículo que no existe.");
      if (Object.values(m).reduce((a, b) => a + b, 0) !== e.amountMinor) return fail(400, "invalid_input", "El reparto manual debe sumar el importe del gasto.");
    }
  }
  const id = options.editId ?? purchaseId(v.idempotencyKey);
  const fields = { supplier: v.supplier, reference: v.reference, purchasedAt: v.purchasedAt, currency: v.currency, rateToArs10k: v.currency === "ARS" ? null : v.rateToArs10k, rateNote: v.rateNote, note: v.note, ...exchange, paidUsdMinor };
  return db.transaction(async (tx) => {
    await lockKey(tx, `cost-purchase:${id}`);
    const [again] = await tx.select().from(costPurchases).where(eq(costPurchases.id, id));
    if (options.editId) {
      if (!again) return fail(404, "not_found", "La compra no existe.");
      if (again.status !== "borrador") return fail(409, "order_rule", "El costo de esta compra ya se cerró.");
      const positions = await reconcilePurchaseItems(tx, id, v.items);
      for (const e of expenses) {
        if (e.manual) e.manual = Object.fromEntries(Object.entries(e.manual).map(([k, minor]) => [String(positions[Number(k)]), minor]));
        if (e.manualOriginal) e.manualOriginal = Object.fromEntries(Object.entries(e.manualOriginal).map(([k, minor]) => [String(positions[Number(k)]), minor]));
      }
      await tx.update(costPurchases).set({ ...fields, managedImport: again.managedImport || Boolean(options.managedImport) }).where(eq(costPurchases.id, id));
      await tx.delete(costExpenses).where(eq(costExpenses.purchaseId, id));
    } else {
      if (again) return { id, replayed: true };
      await tx.insert(costPurchases).values({ id, ...fields, managedImport: options.managedImport ?? false, createdAt: now, createdByEmail: actor.email });
      if (v.purchaseName) await savePurchaseName(tx, id, v.purchaseName, actor.email);
      const created = await tx.insert(costPurchaseItems).values(v.items.map((i) => ({ purchaseId: id, ...i }))).returning({ id: costPurchaseItems.id, productId: costPurchaseItems.productId, quantity: costPurchaseItems.quantity });
      if (v.ownStock) {
        if (!options.managedImport || v.suggestions.length) return fail(400, "invalid_input", "Para una compra mixta asigná el stock desde el detalle.");
        const own = created.filter((i) => !isInternalProduct(i.productId));
        if (!own.length) return fail(400, "invalid_input", "Elegí productos del catálogo para stock propio.");
        await tx.insert(importAllocations).values(own.map((i) => ({ itemId: i.id, destination: "reventa", quantity: i.quantity, visibility: "proximamente" })));
      }
      if (v.suggestions.length) await saveSuggestions(tx, id, created, v.suggestions, now);
    }
    if (expenses.length) await tx.insert(costExpenses).values(expenses.map((e) => ({
      purchaseId: id, kind: e.kind, description: e.description, amountMinor: e.amountMinor, certainty: e.certainty,
      allocation: e.allocation, manualJson: e.allocation === "manual" ? JSON.stringify(e.manual ?? {}) : null,
      currency: e.currency ?? "ARS", amountOriginalMinor: e.originalMinor ?? e.amountMinor, manualOriginalJson: e.manualOriginal ? JSON.stringify(e.manualOriginal) : null,
    })));
    return { id, replayed: false };
  });
}

type PurchaseItemInput = { productId: string; quantity: number; unitPriceOriginalMinor: number };
const productTitle = (productId: string) => catalog.products.find((p) => p.id === productId)?.title ?? productId;

/**
 * Unidades de un renglón que ya no se pueden quitar de la compra: las apartadas para pedidos, ventas o uso personal, y las de reventa que ya están en un despacho
 * (viajando, recibidas o revisadas). Las de reventa sin despachar sí se pueden quitar.
 */
export async function purchaseItemCommitments(q: Db | Tx, itemIds: number[]) {
  const out = new Map<number, { committed: number; detail: string[]; allocations: (typeof importAllocations.$inferSelect)[]; shippedBy: (allocationId: number) => number }>();
  if (!itemIds.length) return out;
  const allocations = await q.select().from(importAllocations).where(inArray(importAllocations.itemId, itemIds)).orderBy(importAllocations.id);
  const parcels = allocations.length ? await q.select({ parcel: importParcels, shipment: shipments }).from(importParcels)
    .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId)).where(inArray(importParcels.allocationId, allocations.map((a) => a.id))) : [];
  const transit = await q.select().from(importTransitParcels).where(inArray(importTransitParcels.itemId, itemIds));
  const orderLines = allocations.some((a) => a.orderLineId) ? await q.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId }).from(inquiryLines)
    .where(inArray(inquiryLines.id, allocations.flatMap((a) => a.orderLineId ? [a.orderLineId] : []))) : [];
  const saleRows = allocations.some((a) => a.saleLineId) ? await q.select({ id: saleLines.id, saleId: saleLines.saleId }).from(saleLines)
    .where(inArray(saleLines.id, allocations.flatMap((a) => a.saleLineId ? [a.saleLineId] : []))) : [];
  for (const itemId of itemIds) {
    const own = allocations.filter((a) => a.itemId === itemId);
    const shippedBy = (allocationId: number) => parcels.filter(({ parcel }) => parcel.allocationId === allocationId).reduce((n, { parcel }) => n + parcel.quantity, 0);
    let committed = 0;
    const detail: string[] = [];
    for (const a of own) {
      if (a.destination === "reventa") {
        for (const { parcel, shipment } of parcels.filter(({ parcel }) => parcel.allocationId === a.id && parcel.quantity > 0)) {
          committed += parcel.quantity;
          const reviewed = parcel.accepted + parcel.missing + parcel.damaged;
          detail.push(`${parcel.quantity} de stock propio en el despacho «${shipment.label}»${reviewed ? ` (${reviewed} ya recibidas o revisadas)` : ""}`);
        }
        continue;
      }
      committed += a.quantity;
      const order = orderLines.find((l) => l.id === a.orderLineId);
      const sale = saleRows.find((l) => l.id === a.saleLineId);
      detail.push(`${a.quantity} ${order ? `asignadas al pedido ${order.inquiryId}` : sale ? `apartadas para la venta ${sale.saleId}` : "para uso personal"}`);
    }
    // Unidades que viajan o esperan en Miami: ya salieron del proveedor, no se pueden quitar de la compra.
    const legs = transit.filter((t) => t.itemId === itemId);
    const inMiamiRoute = legs.reduce((n, t) => n + t.quantity - t.forwarded, 0);
    const finalShipped = own.reduce((n, a) => n + shippedBy(a.id), 0);
    if (inMiamiRoute > 0) {
      detail.push(`${inMiamiRoute} en el tramo a Miami`);
      committed = Math.max(committed, finalShipped + inMiamiRoute);
    }
    out.set(itemId, { committed, detail, allocations: own, shippedBy });
  }
  return out;
}

/**
 * Aplica los renglones editados conservando la identidad de los que ya existían (y con ellos sus asignaciones, despachos, recepciones y sugerencias).
 * Subir la cantidad deja las unidades nuevas libres para asignar o despachar. Bajarla se permite mientras cubra lo comprometido; se recorta primero la reventa sin despachar.
 * Devuelve, para cada posición del formulario, su posición final en la compra (ordenada por renglón), para reubicar los repartos manuales.
 */
async function reconcilePurchaseItems(tx: Tx, purchaseId: string, input: PurchaseItemInput[]): Promise<number[]> {
  const existing = await tx.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, purchaseId)).orderBy(costPurchaseItems.id);
  const matched: (typeof existing[number] | null)[] = input.map(() => null);
  const used = new Set<number>();
  input.forEach((it, k) => { const e = existing[k]; if (e && e.productId === it.productId) { matched[k] = e; used.add(e.id); } });
  input.forEach((it, k) => {
    if (matched[k]) return;
    const e = existing.find((x) => !used.has(x.id) && x.productId === it.productId);
    if (e) { matched[k] = e; used.add(e.id); }
  });
  const removed = existing.filter((e) => !used.has(e.id));
  const commitments = await purchaseItemCommitments(tx, existing.map((e) => e.id));
  const problems: string[] = [];
  for (const e of removed) {
    const c = commitments.get(e.id)!;
    if (c.allocations.length) problems.push(`«${productTitle(e.productId)}» no se puede quitar: ${c.committed ? `tiene ${c.committed} unidades comprometidas (${c.detail.join("; ")})` : "tiene unidades con destino asignado"}.`);
  }
  input.forEach((it, k) => {
    const e = matched[k];
    if (!e) return;
    const c = commitments.get(e.id)!;
    if (it.quantity < c.committed) problems.push(`«${productTitle(e.productId)}»: escribiste ${it.quantity}, pero hay ${c.committed} unidades comprometidas (${c.detail.join("; ")}). El mínimo es ${c.committed}.`);
  });
  if (problems.length) return fail(409, "order_rule", problems.join(" "), problems);
  for (const e of removed) await tx.delete(costPurchaseItems).where(eq(costPurchaseItems.id, e.id));
  const ids: number[] = [];
  for (const [k, it] of input.entries()) {
    const e = matched[k];
    if (!e) {
      const [row] = await tx.insert(costPurchaseItems).values({ purchaseId, ...it }).returning({ id: costPurchaseItems.id });
      ids.push(row.id);
      continue;
    }
    ids.push(e.id);
    await tx.update(costPurchaseItems).set({ quantity: it.quantity, unitPriceOriginalMinor: it.unitPriceOriginalMinor }).where(eq(costPurchaseItems.id, e.id));
    const c = commitments.get(e.id)!;
    let excess = c.allocations.reduce((n, a) => n + a.quantity, 0) - it.quantity;
    for (const a of [...c.allocations].filter((a) => a.destination === "reventa").sort((x, y) => y.id - x.id)) {
      if (excess <= 0) break;
      const cut = Math.min(excess, a.quantity - c.shippedBy(a.id));
      if (cut <= 0) continue;
      if (cut === a.quantity) await tx.delete(importAllocations).where(eq(importAllocations.id, a.id));
      else await tx.update(importAllocations).set({ quantity: a.quantity - cut }).where(eq(importAllocations.id, a.id));
      excess -= cut;
    }
    // Una sugerencia de la lista nunca supera lo comprado.
    const suggestions = await tx.select().from(importPurchaseSuggestions).where(and(eq(importPurchaseSuggestions.itemId, e.id), eq(importPurchaseSuggestions.status, "pendiente"))).orderBy(desc(importPurchaseSuggestions.id));
    let over = suggestions.reduce((n, x) => n + x.quantity, 0) - it.quantity;
    for (const x of suggestions) {
      if (over <= 0) break;
      const cut = Math.min(over, x.quantity);
      if (cut === x.quantity) await tx.delete(importPurchaseSuggestions).where(eq(importPurchaseSuggestions.id, x.id));
      else await tx.update(importPurchaseSuggestions).set({ quantity: x.quantity - cut }).where(eq(importPurchaseSuggestions.id, x.id));
      over -= cut;
    }
  }
  const sorted = [...ids].sort((a, b) => a - b);
  return ids.map((itemId) => sorted.indexOf(itemId));
}

/** Guarda las sugerencias de la lista de compra contra el primer renglón de cada producto, sin superar lo comprado. Solo líneas de pedidos vigentes del mismo producto. */
async function saveSuggestions(tx: Tx, purchaseId: string, items: { id: number; productId: string; quantity: number }[], suggestions: { productId: string; orderLineId: number; quantity: number }[], now: number) {
  const lines = await tx.select({ line: inquiryLines, cancelledAt: orderTracks.cancelledAt }).from(inquiryLines)
    .innerJoin(orderTracks, eq(orderTracks.inquiryId, inquiryLines.inquiryId)).where(inArray(inquiryLines.id, suggestions.map((x) => x.orderLineId)));
  const room = new Map(items.map((i) => [i.id, i.quantity]));
  for (const x of suggestions) {
    const line = lines.find((l) => l.line.id === x.orderLineId);
    if (!line || line.cancelledAt !== null || line.line.productId !== x.productId) return fail(409, "order_rule", "La lista incluye un pedido cancelado o un producto que no coincide. Volvé a armar la lista.");
    const item = items.find((i) => i.productId === x.productId);
    if (!item) continue;
    const quantity = Math.min(x.quantity, room.get(item.id) ?? 0);
    if (quantity <= 0) continue;
    room.set(item.id, (room.get(item.id) ?? 0) - quantity);
    await tx.insert(importPurchaseSuggestions).values({ purchaseId, itemId: item.id, orderLineId: x.orderLineId, quantity, createdAt: now }).onConflictDoNothing();
  }
}

/** Costo de un artículo en pesos SIN gastos: precio original × cantidad × cotización (exacto, BigInt). */
export function itemBaseCostMinor(p: { currency: string; rateToArs10k: number | null }, unitPriceOriginalMinor: number, quantity: number): number {
  if (p.currency === "ARS") return unitPriceOriginalMinor * quantity;
  return divRound(BigInt(unitPriceOriginalMinor) * BigInt(quantity) * BigInt(p.rateToArs10k ?? 0), BigInt(RATE_SCALE));
}

/** «unidades» en un gasto de envío reparte por TAMAÑO (cantidad × tamaño del producto); en los demás gastos sigue siendo por unidades. */
export function expenseShares(items: { quantity: number; productId: string }[], base: number[], expense: {
  kind: string; allocation: string; amountMinor: number | null; manualJson: string | null;
}, sizes?: SizeMap): number[] {
  if (expense.amountMinor === null || expense.amountMinor === 0) return items.map(() => 0);
  if (expense.allocation === "manual") {
    const manual = JSON.parse(expense.manualJson ?? "{}") as Record<string, number>;
    return items.map((_, k) => manual[k] ?? 0);
  }
  return allocateProportional(expense.amountMinor, expense.allocation !== "unidades" ? base : items.map((i) => i.quantity * (expense.kind === "envio" ? sizeOf(i.productId, sizes) : 1)));
}

async function dispatchedCosts(tx: Tx, itemIds: number[], email: string, now: number, /** Compra a Samurai, con las unidades de cada renglón: la factura se suma a los despachos en vez de ser reemplazada. */ samurai: { purchaseId: string; units: Map<number, number> } | null = null) {
  const noKilo = (): never => fail(409, "order_rule", "Cargá el envío a Argentina en Despachos antes de cerrar los costos de esta compra a Samurai.");
  const itemIdsInPurchase = new Set(itemIds);
  const own = await tx.selectDistinct({ shipment: importParcels.shipmentId }).from(importParcels)
    .innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).where(inArray(importAllocations.itemId, itemIds));
  if (!own.length) return samurai ? noKilo() : null;
  const legs = await tx.selectDistinct({ shipment: importTransitParcels.shipmentId }).from(importTransitParcels).where(inArray(importTransitParcels.itemId, itemIds));
  // El cierre y el resultado del pedido usan exactamente los mismos centavos, incluso entre compras y monedas distintas.
  const { shipmentSplits } = await import("@/features/importaciones/order-assignments");
  const dispatchIds = [...new Set([...own, ...legs].map(r => r.shipment))].sort();
  // Leer el reparto bajo el mismo bloqueo que usa la edición de medidas.
  for (const id of dispatchIds) await lockKey(tx, "setting:dispatch_sizes:" + id);
  const splits = await shipmentSplits(tx, dispatchIds);
  if ([...splits.values()].some(s => s.invalidBasis))
    return fail(409, "stale", "Cambió el contenido del despacho. Revisá las medidas y la declaración antes de cerrar.");
  if (!samurai && !own.some(r => {
    const s = splits.get(r.shipment);
    return s && (s.freightMinor !== null || s.customsMinor !== null);
  })) return null;
  await freezeDispatchSizes(tx, splits.values(), email, now);
  const byItem = new Map<number, { quantity: number; amount: number }>();
  const pending = new Map<number, number>(), toUs = new Map<number, number>();
  const legRules = samurai && await (await import("./samurai-legs")).samuraiLegs(tx, splits.values());
  const legIsUs = Boolean(samurai && legRules?.legIsUs.has(samurai.purchaseId)), taxed = Boolean(samurai && legRules?.taxed.has(samurai.purchaseId));
  for (const s of splits.values()) {
    if (samurai) {
      if (s.status === "preparando") return fail(409, "order_rule", "Registrá la salida del despacho antes de cerrar la compra.");
      for (const row of s.rows) {
        if (row.itemId === null || !itemIdsInPurchase.has(row.itemId)) continue;
        const current = byItem.get(row.itemId) ?? { quantity: 0, amount: 0 }, missing = pending.get(row.itemId) ?? 0;
        if (s.leg === "miami") {
          const counts = row.freightMinor !== null && (legIsUs || legRules!.kilo.has(s.shipmentId));
          current.amount += (counts ? row.freightMinor! : 0) + (taxed ? 0 : row.customsMinor ?? 0);
          if (counts && legIsUs) toUs.set(row.itemId, (toUs.get(row.itemId) ?? 0) + row.quantity);
          else if (counts) pending.set(row.itemId, missing - row.quantity);
        } else {
          current.quantity += row.quantity;
          current.amount += (row.freightMinor ?? 0) + (row.customsMinor ?? 0);
          if (row.freightMinor === null) pending.set(row.itemId, missing + row.quantity);
        }
        byItem.set(row.itemId, current);
      }
      continue;
    }
    if (s.status === "preparando" || s.freightMinor === null || (s.leg !== "miami" && s.customsMinor === null))
      return fail(409, "order_rule", "Registrá el despacho y sus importes definitivos de envío y aduana antes de cerrar la compra.");
    for (const row of s.rows) {
      if (row.itemId === null || !itemIdsInPurchase.has(row.itemId)) continue;
      const current = byItem.get(row.itemId) ?? { quantity: 0, amount: 0 };
      if (s.leg !== "miami") current.quantity += row.quantity;
      current.amount += (row.freightMinor ?? 0) + (row.customsMinor ?? 0);
      byItem.set(row.itemId, current);
    }
  }
  if ([...pending.values()].some((n) => n > 0)) return noKilo();
  if (samurai && legIsUs && itemIds.some((id) => (toUs.get(id) ?? 0) < samurai.units.get(id)!)) return fail(409, "order_rule", "Falta el envío hasta Estados Unidos: cargalo en la compra o en su envío a Miami antes de cerrar.");
  return byItem;
}

/** Confirma la compra: calcula y congela el reparto de gastos, el costo total y el costo final por unidad. Idempotente (confirmar dos veces no recalcula). */
export async function confirmPurchase(db: Db, id: string, actor: Actor, now = Date.now()): Promise<{ changed: boolean }> {
  return db.transaction(async (tx) => {
    const sizes = await loadSizes(tx);
    await lockKey(tx, `cost-purchase:${id}`);
    const [p] = await tx.select().from(costPurchases).where(eq(costPurchases.id, id));
    if (!p) return fail(404, "not_found", "La compra no existe.");
    if (p.status === "confirmada") return { changed: false };
    const items = await tx.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
    const allExpenses = await tx.select().from(costExpenses).where(eq(costExpenses.purchaseId, id)).orderBy(costExpenses.id);
    const base = items.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
    const samurai = p.managedImport && isSamurai(p.supplier) ? { purchaseId: p.id, units: new Map(items.map((i) => [i.id, i.quantity])) } : null;
    const dispatched = p.managedImport ? await dispatchedCosts(tx, items.map((i) => i.id), actor.email, now, samurai) : null;
    if (dispatched && items.some((item) => dispatched.get(item.id)?.quantity !== item.quantity)) return fail(409, "order_rule", "Asigná todas las unidades a despachos antes de cerrar los costos.");
    const exps = dispatched && !samurai ? allExpenses.filter((expense) => expense.kind !== "envio" && expense.kind !== "impuestos") : allExpenses;
    if (exps.some((e) => e.certainty !== "definitivo")) return fail(409, "order_rule", "Completá los gastos pendientes y estimados antes de cerrar los costos.");
    if (p.managedImport && !dispatched && ["envio", "impuestos"].some((kind) => !exps.some((e) => e.kind === kind))) return fail(409, "order_rule", "Cargá envío y aduana en Despachos, aunque el importe sea cero.");
    const destinations = p.managedImport ? await tx.select().from(importAllocations).where(inArray(importAllocations.itemId, items.map((i) => i.id))) : [];
    if (p.managedImport && items.some((i) => destinations.filter((d) => d.itemId === i.id).reduce((n, d) => n + d.quantity, 0) !== i.quantity)) return fail(409, "order_rule", "Asigná todos los destinos antes de cerrar los costos.");
    const allocated = items.map((item) => dispatched?.get(item.id)?.amount ?? 0);
    for (const e of exps) {
      const shares = expenseShares(items, base, e, sizes);
      if (shares.reduce((a, b) => a + b, 0) !== e.amountMinor) return fail(409, "order_rule", "El reparto de un gasto no suma su importe.");
      for (let k = 0; k < items.length; k++) {
        allocated[k] += shares[k];
        await tx.insert(costExpenseShares).values({ expenseId: e.id, itemId: items[k].id, shareMinor: shares[k] });
      }
    }
    for (let k = 0; k < items.length; k++) {
      const total = base[k] + allocated[k];
      const i = items[k];
      const personal = destinations.filter((d) => d.itemId === i.id && d.destination === "personal").reduce((n, d) => n + d.quantity, 0);
      const commercialQuantity = i.quantity - personal;
      const commercialCostMinor = divRound(BigInt(total) * BigInt(commercialQuantity), BigInt(i.quantity));
      await tx.update(costPurchaseItems).set({ allocatedExpensesMinor: allocated[k], totalCostMinor: total,
        finalUnitCostMinor: divRound(BigInt(total), BigInt(i.quantity)), commercialQuantity, commercialCostMinor }).where(eq(costPurchaseItems.id, i.id));
    }
    await tx.update(costPurchases).set({ status: "confirmada", confirmedAt: now }).where(eq(costPurchases.id, id));
    // Completar únicamente ventas asignadas a esta compra. Nunca pisar el costo histórico.
    const linked = [...new Set(destinations.flatMap(d => d.saleLineId ? [d.saleLineId] : []))];
    if (linked.length) {
      const lines = await tx.select({id:saleLines.id,productId:saleLines.productId}).from(saleLines)
        .innerJoin(sales,eq(saleLines.saleId,sales.id)).where(and(inArray(saleLines.id,linked),eq(sales.status,"registrada")));
      const costs = await averageCosts(tx,lines.map(l=>l.productId));
      for (const l of lines) {
        const cost=costs.get(l.productId);
        if (cost !== undefined) await tx.insert(appliedCosts).values({refKind:"sale_line",refId:l.id,unitCostMinor:cost,basis:"promedio_compras",createdAt:now}).onConflictDoNothing();
      }
    }
    const soldSingles=await tx.selectDistinct({saleId:saleLines.saleId}).from(singleUnits)
      .innerJoin(saleLines,eq(singleUnits.productId,saleLines.productId)).where(eq(singleUnits.purchaseId,id));
    if (soldSingles.length) {
      const {snapshotSingleSaleCosts}=await import("@/features/singles/costos");
      for (const line of soldSingles) await snapshotSingleSaleCosts(tx,line.saleId,now);
    }
    return { changed: true };
  });
}

type Q = Db | Tx;

/** Costo promedio ponderado (centavos de ARS por unidad) de las compras CONFIRMADAS de un producto; null = «Costo pendiente». */
export async function averageCosts(q: Q, productIds: string[]): Promise<Map<string, number>> {
  if (!productIds.length) return new Map();
  const rows = await q.select({ productId: costPurchaseItems.productId, total: sql<string>`sum(coalesce(${costPurchaseItems.commercialCostMinor}, ${costPurchaseItems.totalCostMinor}))`, qty: sql<string>`sum(coalesce(${costPurchaseItems.commercialQuantity}, ${costPurchaseItems.quantity}))` })
    .from(costPurchaseItems).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId)).where(and(eq(costPurchases.status, "confirmada"), inArray(costPurchaseItems.productId, productIds))).groupBy(costPurchaseItems.productId);
  return new Map(rows.filter((r) => Number(r.qty) > 0).map((r) => [r.productId, divRound(BigInt(r.total), BigInt(r.qty))]));
}

/** Congela el costo de cada línea de una venta recién registrada (dentro de la misma transacción de la venta). Las líneas sin costo conocido quedan «pendiente». */
export async function snapshotSaleCosts(tx: Tx, saleId: string, now: number, rate10k: number | null): Promise<number> {
  const lines = await tx.select().from(saleLines).where(eq(saleLines.saleId, saleId));
  return freezeUnitCosts(tx, "sale_line", lines, now, rate10k);
}

/** Guarda el costo por unidad vigente (promedio de compras o, si no hay, el cargado a mano) de cada línea que todavía no lo tiene. Lo desconocido queda pendiente. */
export async function freezeUnitCosts(tx: Tx, refKind: "sale_line" | "order_line", lines: Array<{ id: number; productId: string }>, now: number, rate10k: number | null): Promise<number> {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const avg = await averageCosts(tx, ids);
  const reference = await listProductCosts(tx, ids.filter((id) => !avg.has(id)));
  let n = 0;
  for (const l of lines) {
    const average = avg.get(l.productId);
    const manual = reference.get(l.productId)?.cost;
    const c = average ?? (manual?.currency === "ARS" ? manual.amountMinor : manual && rate10k
      ? divRound(BigInt(manual.amountMinor) * BigInt(rate10k), BigInt(RATE_SCALE))
      : undefined);
    if (c === undefined) continue;
    const r = await tx.insert(appliedCosts).values({ refKind, refId: l.id, unitCostMinor: c, basis: average === undefined ? "referencia_producto" : "promedio_compras", createdAt: now }).onConflictDoNothing().returning({ id: appliedCosts.id });
    n += r.length;
  }
  return n;
}

export const ApplyCostSchema = z.object({
  refKind: z.enum(["sale_line", "order_line"]),
  refId: z.number().int().positive(),
  /** Si falta, se usa el costo promedio actual; si tampoco existe, se rechaza (no se asume cero). */
  unitCostMinor: z.number().int().min(1, "El costo debe ser mayor que cero.").max(1_000_000_000_00).optional(),
});

/** Completa el costo de una línea que quedó «pendiente» (venta anterior a las compras, o línea de un pedido). Una vez aplicado NO se modifica. */
export async function applyLineCost(db: Db, body: unknown, actor: Actor, now = Date.now()): Promise<{ unitCostMinor: number; basis: string; changed: boolean }> {
  const v = parseOr400(ApplyCostSchema, body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `applied-cost:${v.refKind}:${v.refId}`);
    const [have] = await tx.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, v.refKind), eq(appliedCosts.refId, v.refId)));
    if (have) return { unitCostMinor: have.unitCostMinor, basis: have.basis, changed: false };
    const productId = v.refKind === "sale_line" ? (await tx.select({ p: saleLines.productId }).from(saleLines).where(eq(saleLines.id, v.refId)))[0]?.p : (await tx.select({ p: inquiryLines.productId }).from(inquiryLines).where(eq(inquiryLines.id, v.refId)))[0]?.p;
    if (!productId) return fail(404, "not_found", "La línea no existe.");
    const avg = (await averageCosts(tx, [productId])).get(productId);
    const cost = v.unitCostMinor ?? avg;
    if (cost === undefined) return fail(409, "order_rule", "Costo pendiente: todavía no hay una compra confirmada de este producto. Cargá el costo a mano o registrá la compra.");
    await tx.insert(appliedCosts).values({ refKind: v.refKind, refId: v.refId, unitCostMinor: cost, basis: v.unitCostMinor !== undefined ? "manual" : "promedio_compras", createdAt: now, createdByEmail: actor.email });
    return { unitCostMinor: cost, basis: v.unitCostMinor !== undefined ? "manual" : "promedio_compras", changed: true };
  });
}

export const CommissionSchema = z.object({ saleId: z.string().min(1).max(40), amountMinor: z.number().int().min(1, "El importe debe ser mayor que cero.").max(1_000_000_000_00), note: z.string().trim().max(200).nullish().transform((v) => (v ? v : null)), idempotencyKey: KEY });
export async function addCommission(db: Db, body: unknown, actor: Actor, now = Date.now()): Promise<{ replayed: boolean }> {
  const v = parseOr400(CommissionSchema, body);
  const [s] = await db.select({ id: sales.id }).from(sales).where(eq(sales.id, v.saleId));
  if (!s) return fail(404, "not_found", "La venta no existe.");
  const rows = await db.insert(saleCommissions).values({ saleId: v.saleId, amountMinor: v.amountMinor, note: v.note, idempotencyKey: v.idempotencyKey, createdAt: now, createdByEmail: actor.email }).onConflictDoNothing({ target: saleCommissions.idempotencyKey }).returning({ id: saleCommissions.id });
  return { replayed: rows.length === 0 };
}

/* ---------- Informe de ganancia ---------- */

export type ProfitRow = {
  kind: "venta" | "pedido" | "perdida"; ref: string; at: number; day: string; label: string;
  channel: Exclude<AccountingChannel, "todos">;
  revenueMinor: number; grossMinor: number; discountMinor: number;
  costMinor: number | null; costPending: boolean; commissionMinor: number;
  collectedMinor: number | null; outstandingMinor: number; profitMinor: number | null;
  wholesale?: { reference: string; profitUsd: number | null; complete: boolean };
  /** Renglones vendidos: `priceMinor` reparte el importe entre ellos; `unitCostMinor` = costo guardado en la operación, si lo tiene. */
  parts: { productId: string; title: string; quantity: number; priceMinor: number; unitCostMinor: number | null }[];
  /** Costo de lo que se perdió en un paquete de este pedido: figura aparte, en su propia fila. */
  lostMinor: number;
};

export async function profitReport(db: Db, period: AccountingPeriod = {}, channel: AccountingChannel = "todos") {
  const orderDay = accountingDay(sql`${orderTracks.createdAt}`);
  const losses = await db.select().from(orderLosses).where(sql`${orderLosses.voidedAt} is null`);
  const lostCost = (id: string) => losses.filter((l) => l.inquiryId === id).reduce((n, l) => n + l.costArsMinor, 0);
  const lostSale = sql`exists (select 1 from ${inquirySales} join ${orderLosses} on ${orderLosses.inquiryId} = ${inquirySales.inquiryId} where ${inquirySales.saleId} = ${sales.id} and ${inquirySales.active} and ${orderLosses.fullOrder} and ${orderLosses.voidedAt} is null)`;
  const linkedToWholesale = sql`exists (
    select 1 from ${inquirySales}
    inner join ${orderTracks} on ${orderTracks.inquiryId} = ${inquirySales.inquiryId}
    where ${inquirySales.saleId} = ${sales.id} and ${inquirySales.active} and ${orderTracks.kind} = 'mayorista'
  )`;
  const linkedToDeletedWholesale = sql`exists (
    select 1 from ${inquirySales}
    inner join ${orderTracks} on ${orderTracks.inquiryId} = ${inquirySales.inquiryId}
    where ${inquirySales.saleId} = ${sales.id} and ${inquirySales.active} and ${orderTracks.kind} = 'mayorista'
    and ${recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`, true)}
  )`;
  const [saleRows, orders] = await Promise.all([
    db.select({ s: sales, day: sql<string>`${saleAccountingDay}::text` }).from(sales)
      .where(and(eq(sales.status, "registrada"), accountingDateFilter(saleAccountingDay, period), sql`not ${linkedToDeletedWholesale}`, sql`not ${lostSale}`,
        channel === "todos" ? undefined : channel === "mayorista" ? linkedToWholesale : sql`not ${linkedToWholesale}`)),
    db.select({ t: orderTracks, name: inquiries.contactName, rate: inquiries.fxRate10k, day: sql<string>`${orderDay}::text` })
      .from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId))
      .where(and(inArray(orderTracks.kind, ["encargo", "mayorista"]), sql`${orderTracks.cancelledAt} is null`, sql`${orderTracks.agreedMinor} is not null`,
        recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`),
        channel === "todos" ? undefined : eq(orderTracks.kind, channel === "mayorista" ? "mayorista" : "encargo"),
        accountingDateFilter(orderDay, period),
        sql`not exists (select 1 from ${inquirySales} where ${inquirySales.inquiryId} = ${orderTracks.inquiryId} and ${inquirySales.active})`)),
  ]);
  const saleIds = saleRows.map(({ s }) => s.id);
  const orderIds = orders.map(({ t }) => t.inquiryId);
  const [lines, orderLines, comm, links, holds] = await Promise.all([
    db.select().from(saleLines).where(inArray(saleLines.saleId, saleIds)),
    db.select().from(inquiryLines).where(inArray(inquiryLines.inquiryId, orderIds)),
    db.select({ id: saleCommissions.saleId, n: sql<string>`sum(${saleCommissions.amountMinor})` }).from(saleCommissions).where(inArray(saleCommissions.saleId, saleIds)).groupBy(saleCommissions.saleId),
    db.select({ link: inquirySales, t: orderTracks, rate: inquiries.fxRate10k }).from(inquirySales)
      .innerJoin(inquiries, eq(inquiries.id, inquirySales.inquiryId)).leftJoin(orderTracks, eq(orderTracks.inquiryId, inquirySales.inquiryId))
      .where(and(inArray(inquirySales.saleId, saleIds), eq(inquirySales.active, true))),
    db.select({ id: importReservations.inquiryId }).from(importReservations).where(inArray(importReservations.inquiryId, orderIds)),
  ]);
  const inquiryIds = [...orderIds, ...links.map(({ link }) => link.inquiryId)];
  const [costs, orderCosts, manualWholesaleCosts, payments, refunds, releasedCredits, cashPayments] = await Promise.all([
    db.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, "sale_line"), inArray(appliedCosts.refId, lines.map((l) => l.id)))),
    db.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, "order_line"), inArray(appliedCosts.refId, orderLines.map((l) => l.id)))),
    db.select().from(wholesaleOrderCosts).where(and(inArray(wholesaleOrderCosts.inquiryId, inquiryIds), sql`${wholesaleOrderCosts.voidedAt} is null`)),
    db.select({ id: orderPayments.inquiryId, n: sql<string>`sum(${orderPayments.amountMinor})` }).from(orderPayments)
      .where(and(inArray(orderPayments.inquiryId, inquiryIds), eq(orderPayments.status, "confirmado"))).groupBy(orderPayments.inquiryId),
    db.select({ id: orderRefunds.inquiryId, n: sql<string>`sum(${orderRefunds.amountMinor})` }).from(orderRefunds)
      .where(and(inArray(orderRefunds.inquiryId, inquiryIds), eq(orderRefunds.status, "reintegrado"))).groupBy(orderRefunds.inquiryId),
    db.select({ id: customerCreditEntries.sourceInquiryId, n: sql<string>`sum(${customerCreditEntries.arsMinor})` }).from(customerCreditEntries).where(inArray(customerCreditEntries.sourceInquiryId, inquiryIds)).groupBy(customerCreditEntries.sourceInquiryId),
    db.select({ id: orderPayments.inquiryId, n: sql<string>`sum(${orderPayments.amountMinor})` }).from(orderPayments).where(and(inArray(orderPayments.inquiryId, inquiryIds), eq(orderPayments.status, "confirmado"), sql`${orderPayments.creditEntryId} is null`)).groupBy(orderPayments.inquiryId),
  ]);
  // Costo del pedido mayorista: manual + costo real de las compras asignadas, sin sumar dos veces la misma categoría.
  const wholesaleIds = [...new Set([...orders.filter(({ t }) => t.kind === "mayorista").map(({ t }) => t.inquiryId), ...links.filter(({ t }) => t?.kind === "mayorista").map(({ link }) => link.inquiryId)])];
  const wholesaleCosts = await effectiveCostsFor(db, manualWholesaleCosts, wholesaleIds);
  // Ventas con cobro en partes (seña y saldo registrados en la venta): lo cobrado sale de esos cobros, no del total.
  const [plans, planSums] = await Promise.all([
    db.select({ id: saleCollectionPlans.saleId }).from(saleCollectionPlans).where(inArray(saleCollectionPlans.saleId, saleIds)),
    db.select({ id: salePayments.saleId, n: sql<string>`sum(${salePayments.amountMinor})` }).from(salePayments)
      .where(and(inArray(salePayments.saleId, saleIds), eq(salePayments.status, "confirmado"))).groupBy(salePayments.saleId),
  ]);
  const planSum = new Map(planSums.map(({ id, n }) => [id, Number(n)]));
  const planned = new Map(plans.map(({ id }) => [id, planSum.get(id) ?? 0]));
  const released = new Map(releasedCredits.map(({ id, n }) => [id, Number(n)]));
  const paid = new Map(payments.map(({ id, n }) => [id, Number(n) - (released.get(id) ?? 0)]));
  const cash = new Map(cashPayments.map(({ id, n }) => [id, Math.max(0, Number(n) - (released.get(id) ?? 0))]));
  const refunded = new Map(refunds.map(({ id, n }) => [id, Number(n)]));
  const commissions = new Map(comm.map(({ id, n }) => [id, Number(n)]));
  const collectedFor = (id: string) => (cash.get(id) ?? 0) - (refunded.get(id) ?? 0);
  const settledFor = (id: string) => (paid.get(id) ?? 0) - (refunded.get(id) ?? 0);
  const wholesaleFields = (t: typeof orderTracks.$inferSelect, rate: number | null, saleCommission = 0) => {
    const id = t.inquiryId;
    const result = wholesaleResult({ costs: wholesaleCosts.filter((c) => c.inquiryId === id), agreed: t.agreedMinor, agreedUsd: t.agreedUsdMinor,
      received: paid.get(id) ?? 0, refunded: refunded.get(id) ?? 0, rate, cancelled: t.cancelledAt !== null, saleCommission });
    const ars = (value: number | null) => value === null || !rate ? null : Math.round(value * rate / RATE_SCALE);
    const originalCost = ars(result.total);
    const adjustedCost = originalCost === null ? null : Math.max(0, originalCost - lostCost(id));
    const profitMinor = lostCost(id) > 0 && adjustedCost !== null && t.agreedMinor !== null ? t.agreedMinor - adjustedCost : ars(result.profit);
    return {
      costMinor: adjustedCost, profitMinor, costPending: profitMinor === null || !result.complete,
      wholesale: { reference: id, profitUsd: lostCost(id) > 0 && profitMinor !== null && rate ? Math.round(profitMinor * RATE_SCALE / rate) : result.profit, complete: result.complete },
    };
  };
  const totalCost = (items: { id: number; quantity: number }[], applied: typeof costs) => {
    const known = items.map((item) => applied.find((cost) => cost.refId === item.id));
    return items.length && known.every((cost) => cost) ? items.reduce((sum, item, i) => sum + known[i]!.unitCostMinor * item.quantity, 0) : null;
  };
  const unitCost = (id: number, applied: typeof costs) => applied.find((c) => c.refId === id)?.unitCostMinor ?? null;
  const rows: ProfitRow[] = saleRows.map(({ s, day }) => {
    const items = lines.filter((line) => line.saleId === s.id);
    const cost = totalCost(items, costs);
    const commission = commissions.get(s.id) ?? 0;
    const linked = links.find(({ link }) => link.saleId === s.id);
    const track = linked?.t;
    const tracked = track?.kind === "mayorista" && track.cancelledAt === null && track.agreedMinor !== null;
    const received = s.paymentMethod.startsWith("tarjeta") ? s.receivedMinor : s.totalMinor;
    const recorded = linked && (tracked || paid.has(linked.link.inquiryId) || s.idempotencyKey.startsWith("comprobante-"));
    const inParts = !linked && planned.has(s.id);
    const collected = inParts ? planned.get(s.id)! : recorded ? collectedFor(linked.link.inquiryId) : received;
    const revenue = tracked ? track.agreedMinor! + (track.shippingCostMinor ?? 0) : s.totalMinor + (track?.kind === "stock" && track.cancelledAt === null ? track.shippingCostMinor ?? 0 : 0);
    const outstanding = inParts ? Math.max(0, revenue - collected!) : recorded || tracked ? Math.max(0, revenue - (linked ? settledFor(linked.link.inquiryId) : collected ?? 0)) : received === null ? s.totalMinor : 0;
    return { kind: "venta", channel: track?.kind === "mayorista" ? "mayorista" : "minorista", ref: s.id, at: s.createdAt, day, label: items.map((l) => `${l.quantity} × ${l.title}`).join(", "),
      revenueMinor: revenue, grossMinor: items.reduce((sum, l) => sum + l.unitPriceMinor * l.quantity, 0), discountMinor: items.reduce((sum, l) => sum + l.discountMinor, 0),
      costMinor: cost, costPending: cost === null, commissionMinor: tracked ? 0 : commission, collectedMinor: collected, outstandingMinor: outstanding,
      profitMinor: cost === null ? null : s.totalMinor - cost - commission,
      parts: items.map((l) => ({ productId: l.productId, title: l.title, quantity: l.quantity, priceMinor: l.unitPriceMinor * l.quantity - l.discountMinor, unitCostMinor: unitCost(l.id, costs) })),
      lostMinor: linked ? lostCost(linked.link.inquiryId) : 0,
      ...(tracked ? wholesaleFields(track, linked?.rate ?? null, commission) : {}),
    };
  });
  for (const { t, name, rate, day } of orders) {
    const agreed = t.agreedMinor!;
    const revenue = agreed + (t.kind === "mayorista" ? t.shippingCostMinor ?? 0 : 0);
    if (holds.some(({ id }) => id === t.inquiryId) && (paid.get(t.inquiryId) ?? 0) * 5 < agreed) continue;
    const cost = totalCost(orderLines.filter((l) => l.inquiryId === t.inquiryId), orderCosts);
    const collected = paid.has(t.inquiryId) ? collectedFor(t.inquiryId) : null;
    rows.push({ kind: "pedido", channel: t.kind === "mayorista" ? "mayorista" : "minorista", ref: t.inquiryId, at: t.createdAt, day, label: `${t.kind === "mayorista" ? "Mayorista" : "Encargo"}${name ? ` · ${name}` : ""}`,
      revenueMinor: revenue, grossMinor: revenue, discountMinor: 0, costMinor: cost, costPending: cost === null, commissionMinor: 0, collectedMinor: collected,
      outstandingMinor: Math.max(0, revenue - settledFor(t.inquiryId)), profitMinor: cost === null ? null : revenue - cost,
      parts: orderLines.filter((l) => l.inquiryId === t.inquiryId).map((l) => ({ productId: l.productId, title: l.title, quantity: l.quantity,
        priceMinor: l.unitPriceUsdMinor && rate ? Math.round(l.unitPriceUsdMinor * l.quantity * rate / RATE_SCALE) : l.lineSubtotalMinor ?? 0, unitCostMinor: unitCost(l.id, orderCosts) })),
      lostMinor: lostCost(t.inquiryId),
      ...(t.kind === "mayorista" ? wholesaleFields(t, rate) : {}),
    });
  }
  if (channel !== "minorista") for (const loss of losses) {
    const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(loss.occurredAt);
    if ((period.from && day < period.from) || (period.to && day > period.to)) continue;
    rows.push({ kind: "perdida", parts: [], lostMinor: 0, channel: "mayorista", ref: loss.id, at: loss.occurredAt, day, label: `Pérdida de paquete · ${loss.inquiryId} · ${loss.reason}`, revenueMinor: 0, grossMinor: 0, discountMinor: 0, costMinor: loss.costArsMinor, costPending: false, commissionMinor: 0, collectedMinor: 0, outstandingMinor: 0, profitMinor: -loss.costArsMinor, wholesale: { reference: loss.inquiryId, profitUsd: loss.costCurrency === "USD" ? -loss.costOriginalMinor : null, complete: true } });
  }
  rows.sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
  return summarizeProfitRows(rows);
}

export function summarizeProfitRows(rows: ProfitRow[]) {
  const totals = {
    lostCostMinor: rows.filter((r) => r.kind === "perdida").reduce((n, r) => n + (r.costMinor ?? 0), 0),
    billedMinor: rows.reduce((n, r) => n + r.revenueMinor, 0),
    collectedMinor: rows.reduce((n, r) => n + (r.collectedMinor ?? 0), 0),
    outstandingMinor: rows.reduce((n, r) => n + r.outstandingMinor, 0),
    costMinor: rows.reduce((n, r) => n + (r.costMinor ?? 0), 0),
    commissionMinor: rows.reduce((n, r) => n + r.commissionMinor, 0),
    profitMinor: rows.reduce((n, r) => n + (r.costPending ? 0 : r.profitMinor ?? 0), 0),
    discountMinor: rows.reduce((n, r) => n + r.discountMinor, 0),
    pendingCostRows: rows.filter((r) => r.costPending).length,
  };
  return { rows, totals };
}

export type ProfitReport = Awaited<ReturnType<typeof profitReport>>;

export async function listPurchases(db: Db, id?: string, opts: { archived?: boolean } = {}) {
  const ps = await db.select().from(costPurchases).where(id ? eq(costPurchases.id, id) : recordArchiveFilter("purchase", sql`${costPurchases.id}`, opts.archived)).orderBy(desc(costPurchases.purchasedAt));
  if (!ps.length) return [];
  const items = await db.select().from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, ps.map((p) => p.id))).orderBy(costPurchaseItems.id);
  const exps = await db.select().from(costExpenses).where(inArray(costExpenses.purchaseId, ps.map((p) => p.id))).orderBy(costExpenses.id);
  const shares = exps.length ? await db.select().from(costExpenseShares).where(inArray(costExpenseShares.expenseId, exps.map((e) => e.id))) : [];
  const names = await purchaseNames(db, ps.map((p) => p.id));
  return ps.map((p) => ({ ...p, purchaseName: names.get(p.id), items: items.filter((i) => i.purchaseId === p.id), expenses: exps.filter((e) => e.purchaseId === p.id).map((e) => ({ ...e, shares: shares.filter((s) => s.expenseId === e.id) })) }));
}
