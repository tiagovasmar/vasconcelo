import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import {
  accountingExpenses, cardAccounts, cardAiProposals, cardAiReadings, cardCharges, cardCycleFiles, cardCycles, cardImports, cardMatches, expenseDetails, importDisbursements,
} from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { getReceiptStore } from "@/server/receipt-store";
import { removedReason } from "./active-expense";

/**
 * Eliminar un ciclo de tarjeta (por ejemplo, uno creado con fechas equivocadas o duplicado).
 * Borra el ciclo y todo lo que es SOLO de la conciliación: archivos (también del almacén privado), lecturas y propuestas de IA,
 * filas importadas y vínculos. La tarjeta no se borra.
 *
 * Contabilidad:
 * - Los gastos creados desde el ciclo que siguen en el balance NO se borran: quedan en Contabilidad como cualquier otro gasto.
 * - Los gastos creados desde el ciclo que el dueño ya había QUITADO del balance («Quitar del ciclo y del balance») se borran junto con el ciclo:
 *   la marca que los dejaba fuera vive en el ciclo, y sin ella volverían a sumar. El balance no cambia.
 * - Si uno de esos gastos quitados está usado en otro lado (una compra u otro ciclo), no se borra nada y se explica qué revisar.
 */
const Input = z.object({ cycleId: z.string().min(3).max(40) });

type Plan = {
  cycle: typeof cardCycles.$inferSelect; cardAlias: string;
  files: Array<{ id: string; storageKey: string }>; charges: number; proposals: number; readings: number; matches: number;
  keptExpenses: Array<{ id: string; description: string; amountMinor: number; spentAt: number }>;
  removedExpenses: Array<{ id: string; description: string; amountMinor: number }>;
  blocked: string | null;
};

async function plan(tx: Db | Tx, cycleId: string): Promise<Plan | null> {
  const [cycle] = await tx.select().from(cardCycles).where(eq(cardCycles.id, cycleId));
  if (!cycle) return null;
  const [card] = await tx.select().from(cardAccounts).where(eq(cardAccounts.id, cycle.cardId));
  const files = await tx.select({ id: cardCycleFiles.id, storageKey: cardCycleFiles.storageKey }).from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, cycleId));
  const charges = await tx.select().from(cardCharges).where(eq(cardCharges.cycleId, cycleId));
  const proposals = await tx.select({ id: cardAiProposals.id }).from(cardAiProposals).where(eq(cardAiProposals.cycleId, cycleId));
  const readings = await tx.select({ id: cardAiReadings.id }).from(cardAiReadings).where(eq(cardAiReadings.cycleId, cycleId));
  const matches = await tx.select({ id: cardMatches.id }).from(cardMatches).where(eq(cardMatches.cycleId, cycleId));

  const created = charges.filter((c) => c.createdExpenseId);
  const removedIds = created.filter((c) => c.discardedAt !== null && c.discardReason === removedReason).map((c) => c.createdExpenseId!);
  const keptIds = created.map((c) => c.createdExpenseId!).filter((id) => !removedIds.includes(id));
  const expenses = created.length ? await tx.select().from(accountingExpenses).where(inArray(accountingExpenses.id, created.map((c) => c.createdExpenseId!))) : [];
  const pick = (ids: string[]) => expenses.filter((e) => ids.includes(e.id));

  let blocked: string | null = null;
  if (removedIds.length) {
    const [purchase] = await tx.select({ id: importDisbursements.expenseId }).from(importDisbursements).where(inArray(importDisbursements.expenseId, removedIds));
    const [otherMatch] = await tx.select({ id: cardMatches.id }).from(cardMatches).where(and(inArray(cardMatches.expenseId, removedIds), ne(cardMatches.cycleId, cycleId)));
    const [otherProposal] = await tx.select({ id: cardAiProposals.id }).from(cardAiProposals).where(and(inArray(cardAiProposals.expenseId, removedIds), ne(cardAiProposals.cycleId, cycleId)));
    if (purchase) blocked = "Uno de los gastos que quitaste del balance desde este ciclo está asignado a una compra. Revisá esa compra antes de eliminar el ciclo.";
    else if (otherMatch || otherProposal) blocked = "Uno de los gastos que quitaste del balance desde este ciclo está vinculado en otro ciclo. Deshacé ese vínculo antes de eliminar este ciclo.";
  }
  return {
    cycle, cardAlias: card ? `${card.alias}${card.last4 ? ` ·${card.last4}` : ""}` : cycle.cardId,
    files, charges: charges.length, proposals: proposals.length, readings: readings.length, matches: matches.length,
    keptExpenses: pick(keptIds).map((e) => ({ id: e.id, description: e.description, amountMinor: e.amountMinor, spentAt: e.spentAt })),
    removedExpenses: pick(removedIds).map((e) => ({ id: e.id, description: e.description, amountMinor: e.amountMinor })),
    blocked,
  };
}

/** Lo que se va a borrar y lo que queda, para mostrarlo antes de confirmar. No modifica nada. */
export async function previewCycleDeletion(db: Db, body: unknown) {
  const parsed = Input.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí el ciclo a eliminar.");
  const p = await plan(db, parsed.data.cycleId);
  if (!p) throw new SaleError(404, "not_found", "Ese ciclo ya no existe.");
  return {
    cycleId: p.cycle.id, card: p.cardAlias, startsOn: p.cycle.startsOn, endsOn: p.cycle.endsOn,
    files: p.files.length, charges: p.charges, proposals: p.proposals, readings: p.readings, matches: p.matches,
    keptExpenses: p.keptExpenses, removedExpenses: p.removedExpenses, blocked: p.blocked,
  };
}

/** Elimina el ciclo. Reintentar sobre un ciclo ya eliminado responde `alreadyDeleted` (no es un error). */
export async function deleteCycle(db: Db, body: unknown) {
  const parsed = Input.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí el ciclo a eliminar.");
  const { cycleId } = parsed.data;
  const done = await db.transaction(async (tx) => {
    await lockKey(tx, `card-cycle:${cycleId}`);
    const p = await plan(tx, cycleId);
    if (!p) return null;
    if (p.blocked) throw new SaleError(409, "already_linked", p.blocked);
    for (const e of p.removedExpenses) { await lockKey(tx, `card-expense:${e.id}`); await lockKey(tx, `import-disbursement:${e.id}`); }
    // Orden por las referencias: propuestas → lecturas → vínculos → filas → importaciones → archivos → gastos quitados → ciclo.
    await tx.delete(cardAiProposals).where(eq(cardAiProposals.cycleId, cycleId));
    await tx.delete(cardAiReadings).where(eq(cardAiReadings.cycleId, cycleId));
    await tx.delete(cardMatches).where(eq(cardMatches.cycleId, cycleId));
    await tx.delete(cardCharges).where(eq(cardCharges.cycleId, cycleId));
    await tx.delete(cardImports).where(eq(cardImports.cycleId, cycleId));
    await tx.delete(cardCycleFiles).where(eq(cardCycleFiles.cycleId, cycleId));
    const removed = p.removedExpenses.map((e) => e.id);
    if (removed.length) {
      await tx.delete(expenseDetails).where(inArray(expenseDetails.expenseId, removed));
      await tx.delete(accountingExpenses).where(inArray(accountingExpenses.id, removed));
    }
    await tx.delete(cardCycles).where(eq(cardCycles.id, cycleId));
    return p;
  });
  if (!done) return { deleted: true, alreadyDeleted: true };
  // Los archivos se borran del almacén privado después de confirmar en la base: si uno falla queda huérfano (privado), nunca un ciclo a medias.
  let storageErrors = 0;
  const store = getReceiptStore();
  for (const f of done.files) {
    try { await store.remove(f.storageKey); } catch (e) { storageErrors++; console.error("[tarjetas/eliminar-ciclo] no se pudo borrar del almacén", f.storageKey, e); }
  }
  return { deleted: true, alreadyDeleted: false, files: done.files.length, charges: done.charges, proposals: done.proposals, keptExpenses: done.keptExpenses.length, removedExpenses: done.removedExpenses.length, storageErrors };
}
