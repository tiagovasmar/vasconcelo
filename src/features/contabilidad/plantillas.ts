import { createHash } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { accountingAccounts, accountingExpenses, adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { registerManualExpense } from "./ledger";

/**
 * Gastos que se repiten (hosting, publicidad, embalaje…): una plantilla guarda concepto, categoría, cuenta e importe habitual, y «Cargar este mes»
 * registra el gasto con el circuito de siempre (`registerManualExpense`). La clave del gasto sale de la plantilla y del mes: cargar dos veces el
 * mismo mes no duplica nada. Las plantillas viven en `admin_settings` (sin tablas nuevas).
 */
const KEY = "expense_templates";
const CATEGORIES = ["general", "publicidad", "mercaderia", "envio", "impuestos"] as const;

const Template = z.object({
  id: z.string().regex(/^PL[A-F0-9]{8}$/),
  description: z.string().trim().min(1).max(200),
  category: z.enum(CATEGORIES),
  accountId: z.string().min(2).max(40),
  /** Moneda del gasto (pesos o dólares). Las plantillas anteriores no la tenían: son en pesos. */
  currency: z.enum(["ARS", "USD"]).default("ARS"),
  /** Importe habitual en centavos de esa moneda; null = varía cada mes (se escribe al cargar). */
  amountMinor: z.number().int().positive().max(100_000_000_000).nullable(),
  /** Día del mes en que suele pagarse (1–28), para proponer la fecha. */
  day: z.number().int().min(1).max(28).nullable(),
  note: z.string().trim().max(300).nullable(),
});
export type ExpenseTemplate = z.infer<typeof Template>;

const monthKey = (month: string) => month.replace("-", "");
export const templateExpenseId = (templateId: string, month: string) => `plantilla-${templateId}-${monthKey(month)}`;
const arMonth = (ms: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(ms).slice(0, 7);

async function read(db: Db): Promise<ExpenseTemplate[]> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, KEY));
  if (!row) return [];
  try {
    const parsed = z.array(Template).safeParse(JSON.parse(row.value));
    return parsed.success ? parsed.data : [];
  } catch { return []; }
}
async function write(db: Db, list: ExpenseTemplate[], email: string) {
  const value = JSON.stringify(list);
  const now = Date.now();
  await db.insert(adminSettings).values({ key: KEY, value, updatedAt: now, updatedByEmail: email }).onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: now, updatedByEmail: email } });
}

/** Plantillas con el estado del mes elegido: si ya se cargó y con qué importe. */
export async function listTemplates(db: Db, month = arMonth(Date.now())) {
  const list = await read(db);
  const ids = list.map((t) => templateExpenseId(t.id, month));
  const loaded = ids.length ? await db.select({ id: accountingExpenses.id, amountMinor: accountingExpenses.amountMinor, method: accountingExpenses.paymentMethod }).from(accountingExpenses).where(inArray(accountingExpenses.id, ids)) : [];
  const byId = new Map(loaded.map((e) => [e.id, e]));
  return list.map((t) => ({ ...t, month, loaded: byId.get(templateExpenseId(t.id, month)) ?? null }));
}

export async function saveTemplate(db: Db, body: unknown, email: string) {
  const parsed = z.object({
    description: z.string().trim().min(1).max(200), category: z.enum(CATEGORIES), accountId: z.string().min(2).max(40), currency: z.enum(["ARS", "USD"]).default("ARS"),
    amountMinor: z.number().int().positive().max(100_000_000_000).optional().nullable(), day: z.number().int().min(1).max(28).optional().nullable(), note: z.string().trim().max(300).optional().nullable(),
  }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá el concepto, la categoría, la cuenta y el día (1 a 28).");
  const v = parsed.data;
  const [account] = await db.select().from(accountingAccounts).where(eq(accountingAccounts.id, v.accountId));
  if (!account || !account.active) throw new SaleError(400, "invalid_input", "Elegí una cuenta activa.");
  const list = await read(db);
  if (list.length >= 40) throw new SaleError(409, "order_rule", "Ya hay 40 plantillas: borrá alguna que no uses.");
  const id = `PL${createHash("sha256").update(`${v.description}|${v.category}|${v.accountId}|${Date.now()}|${Math.random()}`).digest("hex").slice(0, 8).toUpperCase()}`;
  list.push({ id, description: v.description, category: v.category, accountId: v.accountId, currency: v.currency, amountMinor: v.amountMinor ?? null, day: v.day ?? null, note: v.note || null });
  await write(db, list, email);
  return { templateId: id };
}

/** Borrar la plantilla no toca los gastos ya cargados con ella. */
export async function deleteTemplate(db: Db, body: unknown, email: string) {
  const parsed = z.object({ templateId: z.string().regex(/^PL[A-F0-9]{8}$/) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Plantilla inválida.");
  const list = await read(db);
  await write(db, list.filter((t) => t.id !== parsed.data.templateId), email);
  return { deleted: true };
}

export async function loadTemplate(db: Db, body: unknown, email: string) {
  const parsed = z.object({
    templateId: z.string().regex(/^PL[A-F0-9]{8}$/), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    spentAt: z.number().int().min(0), amountMinor: z.number().int().positive().max(100_000_000_000).optional().nullable(), pending: z.boolean().default(false),
    rateText: z.string().trim().max(30).optional().nullable(),
  }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá la fecha y el importe.");
  const v = parsed.data;
  if (arMonth(v.spentAt) !== v.month) throw new SaleError(400, "invalid_input", "La fecha tiene que ser del mismo mes que estás cargando.");
  const t = (await read(db)).find((x) => x.id === v.templateId);
  if (!t) throw new SaleError(404, "not_found", "La plantilla no existe.");
  const amountMinor = v.amountMinor ?? t.amountMinor;
  if (!amountMinor) throw new SaleError(400, "invalid_input", "Este gasto varía cada mes: escribí el importe.");
  const expenseId = templateExpenseId(t.id, v.month);
  const [existing] = await db.select({ id: accountingExpenses.id }).from(accountingExpenses).where(eq(accountingExpenses.id, expenseId));
  if (existing) return { replayed: true, expenseId };
  await registerManualExpense(db, { idempotencyKey: expenseId, spentAt: v.spentAt, amountMinor, currency: t.currency, rateText: v.rateText, description: t.description, category: t.category, accountId: t.accountId, note: t.note, pending: v.pending }, email);
  return { replayed: false, expenseId };
}
