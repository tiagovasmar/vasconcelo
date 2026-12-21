import { beforeEach, describe, expect, it } from "vitest";
import { contentSchema, validHref, validImage } from "@/features/admin/storefront-content";
import { parseArAmount, parseStatementText } from "@/features/contabilidad/card-parse";
import { allMovements, filterMovements, movementsCsv, registerManualExpense, registerTransfer, totalsByCurrency } from "@/features/contabilidad/ledger";
import { reviewCharge, confirmMatch, createCard, createCycle, cycleComparison, importCharges, registerExpenseFromCharge } from "@/features/contabilidad/tarjetas";
import { profitReport } from "@/features/costos/service";
import { registerSaleDocument, registerSalePayment, saleBilling } from "@/features/facturacion/service";
import { registerSale } from "@/features/sales/service";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const email = actor.email;
let db: TestDb;
let n = 0;
const key = () => `prueba-tanda-dic-${String(++n).padStart(8, "0")}`;
const day = Date.parse("2026-12-05T12:00:00-03:00");

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  n = 0;
});

async function sale100k() {
  const { sale } = await registerSale(db, { items: [{ productId: "storm-sobre", quantity: 1, unitPriceMinor: 10_000_000 }], paymentMethod: "transferencia", idempotencyKey: key() }, actor);
  return sale;
}
const totals = async () => (await profitReport(db)).totals;
const movementTotals = async () => totalsByCurrency(filterMovements(await allMovements(db), {}));

describe("cobros en partes y comprobantes", () => {
  it("seña + saldo, sin pasarse del total, y registrar el comprobante no vuelve a sumar el ingreso", async () => {
    const sale = await sale100k();
    const pay = (kind: "sena" | "saldo", amountMinor: number, k = key()) => registerSalePayment(db, { saleId: sale.id, idempotencyKey: k, kind, method: "transferencia", amountMinor, paidAt: day }, email);
    const k1 = key();
    const first = await pay("sena", 3_000_000, k1);
    expect(first).toMatchObject({ collectedMinor: 3_000_000, pendingMinor: 7_000_000 });
    expect((await pay("sena", 3_000_000, k1)).replayed).toBe(true); // mismo envío: no duplica
    expect((await saleBilling(db, sale.id))!.collection).toMatchObject({ mode: "partes", collectedMinor: 3_000_000, pendingMinor: 7_000_000 });
    await expect(pay("saldo", 8_000_000)).rejects.toMatchObject({ status: 409 });

    const before = { report: await totals(), cash: await movementTotals() };
    await registerSaleDocument(db, { saleId: sale.id, idempotencyKey: key(), origin: "externo", docType: "Factura C", number: "0001-00000042", issuedAt: day }, email);
    expect(await totals()).toEqual(before.report);
    expect(await movementTotals()).toEqual(before.cash);
    // un segundo comprobante exige motivo (reemplazo), nunca se suma otro
    await expect(registerSaleDocument(db, { saleId: sale.id, idempotencyKey: key(), origin: "interno", issuedAt: day }, email)).rejects.toMatchObject({ status: 409 });
    await registerSaleDocument(db, { saleId: sale.id, idempotencyKey: key(), origin: "interno", issuedAt: day, replaceReason: "Se emite documento interno" }, email);
    const billing = (await saleBilling(db, sale.id))!;
    expect(billing.documents.filter((d) => d.status === "vigente")).toHaveLength(1);
    expect(billing.documents.find((d) => d.status === "vigente")!.number).toBe("DI-000001");
    expect(await totals()).toEqual(before.report);

    await pay("saldo", 7_000_000);
    expect((await saleBilling(db, sale.id))!.collection).toMatchObject({ collectedMinor: 10_000_000, pendingMinor: 0 });
  });

  it("una venta vieja sin plan de cobros sigue como estaba (cobrada al registrarse)", async () => {
    const sale = await sale100k();
    const row = (await profitReport(db)).rows.find((r) => r.ref === sale.id)!;
    expect(row.outstandingMinor).toBe(0);
  });
});

describe("libro de movimientos", () => {
  it("una transferencia entre cuentas propias no cambia ingresos ni egresos y el CSV coincide con la pantalla", async () => {
    await registerManualExpense(db, { idempotencyKey: key(), spentAt: day, amountMinor: 800_000, description: "Cinta de embalar", category: "general", accountId: "banco-ars" }, email);
    const before = await movementTotals();
    const k = key();
    await registerTransfer(db, { idempotencyKey: k, fromAccountId: "banco-ars", toAccountId: "caja-ars", amountFromMinor: 2_000_000, occurredAt: day }, email);
    expect((await registerTransfer(db, { idempotencyKey: k, fromAccountId: "banco-ars", toAccountId: "caja-ars", amountFromMinor: 2_000_000, occurredAt: day }, email)).replayed).toBe(true);
    const after = await movementTotals();
    expect(after.ARS.income).toBe(before.ARS.income);
    expect(after.ARS.expense).toBe(before.ARS.expense);
    await expect(registerTransfer(db, { idempotencyKey: key(), fromAccountId: "banco-ars", toAccountId: "caja-usd", amountFromMinor: 100_000, occurredAt: day }, email)).rejects.toMatchObject({ status: 400 });

    const list = filterMovements(await allMovements(db), {});
    const csv = movementsCsv(list, new Map());
    expect(csv).toContain("Total egresos ARS;;;;ARS;-8000,00");
    expect(csv).toContain("Transferencias entre cuentas ARS (neto);;;;ARS;0,00");
    expect(csv).toContain("Neto ARS;;;;ARS;-8000,00");
  });
});

describe("conciliación de tarjeta", () => {
  it("importar y vincular no tocan la contabilidad; «Registrar este gasto» crea un solo gasto", async () => {
    await registerManualExpense(db, { idempotencyKey: "gasto-instagram-0001", spentAt: day, amountMinor: 5_000_000, description: "Publicidad Instagram", category: "publicidad", accountId: "tarjeta-credito-ars" }, email);
    const { cardId } = await createCard(db, { alias: "Visa negocio", last4: "4242" });
    await expect(createCard(db, { alias: "4111 1111 1111 1111" })).rejects.toMatchObject({ status: 400 });
    const { cycleId } = await createCycle(db, { idempotencyKey: key(), cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, email);
    const rows = [
      { occurredOn: "2026-12-05", description: "META ADS", amountMinor: 5_200_000, currency: "ARS", kind: "consumo" },
      { occurredOn: "2026-12-07", description: "SPOTIFY", amountMinor: 300_000, currency: "ARS", kind: "consumo" },
    ];
    const before = { report: await totals(), cash: await movementTotals() };
    await importCharges(db, { cycleId, idempotencyKey: key(), rows }, email);
    const manual={cycleId,accountId:"tarjeta-credito-ars",idempotencyKey:key(),spentAt:Date.parse("2026-12-07T15:00:00Z"),currency:"ARS",category:"general",amountMinor:300000,description:"Mismo monto"};
    await expect(registerManualExpense(db,manual,email)).rejects.toMatchObject({code:"duplicate"});
    const twin={...rows[1],description:"OTRO NOMBRE"};
    await expect(importCharges(db,{cycleId,idempotencyKey:key(),rows:[twin]},email)).rejects.toMatchObject({code:"duplicate"});
    const other={...twin,amountMinor:12345};
    await expect(importCharges(db,{cycleId,idempotencyKey:key(),rows:[other,{...other,description:"OTRO"}]},email)).rejects.toMatchObject({details:{duplicates:[1]}});
    // captura superpuesta: avisa en vez de duplicar
    await expect(importCharges(db, { cycleId, idempotencyKey: key(), rows: [rows[1]] }, email)).rejects.toMatchObject({ status: 409, code: "duplicate" });
    await expect(importCharges(db, { cycleId, idempotencyKey: key(), rows: [{ ...rows[0], description: "PAGO 4111111111111111" }] }, email)).rejects.toMatchObject({ status: 400 });

    const cmp = (await cycleComparison(db, cycleId))!;
    const meta = cmp.charges.find((c) => c.description === "META ADS")!;
    const spotify = cmp.charges.find((c) => c.description === "SPOTIFY")!;
    expect(cmp.suggestions.find((s) => s.chargeId === meta.id)?.expenseId).toBe("gasto-instagram-0001");
    await confirmMatch(db, { cycleId, chargeIds: [meta.id], expenseId: "gasto-instagram-0001" }, email);
    expect(await totals()).toEqual(before.report);
    expect(await movementTotals()).toEqual(before.cash);
    const ars = (await cycleComparison(db, cycleId))!.totals.find((t) => t.currency === "ARS")!;
    expect(ars.differences).toBe(200_000);

    const body = { cycleId, chargeId: spotify.id, description: "Spotify del local", category: "general", spentAt: day };
    const a = await registerExpenseFromCharge(db, body, email);
    const b = await registerExpenseFromCharge(db, body, email);
    expect(b).toEqual({ replayed: true, expenseId: a.expenseId });
    const cash = await movementTotals();
    expect(cash.ARS.expense - before.cash.ARS.expense).toBe(300_000);
    await expect(reviewCharge(db,{...body,decision:"remove",chargeId:meta.id})).rejects.toMatchObject({code:"already_linked"});
    await reviewCharge(db,{...body,decision:"remove"});
    await reviewCharge(db,{...body,decision:"remove"});
    expect(await movementTotals()).toEqual(before.cash);
    expect(await totals()).toEqual(before.report);
    expect((await cycleComparison(db,cycleId))!.expenses.some(e=>e.id===a.expenseId)).toBe(false);
    await reviewCharge(db,{...body,decision:"restore"});
    expect(await movementTotals()).toEqual(cash);
    expect((await cycleComparison(db,cycleId))!.confirmed.some(m=>m.expenseId===a.expenseId)).toBe(true);
    await registerManualExpense(db,{...manual,allowDuplicate:true},email);
    expect((await cycleComparison(db,cycleId))!.charges).toHaveLength(3);
    expect((await movementTotals()).ARS.expense-cash.ARS.expense).toBe(300000);
  });

  it("los importes dudosos no se completan y los números largos se ocultan", () => {
    expect(parseArAmount("12.45")).toEqual({ minor: null, doubtful: true });
    expect(parseArAmount("52.000,00").minor).toBe(5_200_000);
    const [row] = parseStatementText("05/12/2026 COMPRA 4111111111111111 52.000,00");
    expect(row.description).not.toMatch(/\d{12,}/);
  });
});

describe("contenido editable de la tienda", () => {
  it("rechaza enlaces inseguros e imágenes que no están en el proyecto", () => {
    expect(validHref("/como-comprar")).toBe(true);
    expect(validHref("javascript:alert(1)")).toBe(false);
    expect(validImage("/images/no-existe.webp")).toBe(false);
    expect(contentSchema.safeParse({ announcement: { enabled: true, primary: "Hola", secondary: "", href: "javascript:alert(1)" } }).success).toBe(false);
  });
});
