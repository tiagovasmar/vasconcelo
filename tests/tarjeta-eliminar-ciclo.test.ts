import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountingExpenses, cardAccounts, cardAiProposals, cardCharges, cardCycleFiles, cardCycles, cardMatches } from "@/db/schema";
import { deleteCycle, previewCycleDeletion } from "@/features/contabilidad/borrar-ciclo";
import { readFileWithAi } from "@/features/contabilidad/lectura-ia";
import type { StatementReader } from "@/features/contabilidad/lector-ia";
import { allMovements, filterMovements, registerManualExpense, totalsByCurrency } from "@/features/contabilidad/ledger";
import { createCard, createCycle, cycleComparison, importCharges, registerExpenseFromCharge, reviewCharge, uploadCycleFile } from "@/features/contabilidad/tarjetas";
import { profitReport } from "@/features/costos/service";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Eliminar un ciclo de tarjeta: borra lo de la conciliación, nunca cambia el balance por sorpresa. */
const email = "admin@example.test";
let db: TestDb;
let n = 0;
const key = () => `prueba-borrar-${String(++n).padStart(10, "0")}`;
const day = Date.parse("2026-12-05T12:00:00-03:00");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const cash = async () => totalsByCurrency(filterMovements(await allMovements(db), {}));
const report = async () => (await profitReport(db)).totals;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
  process.env.RECEIPTS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "tarjeta-borrar-"));
});

async function cycle(startsOn = "2026-11-26", endsOn = "2026-12-25") {
  const { cardId } = await createCard(db, { alias: "Visa negocio", last4: "4242" });
  const { cycleId } = await createCycle(db, { idempotencyKey: key(), cardId, startsOn, endsOn }, email);
  return { cardId, cycleId };
}

describe("eliminar un ciclo de tarjeta", () => {
  it("borra archivos (también del almacén), lecturas, propuestas y filas; la tarjeta y los otros ciclos quedan", async () => {
    const { cardId, cycleId } = await cycle();
    const { cycleId: other } = await cycle("2026-12-26", "2027-01-25");
    const shot = new File([Buffer.concat([PNG, Buffer.from("captura")])], "captura.png", { type: "image/png" });
    const { fileId } = await uploadCycleFile(db, cycleId, shot);
    await uploadCycleFile(db, other, new File([Buffer.concat([PNG, Buffer.from("captura")])], "captura.png", { type: "image/png" }));
    const reader = vi.fn<StatementReader>(async () => ({ model: "x", usage: { inputTokens: 1, outputTokens: 1 }, output: { is_financial_document: true, statement_total_ars: null, statement_total_usd: null, notes: null,
      rows: [{ kind: "consumo", occurred_on: "2026-12-02", posted_on: null, description: "META", merchant: null, installment_no: null, installment_total: null, amount: "1000.00", currency: "ARS", confidence: "alta", doubt: null, suggested_category: null }] } }));
    await readFileWithAi(db, { cycleId, fileId }, email, reader);
    await importCharges(db, { cycleId, idempotencyKey: key(), rows: [{ occurredOn: "2026-12-05", description: "SPOTIFY", amountMinor: 300_000, currency: "ARS", kind: "consumo" }] }, email);
    const [stored] = await db.select().from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, cycleId));
    expect(fs.existsSync(path.join(process.env.RECEIPTS_DIR!, stored.storageKey))).toBe(true);

    const preview = await previewCycleDeletion(db, { cycleId });
    expect(preview).toMatchObject({ files: 1, charges: 1, proposals: 1, keptExpenses: [], removedExpenses: [], blocked: null });
    const before = { cash: await cash(), report: await report() };
    expect(await deleteCycle(db, { cycleId })).toMatchObject({ deleted: true, alreadyDeleted: false, files: 1, charges: 1, proposals: 1, storageErrors: 0 });

    expect(await db.select().from(cardCycles).where(eq(cardCycles.id, cycleId))).toHaveLength(0);
    expect(await db.select().from(cardCharges).where(eq(cardCharges.cycleId, cycleId))).toHaveLength(0);
    expect(await db.select().from(cardAiProposals).where(eq(cardAiProposals.cycleId, cycleId))).toHaveLength(0);
    expect(fs.existsSync(path.join(process.env.RECEIPTS_DIR!, stored.storageKey))).toBe(false);
    expect(await db.select().from(cardAccounts).where(eq(cardAccounts.id, cardId))).toHaveLength(1);
    expect(await db.select().from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, other))).toHaveLength(1);
    expect({ cash: await cash(), report: await report() }).toEqual(before);
    // Reintento (por ejemplo, tras un corte de conexión): no es un error.
    expect(await deleteCycle(db, { cycleId })).toEqual({ deleted: true, alreadyDeleted: true });
    await expect(previewCycleDeletion(db, { cycleId })).rejects.toMatchObject({ status: 404 });
  });

  it("los gastos vigentes creados desde el ciclo quedan en Contabilidad; los que se habían quitado del balance no vuelven a sumar", async () => {
    const { cycleId } = await cycle();
    await importCharges(db, { cycleId, idempotencyKey: key(), rows: [
      { occurredOn: "2026-12-05", description: "SPOTIFY", amountMinor: 300_000, currency: "ARS", kind: "consumo" },
      { occurredOn: "2026-12-06", description: "CANVA", amountMinor: 450_000, currency: "ARS", kind: "consumo" },
    ] }, email);
    const charges = (await cycleComparison(db, cycleId))!.charges;
    const spotify = charges.find((c) => c.description === "SPOTIFY")!;
    const canva = charges.find((c) => c.description === "CANVA")!;
    const kept = await registerExpenseFromCharge(db, { cycleId, chargeId: spotify.id, description: "Spotify del local", category: "general", spentAt: day }, email);
    const quitado = await registerExpenseFromCharge(db, { cycleId, chargeId: canva.id, description: "Canva", category: "general", spentAt: day }, email);
    // Gasto cargado a mano desde el ciclo (también crea su fila): queda vigente.
    await registerManualExpense(db, { cycleId, idempotencyKey: key(), spentAt: Date.parse("2026-12-10T12:00:00-03:00"), amountMinor: 120_000, description: "Cinta", category: "general", accountId: "tarjeta-credito-ars" }, email);
    await reviewCharge(db, { cycleId, chargeId: canva.id, decision: "remove" });
    const before = { cash: await cash(), report: await report() };

    const preview = await previewCycleDeletion(db, { cycleId });
    expect(preview.keptExpenses.map((e) => e.id)).toContain(kept.expenseId);
    expect(preview.keptExpenses).toHaveLength(2);
    expect(preview.removedExpenses.map((e) => e.id)).toEqual([quitado.expenseId]);

    expect(await deleteCycle(db, { cycleId })).toMatchObject({ keptExpenses: 2, removedExpenses: 1 });
    expect(await db.select().from(accountingExpenses).where(eq(accountingExpenses.id, kept.expenseId))).toHaveLength(1);
    expect(await db.select().from(accountingExpenses).where(eq(accountingExpenses.id, quitado.expenseId))).toHaveLength(0);
    // El balance y los resultados quedan exactamente igual.
    expect({ cash: await cash(), report: await report() }).toEqual(before);
  });

  it("no borra nada si un gasto quitado del balance está vinculado en otro ciclo", async () => {
    const { cycleId } = await cycle();
    const { cycleId: other } = await cycle("2026-12-26", "2027-01-25");
    await importCharges(db, { cycleId, idempotencyKey: key(), rows: [{ occurredOn: "2026-12-05", description: "ENVIO", amountMinor: 300_000, currency: "ARS", kind: "consumo" }] }, email);
    await importCharges(db, { cycleId: other, idempotencyKey: key(), rows: [{ occurredOn: "2026-12-28", description: "ENVIO 2", amountMinor: 300_000, currency: "ARS", kind: "consumo" }] }, email);
    const [charge] = (await cycleComparison(db, cycleId))!.charges;
    const [otherCharge] = (await cycleComparison(db, other))!.charges;
    const created = await registerExpenseFromCharge(db, { cycleId, chargeId: charge.id, description: "Envío", category: "envio", spentAt: day }, email);
    await reviewCharge(db, { cycleId, chargeId: charge.id, decision: "remove" });
    // Situación defensiva (la pantalla no la permite): el gasto quitado quedó vinculado a una fila de otro ciclo.
    await db.insert(cardMatches).values({ cycleId: other, chargeId: otherCharge.id, expenseId: created.expenseId, decision: "rechazado", createdAt: Date.now(), createdByEmail: email });
    expect((await previewCycleDeletion(db, { cycleId })).blocked).toMatch(/otro ciclo/);
    await expect(deleteCycle(db, { cycleId })).rejects.toMatchObject({ status: 409 });
    expect(await db.select().from(cardCycles).where(eq(cardCycles.id, cycleId))).toHaveLength(1);
    expect(await db.select().from(cardCharges).where(eq(cardCharges.cycleId, cycleId))).toHaveLength(1);
  });
});
