import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { accountingExpenses, expenseDetails } from "@/db/schema";
import { defaultAccountFor } from "@/features/facturacion/service";
import { getEffectiveRate } from "@/features/fx/service";
import { SaleError } from "@/features/sales/errors";
import { pesosPerUnit10k } from "@/lib/rate-text";
import { registerExpense } from "./service";

export const EXPENSE_CURRENCY_OPTIONS = [{ value: "ARS", label: "Pesos (ARS)" }, { value: "USD", label: "Dólares (USD)" }];

export type ExpenseMoney = { amountMinor: number; currency: "ARS" | "USD"; amountUsdMinor: number | null; exchangeRate10k: number | null };

/**
 * Importe de un gasto en la moneda en que se pagó. En pesos queda igual; en dólares se guarda el importe en USD y la cotización usada, y el gasto
 * suma en pesos (para resultados y costos) con esa cotización: la que escribió el dueño o, si la dejó vacía, la vigente de la tienda.
 */
export async function expenseMoney(q: Db | Tx, body: unknown): Promise<ExpenseMoney> {
  const b = (body ?? {}) as Record<string, unknown>;
  const amount = b.amountMinor;
  if (typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) throw new SaleError(400, "invalid_input", "Escribí el importe del gasto.");
  const currency = b.currency === "USD" ? "USD" : b.currency == null || b.currency === "" || b.currency === "ARS" ? "ARS" : null;
  if (!currency) throw new SaleError(400, "invalid_input", "Elegí pesos o dólares.");
  if (currency === "ARS") return { amountMinor: amount, currency, amountUsdMinor: null, exchangeRate10k: null };
  const text = typeof b.rateText === "string" ? b.rateText.trim() : "";
  const typed = text ? pesosPerUnit10k(text) : null;
  if (text && !typed) throw new SaleError(400, "invalid_input", "Revisá la cotización (pesos por dólar).");
  const rate = typed ?? (await getEffectiveRate(q as Db)).rate10k;
  if (!rate) throw new SaleError(400, "invalid_input", "No hay cotización del dólar disponible: escribí cuántos pesos por dólar usaste.");
  const pesos = Number((BigInt(amount) * BigInt(rate) + 5_000n) / 10_000n);
  if (!Number.isSafeInteger(pesos) || pesos > 100_000_000_000) throw new SaleError(400, "invalid_input", "El importe convertido es demasiado alto.");
  return { amountMinor: pesos, currency, amountUsdMinor: amount, exchangeRate10k: rate };
}

/** Registra un gasto (circuito de siempre) aceptando pesos o dólares. Un reintento con la misma clave devuelve el mismo gasto aunque cambie la cotización. */
export async function registerExpenseInCurrency(tx: Db | Tx, body: unknown, email: string, extra: { accountId?: string | null; note?: string | null } = {}) {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.idempotencyKey === "string") {
    const [existing] = await tx.select({ id: accountingExpenses.id }).from(accountingExpenses).where(eq(accountingExpenses.id, b.idempotencyKey));
    if (existing) return { replayed: true };
  }
  const money = await expenseMoney(tx, body);
  const result = await registerExpense(tx, { ...b, amountMinor: money.amountMinor }, email);
  if (money.currency === "USD" || extra.accountId || extra.note) {
    const method = typeof b.paymentMethod === "string" && !b.pending ? b.paymentMethod : null;
    const accountId = extra.accountId ?? (money.currency === "USD" && method && method !== "tarjeta" ? defaultAccountFor(method, "USD") : null);
    await tx.insert(expenseDetails).values({ expenseId: String(b.idempotencyKey), accountId, note: extra.note || null, currency: money.currency, amountUsdMinor: money.amountUsdMinor, exchangeRate10k: money.exchangeRate10k }).onConflictDoNothing();
  }
  return result;
}
