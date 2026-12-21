import { importCharges } from "./tarjetas";
import { activeExpense } from "./active-expense";
import { registerExpenseInCurrency } from "./moneda";
import "server-only";
import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import {
  cardCharges, cardCycles, cardMatches, accountTransfers, accountingAccounts, accountingExpenses, expenseDetails, importDisbursements, inquirySales, orderPayments, orderRefunds,
  saleCollectionPlans, salePayments, sales, wholesaleOrderCosts,
} from "@/db/schema";
import { defaultAccountFor } from "@/features/facturacion/service";
import { SaleError } from "@/features/sales/errors";
import type { AccountingPeriod } from "./period";

/**
 * Libro de movimientos de caja (base percibido). Se ARMA leyendo los registros existentes; no los copia ni los reescribe:
 * - ventas anteriores sin cobros cargados: entran por su total (tarjeta: lo recibido) el día de la venta, como hasta ahora;
 * - ventas con cobro en partes: cada seña o saldo entra el día en que se cobró;
 * - ventas que vienen de un pedido: entran los pagos confirmados del pedido (no la venta), para no contar dos veces;
 * - gastos pagados, pagos a proveedores, costos de pedidos mayoristas y reintegros salen el día en que se pagaron;
 * - transferencias entre cuentas propias: mueven saldos y NO son ingreso ni gasto.
 * La cuenta de un registro anterior se deduce de su medio de pago y moneda (no se guarda en ese registro).
 */
export type Movement = {
  id: string; at: number; day: string; concept: string; category: string; accountId: string; currency: "ARS" | "USD";
  /** Importe firmado en centavos de su moneda (entradas positivas, salidas negativas). */
  amountMinor: number;
  origin: "venta" | "cobro" | "pedido" | "gasto" | "compra" | "mayorista" | "reintegro" | "transferencia" | "saldo_inicial";
  href: string; transfer: boolean;
};

export const ORIGIN_LABEL: Record<Movement["origin"], string> = {
  venta: "Venta", cobro: "Cobro de venta", pedido: "Pago de pedido", gasto: "Gasto", compra: "Pago a proveedor", mayorista: "Costo de pedido mayorista",
  reintegro: "Reintegro", transferencia: "Transferencia entre cuentas", saldo_inicial: "Saldo inicial",
};
export const CATEGORY_LABEL: Record<string, string> = {
  ventas: "Ventas", general: "Gastos generales", publicidad: "Publicidad", mercaderia: "Mercadería", envio: "Envíos", impuestos: "Impuestos",
  transferencia: "Transferencia entre cuentas", reintegro: "Reintegros", mayorista: "Costos de pedidos mayoristas", saldo_inicial: "Saldo inicial",
};

const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
const dayOf = (ms: number) => arDay.format(new Date(ms));
const expenseAccount = (method: string) => method === "efectivo" ? "caja-ars" : method === "tarjeta" ? "tarjeta-credito-ars" : method === "transferencia" ? "banco-ars" : "otros-ars";
const inPeriod = (day: string, p: AccountingPeriod) => (!p.from || day >= p.from) && (!p.to || day <= p.to);

export async function allMovements(db: Db): Promise<Movement[]> {
  const [saleRows, plans, links, payments, linkedPayments, refunds, expenses, details, disbursements, wholesale, transfers, accounts] = await Promise.all([
    db.select().from(sales).where(eq(sales.status, "registrada")),
    db.select({ id: saleCollectionPlans.saleId }).from(saleCollectionPlans),
    db.select({ saleId: inquirySales.saleId, inquiryId: inquirySales.inquiryId }).from(inquirySales).where(eq(inquirySales.active, true)),
    db.select().from(salePayments).where(eq(salePayments.status, "confirmado")),
    db.select().from(orderPayments).where(and(eq(orderPayments.status, "confirmado"), isNull(orderPayments.creditEntryId))),
    db.select().from(orderRefunds).where(and(eq(orderRefunds.status, "reintegrado"), isNotNull(orderRefunds.refundedAt))),
    db.select().from(accountingExpenses).where(and(activeExpense, ne(accountingExpenses.paymentMethod, "pendiente"))),
    db.select().from(expenseDetails),
    db.select().from(importDisbursements),
    db.select().from(wholesaleOrderCosts).where(and(isNull(wholesaleOrderCosts.voidedAt), isNotNull(wholesaleOrderCosts.paidAt))),
    db.select().from(accountTransfers).where(isNull(accountTransfers.voidedAt)),
    db.select().from(accountingAccounts),
  ]);
  const planned = new Set(plans.map((p) => p.id));
  const paidInquiries = new Set(linkedPayments.map((p) => p.inquiryId));
  const linkBySale = new Map(links.map((l) => [l.saleId, l.inquiryId]));
  const detailBy = new Map(details.map((d) => [d.expenseId, d]));
  const purchaseBy = new Map(disbursements.map((d) => [d.expenseId, d.purchaseId]));
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency as "ARS" | "USD"]));
  const out: Movement[] = [];

  for (const s of saleRows) {
    const inquiry = linkBySale.get(s.id);
    if (planned.has(s.id) || (inquiry && paidInquiries.has(inquiry))) continue;
    const received = s.paymentMethod.startsWith("tarjeta") ? s.receivedMinor : s.totalMinor;
    if (received === null || received <= 0) continue;
    const usd = s.receivedUsdMinor !== null && s.receivedUsdMinor > 0;
    const day = s.soldOn ?? dayOf(s.createdAt);
    out.push({ id: `venta:${s.id}`, at: s.createdAt, day, concept: `Venta ${s.id}${s.note ? ` · ${s.note}` : ""}`, category: "ventas", accountId: defaultAccountFor(s.paymentMethod, usd ? "USD" : "ARS"),
      currency: usd ? "USD" : "ARS", amountMinor: usd ? s.receivedUsdMinor! : received, origin: "venta", href: `/admin/ventas/${s.id}`, transfer: false });
  }
  for (const p of payments) {
    const usd = p.currency === "USD" && p.amountUsdMinor !== null;
    out.push({ id: `cobro:${p.id}`, at: p.paidAt, day: dayOf(p.paidAt), concept: `${p.kind === "sena" ? "Seña" : p.kind === "saldo" ? "Saldo" : "Cobro"} de la venta ${p.saleId}`, category: "ventas",
      accountId: p.accountId ?? defaultAccountFor(p.method, p.currency), currency: usd ? "USD" : "ARS", amountMinor: usd ? p.amountUsdMinor! : p.amountMinor, origin: "cobro", href: `/admin/ventas/${p.saleId}#cobros`, transfer: false });
  }
  for (const p of linkedPayments) {
    const usd = p.currency === "USD" && p.amountUsdMinor !== null;
    out.push({ id: `pedido:${p.id}`, at: p.paidAt, day: dayOf(p.paidAt), concept: `${p.kind === "sena" ? "Seña" : p.kind === "saldo" ? "Saldo" : "Pago"} del pedido ${p.inquiryId}`, category: "ventas",
      accountId: defaultAccountFor(p.method ?? "transferencia", usd ? "USD" : "ARS"), currency: usd ? "USD" : "ARS", amountMinor: usd ? p.amountUsdMinor! : p.amountMinor, origin: "pedido", href: `/admin/pedidos/${p.inquiryId}`, transfer: false });
  }
  for (const r of refunds) {
    out.push({ id: `reintegro:${r.id}`, at: r.refundedAt!, day: dayOf(r.refundedAt!), concept: `Reintegro del pedido ${r.inquiryId}`, category: "reintegro", accountId: "banco-ars", currency: "ARS",
      amountMinor: -r.amountMinor, origin: "reintegro", href: `/admin/pedidos/${r.inquiryId}`, transfer: false });
  }
  for (const e of expenses) {
    const d = detailBy.get(e.id);
    const purchase = purchaseBy.get(e.id);
    const at = e.paidAt ?? e.spentAt;
    const usd = d?.currency === "USD" && d.amountUsdMinor !== null;
    out.push({ id: `gasto:${e.id}`, at, day: dayOf(at), concept: `${e.description}${d?.note ? ` · ${d.note}` : ""}`, category: e.category, accountId: d?.accountId ?? expenseAccount(e.paymentMethod),
      currency: usd ? "USD" : "ARS", amountMinor: -(usd ? d!.amountUsdMinor! : e.amountMinor), origin: purchase ? "compra" : "gasto", href: purchase ? `/admin/compras/${purchase}` : `/admin/contabilidad/movimientos?gasto=${e.id}`, transfer: false });
  }
  for (const w of wholesale) {
    const usd = w.currency === "USD";
    out.push({ id: `mayorista:${w.id}`, at: w.paidAt!, day: dayOf(w.paidAt!), concept: `Costo ${w.category} del pedido ${w.inquiryId}${w.note ? ` · ${w.note}` : ""}`, category: "mayorista",
      accountId: usd ? "banco-usd" : "banco-ars", currency: usd ? "USD" : "ARS", amountMinor: -w.amountMinor, origin: "mayorista", href: `/admin/pedidos/${w.inquiryId}`, transfer: false });
  }
  for (const t of transfers) {
    const base = { at: t.occurredAt, day: dayOf(t.occurredAt), category: "transferencia", origin: "transferencia" as const, href: `/admin/contabilidad/movimientos?transferencia=${t.id}`, transfer: true };
    out.push({ ...base, id: `transferencia:${t.id}:sale`, concept: `Transferencia a ${t.toAccountId}${t.note ? ` · ${t.note}` : ""}`, accountId: t.fromAccountId, currency: currencyOf.get(t.fromAccountId) ?? "ARS", amountMinor: -t.amountFromMinor });
    out.push({ ...base, id: `transferencia:${t.id}:entra`, concept: `Transferencia desde ${t.fromAccountId}${t.note ? ` · ${t.note}` : ""}`, accountId: t.toAccountId, currency: currencyOf.get(t.toAccountId) ?? "ARS", amountMinor: t.amountToMinor });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at || a.id.localeCompare(b.id));
}

export type MovementFilters = AccountingPeriod & { account?: string; currency?: string; category?: string; origin?: string; q?: string };

export function filterMovements(all: Movement[], f: MovementFilters) {
  const q = (f.q ?? "").trim().toLowerCase();
  return all.filter((m) => inPeriod(m.day, f) && (!f.account || m.accountId === f.account) && (!f.currency || m.currency === f.currency)
    && (!f.category || m.category === f.category) && (!f.origin || m.origin === f.origin) && (!q || m.concept.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)));
}

/** Totales por moneda de una lista de movimientos (los mismos que se muestran y se exportan). Las transferencias van aparte. */
export function totalsByCurrency(list: Movement[]) {
  const t = { ARS: { income: 0, expense: 0, transfersIn: 0, transfersOut: 0, net: 0, count: 0 }, USD: { income: 0, expense: 0, transfersIn: 0, transfersOut: 0, net: 0, count: 0 } };
  for (const m of list) {
    const c = t[m.currency];
    c.count++;
    c.net += m.amountMinor;
    if (m.transfer) { if (m.amountMinor > 0) c.transfersIn += m.amountMinor; else c.transfersOut += -m.amountMinor; }
    else if (m.amountMinor > 0) c.income += m.amountMinor; else c.expense += -m.amountMinor;
  }
  return t;
}

/** Saldo de cada cuenta al cierre del período (saldo inicial + movimientos hasta esa fecha). */
export async function accountBalances(db: Db, all: Movement[], to?: string) {
  const accounts = await db.select().from(accountingAccounts).orderBy(accountingAccounts.sort, accountingAccounts.name);
  return accounts.map((a) => {
    const opening = a.openingAt === null || !to || dayOf(a.openingAt) <= to ? a.openingMinor : 0;
    const moves = all.filter((m) => m.accountId === a.id && (!to || m.day <= to));
    return { ...a, balanceMinor: opening + moves.reduce((n, m) => n + m.amountMinor, 0), movements: moves.length };
  });
}

const csvCell = (v: string | number) => { const s = String(v); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvMoney = (minor: number) => (minor / 100).toFixed(2).replace(".", ",");

/** CSV (separador «;», decimales con coma) de la MISMA lista filtrada de pantalla, con los totales al final. */
export function movementsCsv(list: Movement[], accountNames: Map<string, string>) {
  const rows = [["Fecha", "Concepto", "Categoría", "Cuenta", "Moneda", "Importe", "Origen", "Referencia"]];
  for (const m of list) rows.push([m.day.split("-").reverse().join("/"), m.concept, CATEGORY_LABEL[m.category] ?? m.category, accountNames.get(m.accountId) ?? m.accountId, m.currency, csvMoney(m.amountMinor), ORIGIN_LABEL[m.origin], m.id]);
  const t = totalsByCurrency(list);
  rows.push([]);
  for (const cur of ["ARS", "USD"] as const) if (t[cur].count) {
    rows.push([`Total ingresos ${cur}`, "", "", "", cur, csvMoney(t[cur].income)]);
    rows.push([`Total egresos ${cur}`, "", "", "", cur, csvMoney(-t[cur].expense)]);
    rows.push([`Transferencias entre cuentas ${cur} (neto)`, "", "", "", cur, csvMoney(t[cur].transfersIn - t[cur].transfersOut)]);
    rows.push([`Neto ${cur}`, "", "", "", cur, csvMoney(t[cur].net)]);
  }
  return "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

/* ---------------- Escrituras ---------------- */

const Key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const When = z.number().int().min(0).max(8_640_000_000_000_000);
const Money = z.number().int().positive().max(100_000_000_000);

/** Gasto manual con cuenta y observación. Usa el registro de gastos de siempre y le agrega los datos de la cuenta. */
export async function registerManualExpense(db: Db, body: unknown, email: string) {
  const parsed = z.object({
    cycleId:z.string().min(3).max(40).optional(), allowDuplicate:z.boolean().optional(),
    idempotencyKey: Key, spentAt: When, amountMinor: Money, description: z.string().trim().min(1).max(300),
    category: z.enum(["general", "publicidad", "mercaderia", "envio", "impuestos"]), accountId: z.string().min(2).max(40),
    note: z.string().trim().max(300).optional().nullable(), pending: z.boolean().default(false),
    currency: z.enum(["ARS", "USD"]).default("ARS"), rateText: z.string().trim().max(30).optional().nullable(),
  }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá la fecha, el importe, el concepto, la categoría y la cuenta del gasto.");
  const v = parsed.data;
  return db.transaction(async (tx) => {
    const [account] = await tx.select().from(accountingAccounts).where(eq(accountingAccounts.id, v.accountId));
    if (!account || !account.active) throw new SaleError(400, "invalid_input", "La cuenta elegida no existe o está inactiva.");
    const method = account.kind === "efectivo" ? "efectivo" : account.kind === "tarjeta" ? "tarjeta" : account.kind === "banco" ? "transferencia" : "otro";
    // Pesos o dólares: el gasto se guarda en su moneda (con la cotización usada) y suma en pesos en los resultados.
    const result = await registerExpenseInCurrency(tx, { idempotencyKey: v.idempotencyKey, spentAt: v.spentAt, amountMinor: v.amountMinor, currency: v.currency, rateText: v.rateText, description: v.description, category: v.category, pending: v.pending, ...(v.pending ? {} : { paymentMethod: method }) }, email, { accountId: v.accountId, note: v.note || null });
    if (v.cycleId && method==="tarjeta" && !v.pending && !result.replayed) {
      const row={occurredOn:dayOf(v.spentAt),currency:v.currency,amountMinor:v.amountMinor,description:v.description,kind:"consumo"};
      const entry=await importCharges(tx,{cycleId:v.cycleId,idempotencyKey:v.idempotencyKey,rows:[row],keep:v.allowDuplicate?[0]:[]},email);
      if(entry.replayed) throw new SaleError(409,"idempotency_conflict","La operación ya se usó en otra importación.");
      const [cycle]=await tx.select().from(cardCycles).where(eq(cardCycles.id,v.cycleId));
      const [charge]=await tx.update(cardCharges).set({createdExpenseId:v.idempotencyKey}).where(eq(cardCharges.importId,entry.importId)).returning();
      await tx.update(expenseDetails).set({cardId:cycle.cardId}).where(eq(expenseDetails.expenseId,v.idempotencyKey));
      await tx.insert(cardMatches).values({cycleId:v.cycleId,chargeId:charge.id,expenseId:v.idempotencyKey,decision:"confirmado",createdAt:Date.now(),createdByEmail:email});
    }
    return { ...result, expenseId: v.idempotencyKey };
  });
}

export async function registerTransfer(db: Db, body: unknown, email: string) {
  const parsed = z.object({ idempotencyKey: Key, fromAccountId: z.string().min(2).max(40), toAccountId: z.string().min(2).max(40), amountFromMinor: Money, amountToMinor: Money.optional().nullable(), occurredAt: When, note: z.string().trim().max(300).optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá las cuentas, el importe y la fecha de la transferencia.");
  const v = parsed.data;
  if (v.fromAccountId === v.toAccountId) throw new SaleError(400, "invalid_input", "Elegí dos cuentas distintas.");
  const id = `TR-${createHash("sha256").update(v.idempotencyKey).digest("hex").slice(0, 10).toUpperCase()}`;
  return db.transaction(async (tx) => {
    await lockKey(tx, `transfer:${v.idempotencyKey}`);
    const [prior] = await tx.select().from(accountTransfers).where(eq(accountTransfers.id, id));
    if (prior) return { replayed: true, transferId: id };
    const accounts = await tx.select().from(accountingAccounts);
    const from = accounts.find((a) => a.id === v.fromAccountId), to = accounts.find((a) => a.id === v.toAccountId);
    if (!from || !to) throw new SaleError(400, "invalid_input", "Alguna de las cuentas no existe.");
    if (from.currency !== to.currency && !v.amountToMinor) throw new SaleError(400, "invalid_input", `Las cuentas tienen monedas distintas (${from.currency} → ${to.currency}): indicá cuánto entró en la cuenta de destino.`);
    await tx.insert(accountTransfers).values({ id, fromAccountId: from.id, toAccountId: to.id, amountFromMinor: v.amountFromMinor, amountToMinor: from.currency === to.currency ? v.amountFromMinor : v.amountToMinor!, occurredAt: v.occurredAt, note: v.note || null, createdAt: Date.now(), createdByEmail: email });
    return { replayed: false, transferId: id };
  });
}

export async function voidTransfer(db: Db, body: unknown, email: string) {
  const parsed = z.object({ transferId: z.string().min(3).max(40), reason: z.string().trim().min(3).max(300) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Escribí el motivo de la anulación.");
  const [u] = await db.update(accountTransfers).set({ voidedAt: Date.now(), voidedByEmail: email, voidReason: parsed.data.reason })
    .where(and(eq(accountTransfers.id, parsed.data.transferId), isNull(accountTransfers.voidedAt))).returning({ id: accountTransfers.id });
  return { replayed: !u };
}

export async function setOpeningBalance(db: Db, body: unknown) {
  const parsed = z.object({ accountId: z.string().min(2).max(40), openingMinor: z.number().int().min(-100_000_000_000).max(100_000_000_000), openingAt: When }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el saldo inicial y su fecha.");
  const [u] = await db.update(accountingAccounts).set({ openingMinor: parsed.data.openingMinor, openingAt: parsed.data.openingAt }).where(eq(accountingAccounts.id, parsed.data.accountId)).returning({ id: accountingAccounts.id });
  if (!u) throw new SaleError(404, "not_found", "La cuenta no existe.");
  return { saved: true };
}
