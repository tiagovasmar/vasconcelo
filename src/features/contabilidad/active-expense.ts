import { sql } from "drizzle-orm";
import { accountingExpenses, cardCharges } from "@/db/schema";

// La exclusión es reversible. Desvincular un gasto independiente no lo anula.
export const removedReason = "Gasto quitado del ciclo y del balance";
export const activeExpense = sql`not exists (
  select 1 from ${cardCharges}
  where ${cardCharges.createdExpenseId} = ${accountingExpenses.id}
  and ${cardCharges.discardedAt} is not null
  and ${cardCharges.discardReason} = ${removedReason}
)`;
