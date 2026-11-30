import { randomUUID } from "node:crypto";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { customerCreditEntries, customers, inquiries, inquiryLines, inquirySales, orderLosses, orderPayments, orderRefunds, orderTracks, saleLines, sales } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

const optionalText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const CustomerInput = z.object({ name: z.string().trim().min(2, "Ingresá el nombre del cliente.").max(120), phone: optionalText(40), email: z.string().trim().email().max(160).or(z.literal("")).nullish().transform((v) => v?.toLowerCase() || null), address: optionalText(300), notes: optionalText(500) });
export type CustomerDraft = z.input<typeof CustomerInput>;
export const phoneKey = (phone: string | null | undefined) => phone?.replace(/\D/g, "") || null;

export async function resolveCustomer(tx: Tx, raw: { customerId?: string | null; customer?: CustomerDraft | null }, email: string, now: number, createId?: string) {
  if (raw.customerId) {
    const [row] = await tx.select().from(customers).where(eq(customers.id, raw.customerId));
    if (!row) throw new SaleError(404, "not_found", "El cliente seleccionado no existe.");
    return row;
  }
  if (!raw.customer) return null;
  const parsed = CustomerInput.safeParse(raw.customer);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá los datos del cliente.");
  const value = parsed.data; const normalizedPhone = phoneKey(value.phone); const normalizedEmail = value.email;
  if (normalizedPhone && normalizedPhone.length < 6) throw new SaleError(400, "invalid_input", "Revisá el teléfono del cliente.");
  for (const key of [normalizedPhone && `phone:${normalizedPhone}`, normalizedEmail && `email:${normalizedEmail}`].filter(Boolean).sort()) await lockKey(tx, `customer:${key}`);
  const matches = normalizedPhone || normalizedEmail ? await tx.select().from(customers).where(or(normalizedPhone ? eq(customers.normalizedPhone, normalizedPhone) : undefined, normalizedEmail ? eq(customers.normalizedEmail, normalizedEmail) : undefined)) : [];
  if (matches.length > 1) throw new SaleError(409, "order_rule", "El teléfono y el correo pertenecen a perfiles distintos. Elegí el cliente correcto antes de continuar.");
  if (matches[0]) return matches[0];
  const [created] = await tx.insert(customers).values({ id: createId ?? `CL-${randomUUID()}`, ...value, normalizedPhone, normalizedEmail, createdAt: now, updatedAt: now, updatedByEmail: email }).returning();
  return created;
}

export async function saveCustomer(db: Db, raw: unknown, email: string, now = Date.now()) {
  const input = z.object({ customerId: z.string().optional(), customer: CustomerInput, expectedVersion: z.number().optional(), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).optional() }).safeParse(raw);
  if (!input.success) throw new SaleError(400, "invalid_input", input.error.issues[0]?.message ?? "Revisá el cliente.");
  return db.transaction(async (tx) => {
    if (!input.data.customerId) {
      const createId = input.data.idempotencyKey ? `CL-${input.data.idempotencyKey}` : undefined;
      if (createId) {
        await lockKey(tx, `customer-profile:${createId}`);
        const [again] = await tx.select().from(customers).where(eq(customers.id, createId));
        if (again) { if (again.name !== input.data.customer.name || again.phone !== input.data.customer.phone || again.email !== input.data.customer.email || again.address !== input.data.customer.address || again.notes !== input.data.customer.notes) throw new SaleError(422, "idempotency_conflict", "Ese intento ya guardó otros datos de cliente."); return again; }
      }
      return resolveCustomer(tx, { customer: input.data.customer }, email, now, createId);
    }
    if (input.data.expectedVersion === undefined) return resolveCustomer(tx, { customerId: input.data.customerId }, email, now);
    await lockKey(tx, `customer-profile:${input.data.customerId}`);
    const [row] = await tx.select().from(customers).where(eq(customers.id, input.data.customerId));
    if (!row) throw new SaleError(404, "not_found", "Cliente no encontrado.");
    if (input.data.expectedVersion !== row.updatedAt) throw new SaleError(409, "stale", "El perfil cambió. Recargá antes de editarlo.");
    const value = input.data.customer;
    const normalizedPhone = phoneKey(value.phone); const normalizedEmail = value.email;
    if (normalizedPhone && normalizedPhone.length < 6) throw new SaleError(400, "invalid_input", "Revisá el teléfono del cliente.");
    for (const key of [normalizedPhone && `phone:${normalizedPhone}`, normalizedEmail && `email:${normalizedEmail}`].filter(Boolean).sort()) await lockKey(tx, `customer:${key}`);
    const collisions = await tx.select().from(customers).where(and(sql`${customers.id} <> ${row.id}`, or(normalizedPhone ? eq(customers.normalizedPhone, normalizedPhone) : undefined, normalizedEmail ? eq(customers.normalizedEmail, normalizedEmail) : undefined)));
    if ((normalizedPhone || normalizedEmail) && collisions.length) throw new SaleError(409, "order_rule", "Ese teléfono o correo ya está registrado en otro cliente.");
    const [updated] = await tx.update(customers).set({ ...value, normalizedPhone, normalizedEmail, updatedAt: Math.max(now, row.updatedAt + 1), updatedByEmail: email }).where(eq(customers.id, row.id)).returning();
    return updated;
  });
}

export async function listCustomers(db: Db, search = "") {
  const q = search.trim().slice(0, 100).replace(/[%_\\]/g, "");
  const digits = /^[+\d()\s-]+$/.test(q) ? phoneKey(q) : null;
  return db.select().from(customers).where(q ? or(ilike(customers.name, `%${q}%`), ilike(customers.phone, `%${q}%`), ilike(customers.email, `%${q}%`), digits ? ilike(customers.normalizedPhone, `%${digits}%`) : undefined) : undefined).orderBy(desc(customers.updatedAt), customers.name).limit(100);
}

/** Pedidos anteriores al registro de clientes. También conserva cancelados y entregados. */
export async function wholesaleOrdersWithoutCustomer(db: Db) {
  return db.select({ id: inquiries.id, name: inquiries.contactName, phone: inquiries.contactPhone, createdAt: inquiries.createdAt })
    .from(inquiries).where(and(eq(inquiries.orderKind, "mayorista"), isNull(inquiries.customerId)))
    .orderBy(inquiries.createdAt, inquiries.id).limit(100);
}

export async function createProfilesFromWholesaleOrders(db: Db, raw: unknown, email: string, now = Date.now()) {
  const input = z.object({ inquiryIds: z.array(z.string().min(1).max(100)).min(1).max(50) }).safeParse(raw);
  if (!input.success) throw new SaleError(400, "invalid_input", "Seleccioná entre 1 y 50 pedidos anteriores.");
  const result = { linked: 0, skipped: 0, errors: [] as Array<{ id: string; message: string }> };
  for (const id of [...new Set(input.data.inquiryIds)].sort()) {
    try {
      const linked = await db.transaction(async (tx) => {
        await lockKey(tx, `inquiry:${id}`); await lockKey(tx, `track:${id}`);
        const [order] = await tx.select().from(inquiries).where(eq(inquiries.id, id));
        if (!order || order.orderKind !== "mayorista") throw new SaleError(404, "not_found", "Pedido mayorista no encontrado.");
        if (order.customerId) return false;
        const phone = phoneKey(order.contactPhone);
        if (!order.contactName?.trim() || !phone || phone.length < 6) throw new SaleError(400, "invalid_input", "Revisá el nombre y teléfono o elegí un perfil desde el pedido.");
        const links = await tx.select({ sale: sales }).from(inquirySales).innerJoin(sales, eq(sales.id, inquirySales.saleId))
          .where(and(eq(inquirySales.inquiryId, id), eq(inquirySales.active, true)));
        const knownIds = [...new Set(links.map((l) => l.sale.customerId).filter((v): v is string => Boolean(v)))];
        if (knownIds.length > 1) throw new SaleError(409, "order_rule", "Las ventas vinculadas tienen clientes distintos. Revisá el pedido antes de asociarlo.");
        const customer = await resolveCustomer(tx, knownIds.length ? { customerId: knownIds[0] } : { customer: { name: order.contactName, phone: order.contactPhone } }, email, now);
        if (!customer) throw new SaleError(400, "invalid_input", "Faltan datos del cliente.");
        await tx.update(inquiries).set({ customerId: customer.id }).where(eq(inquiries.id, id));
        for (const { sale } of links) if (!sale.customerId) await tx.update(sales).set({ customerId: customer.id }).where(eq(sales.id, sale.id));
        return true;
      });
      if (linked) result.linked++; else result.skipped++;
    } catch (error) {
      if (!(error instanceof SaleError)) throw error;
      result.errors.push({ id, message: error.message });
    }
  }
  return result;
}

export async function creditBalances(db: Db | Tx, customerId: string) {
  const rows = await db.select({ currency: customerCreditEntries.currency, amount: sql<string>`sum(${customerCreditEntries.amountMinor})` }).from(customerCreditEntries).where(eq(customerCreditEntries.customerId, customerId)).groupBy(customerCreditEntries.currency);
  return { ARS: Number(rows.find((r) => r.currency === "ARS")?.amount ?? 0), USD: Number(rows.find((r) => r.currency === "USD")?.amount ?? 0) };
}

export async function assignOrderCustomer(db: Db, inquiryId: string, raw: { customerId?: string | null; customer?: CustomerDraft | null }, email: string, now = Date.now()) {
  return db.transaction(async (tx) => {
    await lockKey(tx, `inquiry:${inquiryId}`); await lockKey(tx, `track:${inquiryId}`);
    const [order] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    if (!order) throw new SaleError(404, "not_found", "Pedido no encontrado.");
    const customer = await resolveCustomer(tx, raw, email, now);
    if (!customer) throw new SaleError(400, "invalid_input", "Elegí o cargá un cliente.");
    if (order.customerId && order.customerId !== customer.id) {
      const [movement] = await tx.select({ id: customerCreditEntries.id }).from(customerCreditEntries).where(or(eq(customerCreditEntries.sourceInquiryId, inquiryId), eq(customerCreditEntries.targetInquiryId, inquiryId))).limit(1);
      if (movement) throw new SaleError(409, "order_rule", "Este pedido tiene movimientos de saldo. No se puede cambiar de cliente sin revertirlos.");
    }
    await tx.update(inquiries).set({ customerId: customer.id }).where(eq(inquiries.id, inquiryId));
    const links = await tx.select().from(inquirySales).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true)));
    for (const link of links) await tx.update(sales).set({ customerId: customer.id }).where(eq(sales.id, link.saleId));
    return customer;
  });
}

export async function customerDetail(db: Db, id: string) {
  const [customer] = await db.select().from(customers).where(eq(customers.id, id));
  if (!customer) return null;
  const [orders, saleRows, entries, balances, lost] = await Promise.all([
    db.select({ inquiry: inquiries, track: orderTracks }).from(inquiries).leftJoin(orderTracks, eq(orderTracks.inquiryId, inquiries.id)).where(eq(inquiries.customerId, id)).orderBy(desc(inquiries.createdAt)),
    db.select().from(sales).where(eq(sales.customerId, id)).orderBy(desc(sales.createdAt)),
    db.select().from(customerCreditEntries).where(eq(customerCreditEntries.customerId, id)).orderBy(desc(customerCreditEntries.occurredAt), desc(customerCreditEntries.createdAt)),
    creditBalances(db, id), db.select().from(orderLosses).where(and(eq(orderLosses.customerId, id), isNull(orderLosses.voidedAt))).orderBy(desc(orderLosses.occurredAt)),
  ]);
  const orderIds = orders.map((o) => o.inquiry.id);
  const [payments, refunds, lines, soldLines, linked] = await Promise.all([
    db.select().from(orderPayments).where(and(inArray(orderPayments.inquiryId, orderIds), eq(orderPayments.status, "confirmado"))),
    db.select().from(orderRefunds).where(and(inArray(orderRefunds.inquiryId, orderIds), eq(orderRefunds.status, "reintegrado"))),
    db.select().from(inquiryLines).where(inArray(inquiryLines.inquiryId, orderIds)),
    db.select().from(saleLines).where(inArray(saleLines.saleId, saleRows.map((s) => s.id))),
    db.select().from(inquirySales).where(and(or(inArray(inquirySales.inquiryId, orderIds), inArray(inquirySales.saleId, saleRows.map((s) => s.id))), eq(inquirySales.active, true))),
  ]);
  const spent = { ARS: 0, USD: 0 };
  for (const p of payments.filter((p) => p.creditEntryId === null)) spent[p.currency === "USD" ? "USD" : "ARS"] += p.currency === "USD" ? p.amountUsdMinor ?? 0 : p.amountMinor;
  for (const sale of saleRows.filter((s) => s.status === "registrada" && !linked.some((l) => l.saleId === s.id))) spent[sale.totalUsdMinor !== null ? "USD" : "ARS"] += sale.totalUsdMinor ?? sale.totalMinor;
  const paidArsEquivalent = payments.filter((p) => p.creditEntryId === null).reduce((n, p) => n + p.amountMinor, 0) + saleRows.filter((s) => s.status === "registrada" && !linked.some((l) => l.saleId === s.id)).reduce((n, s) => n + s.totalMinor, 0) - refunds.reduce((n, r) => n + r.amountMinor, 0);
  const settledOrders = orders.map((o) => ({ ...o, paid: payments.filter((p) => p.inquiryId === o.inquiry.id).reduce((n, p) => n + p.amountMinor, 0) - entries.filter((e) => e.sourceInquiryId === o.inquiry.id).reduce((n, e) => n + e.arsMinor, 0) }));
  return { customer, orders: settledOrders, paidArsEquivalent, sales: saleRows, entries, balances, spent, refunds, lines, saleLines: soldLines, losses: lost };
}
