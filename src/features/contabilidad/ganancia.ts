import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { accountingExpenses, cardCharges, cardMatches } from "@/db/schema";
import { usdToArsExactMinor } from "@/features/fx/convert";
import { getEffectiveRate } from "@/features/fx/service";
import { activeExpense } from "./active-expense";
import { accountingDateFilter, accountingDay, type AccountingPeriod } from "./period";

export type CashSpending = {
  /** Tarjeta: gastos registrados con tarjeta + consumos del negocio del resumen que todavía no son un gasto. */
  cardMinor: number;
  /** Consumos en dólares que no se pudieron pasar a pesos por falta de cotización. */
  unconverted: number;
};

/**
 * Ganancia general (regla del dueño, 23/12/2026) = facturado − gastos de tarjeta del negocio. No resta gastos extra (efectivo, transferencia) ni costos de producto.
 * Solo LEE: no crea gastos ni toca la conciliación. No cuenta cargos personales, descartados, pagos del resumen ni saldos anteriores,
 * y un cargo que ya tiene su gasto (creado o vinculado) se cuenta una sola vez, por el gasto.
 */
export async function cashSpending(db: Db, period: AccountingPeriod = {}): Promise<CashSpending> {
  const [expenses, charges, { rate10k }] = await Promise.all([
    db.select({ n: sql<string>`coalesce(sum(${accountingExpenses.amountMinor}), 0)` }).from(accountingExpenses)
      .where(and(activeExpense, eq(accountingExpenses.paymentMethod, "tarjeta"), accountingDateFilter(accountingDay(sql`${accountingExpenses.spentAt}`), period))),
    db.select({ currency: cardCharges.currency, amount: cardCharges.amountMinor }).from(cardCharges).where(and(
      eq(cardCharges.personal, false), isNull(cardCharges.discardedAt), isNull(cardCharges.createdExpenseId),
      inArray(cardCharges.kind, ["consumo", "cuota", "impuesto", "comision", "devolucion"]),
      sql`not exists (select 1 from ${cardMatches} where ${cardMatches.chargeId} = ${cardCharges.id} and ${cardMatches.decision} = 'confirmado' and ${cardMatches.undoneAt} is null)`,
      accountingDateFilter(sql`${cardCharges.occurredOn}::date`, period),
    )),
    getEffectiveRate(db),
  ]);
  let cardMinor = Number(expenses[0].n), unconverted = 0;
  for (const c of charges) {
    if (c.currency !== "USD") cardMinor += c.amount;
    else if (rate10k) cardMinor += Math.sign(c.amount) * usdToArsExactMinor(Math.abs(c.amount), rate10k);
    else unconverted++;
  }
  return { cardMinor, unconverted };
}
