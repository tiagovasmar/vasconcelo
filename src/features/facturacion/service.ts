import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { accountingAccounts, customers, inquirySales, saleCollectionPlans, saleDocuments, saleLines, salePayments, sales } from "@/db/schema";
import { RATE_SCALE } from "@/features/fx/convert";
import { SaleError } from "@/features/sales/errors";

/**
 * Comprobantes y cobros de una venta.
 * - Un comprobante DOCUMENTA la venta: registrarlo, anularlo o reemplazarlo jamás crea ni cambia cobros o ingresos.
 * - Un cobro (seña, saldo) es dinero que entró: desde el primer cobro registrado la venta pasa a «cobro en partes» y lo cobrado sale de estos registros.
 * - No hay integración fiscal: los comprobantes externos se registran tal como fueron emitidos (tipo y número escritos por el dueño) y los internos
 *   son documentos imprimibles SIN validez fiscal, numerados DI-… (nunca CAE ni numeración fiscal).
 */
const Key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const When = z.number().int().min(0).max(8_640_000_000_000_000);
const Money = z.number().int().positive().max(100_000_000_000);
const Reason = z.string().trim().min(3, "Escribí el motivo.").max(300);

export const DOC_TYPES = ["Factura A", "Factura B", "Factura C", "Factura E", "Ticket", "Nota de crédito", "Recibo", "Otro"] as const;
export const PAYMENT_KINDS = { sena: "Seña", saldo: "Saldo", pago: "Pago" } as const;
export const PAYMENT_METHODS = { transferencia: "Transferencia", efectivo: "Efectivo", tarjeta: "Tarjeta", otro: "Otro" } as const;

/** Cuenta por defecto según medio y moneda (las cuentas son editables en Contabilidad). */
export function defaultAccountFor(method: string, currency: string) {
  if (currency === "USD") return method === "efectivo" ? "caja-usd" : "banco-usd";
  if (method === "efectivo") return "caja-ars";
  if (method.startsWith("tarjeta")) return "tarjeta-ars";
  if (method === "transferencia" || method === "mercadopago") return "banco-ars"; // las transferencias entran a la misma cuenta
  return "otros-ars";
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function lockedSale(tx: Tx, saleId: string) {
  await lockKey(tx, `sale-collect:${saleId}`);
  const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
  if (!sale) throw new SaleError(404, "not_found", "La venta no existe.");
  return sale;
}

/* ---------------- Cobros ---------------- */

const PaymentInput = z.object({
  saleId: z.string().min(3).max(40),
  idempotencyKey: Key,
  kind: z.enum(["sena", "saldo", "pago"]),
  method: z.enum(["transferencia", "efectivo", "tarjeta", "otro"]),
  currency: z.enum(["ARS", "USD"]).default("ARS"),
  /** Importe en ARS (centavos). Con USD, se calcula con la cotización si no viene. */
  amountMinor: Money.optional().nullable(),
  amountUsdMinor: Money.optional().nullable(),
  /** Pesos por dólar, en centavos (ej. 1.250,00 → 125000). */
  rateMinor: Money.optional().nullable(),
  accountId: z.string().max(40).optional().nullable(),
  paidAt: When,
  note: z.string().trim().max(300).optional().nullable(),
});

export async function registerSalePayment(db: Db, body: unknown, email: string) {
  const parsed = PaymentInput.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el tipo, el medio, el importe y la fecha del cobro.");
  const v = parsed.data;
  let amountMinor = v.amountMinor ?? null;
  let rate10k: number | null = null;
  if (v.currency === "USD") {
    if (!v.amountUsdMinor || !v.rateMinor) throw new SaleError(400, "invalid_input", "Para un cobro en dólares indicá el importe en USD y la cotización usada (pesos por dólar).");
    rate10k = Math.round(v.rateMinor * RATE_SCALE / 100);
    amountMinor = Math.round(v.amountUsdMinor * v.rateMinor / 100);
  }
  if (!amountMinor) throw new SaleError(400, "invalid_input", "Indicá el importe cobrado.");
  const accountId = v.accountId || defaultAccountFor(v.method, v.currency);
  return db.transaction(async (tx) => {
    const [prior] = await tx.select().from(salePayments).where(eq(salePayments.idempotencyKey, v.idempotencyKey));
    if (prior) {
      if (prior.saleId !== v.saleId || prior.amountMinor !== amountMinor || prior.kind !== v.kind) throw new SaleError(422, "idempotency_conflict", "Esa operación ya corresponde a otro cobro.");
      return { replayed: true, paymentId: prior.id };
    }
    const sale = await lockedSale(tx, v.saleId);
    if (sale.status === "anulada") throw new SaleError(409, "voided", "La venta está anulada: no se pueden registrar cobros.");
    const [link] = await tx.select().from(inquirySales).where(and(eq(inquirySales.saleId, sale.id), eq(inquirySales.active, true)));
    if (link) throw new SaleError(409, "order_rule", `Esta venta viene del pedido ${link.inquiryId}: sus cobros se registran en el pedido para no contarlos dos veces.`);
    const [account] = await tx.select().from(accountingAccounts).where(eq(accountingAccounts.id, accountId));
    if (!account || !account.active) throw new SaleError(400, "invalid_input", "La cuenta elegida no existe o está inactiva.");
    if (account.currency !== v.currency) throw new SaleError(400, "invalid_input", `La cuenta «${account.name}» es en ${account.currency}: elegí una cuenta en ${v.currency}.`);
    const [{ n }] = await tx.select({ n: sql<string>`coalesce(sum(${salePayments.amountMinor}), 0)` }).from(salePayments).where(and(eq(salePayments.saleId, sale.id), eq(salePayments.status, "confirmado")));
    const collected = Number(n);
    if (collected + amountMinor > sale.totalMinor) throw new SaleError(409, "order_rule", `El cobro supera lo pendiente: la venta es de ${sale.totalMinor / 100} y ya se cobraron ${collected / 100}.`);
    const now = Date.now();
    await tx.insert(saleCollectionPlans).values({ saleId: sale.id, createdAt: now, createdByEmail: email }).onConflictDoNothing();
    const id = `CB-${sha(v.idempotencyKey).slice(0, 10).toUpperCase()}`;
    await tx.insert(salePayments).values({
      id, saleId: sale.id, kind: v.kind, amountMinor, currency: v.currency, amountUsdMinor: v.currency === "USD" ? v.amountUsdMinor! : null, exchangeRate10k: rate10k,
      accountId, method: v.method, paidAt: v.paidAt, note: v.note || null, status: "confirmado", idempotencyKey: v.idempotencyKey, createdAt: now, createdByEmail: email,
    });
    return { replayed: false, paymentId: id, collectedMinor: collected + amountMinor, pendingMinor: sale.totalMinor - collected - amountMinor };
  });
}

export async function voidSalePayment(db: Db, body: unknown, email: string) {
  const parsed = z.object({ paymentId: z.string().min(3).max(40), reason: Reason }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá el motivo.");
  const { paymentId, reason } = parsed.data;
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(salePayments).where(eq(salePayments.id, paymentId));
    if (!p) throw new SaleError(404, "not_found", "El cobro no existe.");
    await lockedSale(tx, p.saleId);
    const [updated] = await tx.update(salePayments).set({ status: "anulado", voidedAt: Date.now(), voidedByEmail: email, voidReason: reason })
      .where(and(eq(salePayments.id, paymentId), eq(salePayments.status, "confirmado"))).returning({ id: salePayments.id });
    return { replayed: !updated };
  });
}

/* ---------------- Comprobantes ---------------- */

const DocInput = z.object({
  saleId: z.string().min(3).max(40),
  idempotencyKey: Key,
  origin: z.enum(["externo", "interno"]),
  docType: z.string().trim().min(2).max(40).optional().nullable(),
  number: z.string().trim().max(40).optional().nullable(),
  issuer: z.string().trim().max(120).optional().nullable(),
  issuedAt: When,
  note: z.string().trim().max(300).optional().nullable(),
  /** Reemplaza al comprobante vigente (lo anula con este motivo en la misma operación). */
  replaceReason: z.string().trim().max(300).optional().nullable(),
});

export async function registerSaleDocument(db: Db, body: unknown, email: string) {
  const parsed = DocInput.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el tipo, el número y la fecha del comprobante.");
  const v = parsed.data;
  if (v.origin === "externo" && (!v.docType || !v.number)) throw new SaleError(400, "invalid_input", "Para un comprobante emitido por otro medio indicá el tipo y el número tal como figuran.");
  return db.transaction(async (tx) => {
    const [prior] = await tx.select().from(saleDocuments).where(eq(saleDocuments.idempotencyKey, v.idempotencyKey));
    if (prior) {
      if (prior.saleId !== v.saleId || prior.origin !== v.origin) throw new SaleError(422, "idempotency_conflict", "Esa operación ya corresponde a otro comprobante.");
      return { replayed: true, documentId: prior.id };
    }
    const sale = await lockedSale(tx, v.saleId);
    if (sale.status === "anulada" && v.origin === "interno") throw new SaleError(409, "voided", "La venta está anulada: no se emiten documentos internos.");
    const [active] = await tx.select().from(saleDocuments).where(and(eq(saleDocuments.saleId, sale.id), eq(saleDocuments.status, "vigente")));
    const now = Date.now();
    if (active) {
      if (!v.replaceReason || v.replaceReason.length < 3) throw new SaleError(409, "already_linked", `La venta ya tiene el comprobante vigente ${active.docType} ${active.number}. Para cambiarlo, reemplazalo indicando el motivo.`);
      await tx.update(saleDocuments).set({ status: "anulado", voidedAt: now, voidedByEmail: email, voidReason: `Reemplazado: ${v.replaceReason}` }).where(eq(saleDocuments.id, active.id));
    }
    let number = v.number ?? "";
    if (v.origin === "interno") {
      await lockKey(tx, "sale-documents:internal-number");
      const [{ n }] = await tx.select({ n: sql<string>`count(*)` }).from(saleDocuments).where(eq(saleDocuments.origin, "interno"));
      number = `DI-${String(Number(n) + 1).padStart(6, "0")}`;
    }
    const id = `CP-${sha(v.idempotencyKey).slice(0, 10).toUpperCase()}`;
    await tx.insert(saleDocuments).values({
      id, saleId: sale.id, origin: v.origin, docType: v.origin === "interno" ? "Documento interno (sin validez fiscal)" : v.docType!, number,
      issuer: v.issuer || null, issuedAt: v.issuedAt, amountMinor: sale.totalMinor, currency: "ARS", note: v.note || null, status: "vigente",
      replacesId: active?.id ?? null, idempotencyKey: v.idempotencyKey, createdAt: now, createdByEmail: email,
    });
    return { replayed: false, documentId: id };
  });
}

export async function voidSaleDocument(db: Db, body: unknown, email: string) {
  const parsed = z.object({ documentId: z.string().min(3).max(40), reason: Reason }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá el motivo.");
  const [updated] = await db.update(saleDocuments).set({ status: "anulado", voidedAt: Date.now(), voidedByEmail: email, voidReason: parsed.data.reason })
    .where(and(eq(saleDocuments.id, parsed.data.documentId), eq(saleDocuments.status, "vigente"))).returning({ id: saleDocuments.id });
  return { replayed: !updated };
}

/* ---------------- Lectura ---------------- */

export type CollectionState = { mode: "partes" | "pedido" | "registro"; collectedMinor: number | null; pendingMinor: number };

/** Estado de cobro de una venta, con las mismas reglas que el informe de resultados (`profitReport`). */
export async function saleBilling(db: Db, saleId: string) {
  const [sale] = await db.select().from(sales).where(eq(sales.id, saleId));
  if (!sale) return null;
  const [lines, payments, documents, [plan], [link], accounts] = await Promise.all([
    db.select().from(saleLines).where(eq(saleLines.saleId, saleId)).orderBy(saleLines.id),
    db.select().from(salePayments).where(eq(salePayments.saleId, saleId)).orderBy(salePayments.paidAt, salePayments.createdAt),
    db.select().from(saleDocuments).where(eq(saleDocuments.saleId, saleId)).orderBy(desc(saleDocuments.createdAt)),
    db.select().from(saleCollectionPlans).where(eq(saleCollectionPlans.saleId, saleId)),
    db.select().from(inquirySales).where(and(eq(inquirySales.saleId, saleId), eq(inquirySales.active, true))),
    db.select().from(accountingAccounts).orderBy(accountingAccounts.sort),
  ]);
  const confirmed = payments.filter((p) => p.status === "confirmado").reduce((n, p) => n + p.amountMinor, 0);
  const legacy = sale.paymentMethod.startsWith("tarjeta") ? sale.receivedMinor : sale.totalMinor;
  const collection: CollectionState = plan ? { mode: "partes", collectedMinor: confirmed, pendingMinor: Math.max(0, sale.totalMinor - confirmed) }
    : link ? { mode: "pedido", collectedMinor: null, pendingMinor: 0 }
      : { mode: "registro", collectedMinor: sale.status === "agendada" ? 0 : legacy, pendingMinor: sale.status === "agendada" ? sale.totalMinor : legacy === null ? sale.totalMinor : 0 };
  return { sale, lines, payments, documents, plan: plan ?? null, inquiryId: link?.inquiryId ?? null, accounts, collection };
}

export type InboxFilters = { q?: string; doc?: string; cobro?: string; from?: string; to?: string };

/**
 * Bandeja de comprobantes: una fila por venta del período con su comprobante vigente y su estado de cobro.
 * El cobro sale de `profitReport` (misma fuente que Facturación y Contabilidad) para que ningún número difiera entre pantallas.
 */
export async function billingInbox(db: Db, rows: Array<{ ref: string; collectedMinor: number | null; outstandingMinor: number; revenueMinor: number }>, f: InboxFilters) {
  const ids = rows.map((r) => r.ref);
  if (!ids.length) return [];
  const [saleRows, docs, linkRows] = await Promise.all([
    db.select({ s: sales, customer: customers.name }).from(sales).leftJoin(customers, eq(customers.id, sales.customerId)).where(inArray(sales.id, ids)),
    db.select().from(saleDocuments).where(inArray(saleDocuments.saleId, ids)).orderBy(desc(saleDocuments.createdAt)),
    db.select({ saleId: inquirySales.saleId, inquiryId: inquirySales.inquiryId }).from(inquirySales).where(and(inArray(inquirySales.saleId, ids), eq(inquirySales.active, true))),
  ]);
  const linkedBy = new Map(linkRows.map((l) => [l.saleId, l.inquiryId]));
  const byId = new Map(saleRows.map((r) => [r.s.id, r]));
  const q = (f.q ?? "").trim().toLowerCase();
  return rows.flatMap((r) => {
    const row = byId.get(r.ref);
    if (!row) return [];
    const saleDocs = docs.filter((d) => d.saleId === r.ref);
    const active = saleDocs.find((d) => d.status === "vigente") ?? null;
    const docState = active ? active.origin : saleDocs.length ? "anulado" : "sin";
    const cobro = r.collectedMinor === null ? "pendiente" : r.outstandingMinor === 0 ? "cobrada" : r.collectedMinor > 0 ? "parcial" : "pendiente";
    const customer = row.customer ?? row.s.customerContact ?? row.s.note ?? "";
    if (q && ![row.s.id, customer, ...saleDocs.map((d) => d.number)].some((t) => t.toLowerCase().includes(q))) return [];
    if (f.doc && f.doc !== docState) return [];
    if (f.cobro && f.cobro !== cobro) return [];
    return [{ id: row.s.id, at: row.s.createdAt, soldOn: row.s.soldOn, customer, totalMinor: r.revenueMinor, currency: "ARS", method: row.s.paymentMethod, docState, document: active, cobro, collectedMinor: r.collectedMinor, pendingMinor: r.outstandingMinor, inquiryId: linkedBy.get(row.s.id) ?? null }];
  });
}

/** Ventas con cobro en partes y sus cobros confirmados (para `profitReport` y Contabilidad). */
export async function plannedCollections(db: Db, saleIds: string[]) {
  if (!saleIds.length) return new Map<string, number>();
  const [plans, sums] = await Promise.all([
    db.select({ id: saleCollectionPlans.saleId }).from(saleCollectionPlans).where(inArray(saleCollectionPlans.saleId, saleIds)),
    db.select({ id: salePayments.saleId, n: sql<string>`sum(${salePayments.amountMinor})` }).from(salePayments)
      .where(and(inArray(salePayments.saleId, saleIds), eq(salePayments.status, "confirmado"))).groupBy(salePayments.saleId),
  ]);
  const total = new Map(sums.map((s) => [s.id, Number(s.n)]));
  return new Map(plans.map((p) => [p.id, total.get(p.id) ?? 0]));
}
