import { beforeEach, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { accountingExpenses, cardCharges, costPurchases, importDisbursements } from "@/db/schema";
import { classifyCharges, createCard, createCycle, cycleComparison, importCharges, setChargeFlags, undoMatch } from "@/features/contabilidad/tarjetas";
import { openTestDb, type TestDb } from "./helpers/pg";

const email = "admin@example.test";
let db: TestDb;
let cycleId: string;
let ids: Record<string, number>;

beforeEach(async () => {
  db = await openTestDb({ max: 5 });
  const { cardId } = await createCard(db, { alias: "Visa negocio" });
  ({ cycleId } = await createCycle(db, { idempotencyKey: "prueba-clasificar-ciclo", cardId, startsOn: "2026-11-26", endsOn: "2026-12-25" }, email));
  const row = (description: string, amountMinor: number, kind = "consumo") => ({ occurredOn: "2026-12-02", description, amountMinor, currency: "ARS", kind });
  await importCharges(db, { cycleId, idempotencyKey: "prueba-clasificar-filas", rows: [row("TAOBAO", 100_000), row("FEDEX", 24_000), row("ALIBABA", 30_000), row("PAGO RECIBIDO", -50_000, "pago")] }, email);
  ids = Object.fromEntries((await db.select().from(cardCharges)).map((c) => [c.description, c.id]));
});
const classify = (names: string[], category: string) => classifyCharges(db, { cycleId, chargeIds: names.map((n) => ids[n]), category }, email);
const saved = async () => Object.fromEntries((await db.select().from(accountingExpenses)).map((e) => [e.description, e.category]));

it("marca varias líneas de una vez y repetirlo no duplica", async () => {
  expect(await classify(["TAOBAO", "ALIBABA"], "mercaderia")).toEqual({ registered: 2, changed: 0, replayed: false });
  await classify(["FEDEX"], "impuestos");
  expect(await saved()).toEqual({ TAOBAO: "mercaderia", ALIBABA: "mercaderia", FEDEX: "impuestos" });
  expect((await classify(["TAOBAO", "ALIBABA"], "mercaderia")).replayed).toBe(true);
  expect(await db.select().from(accountingExpenses)).toHaveLength(3);
  expect((await cycleComparison(db, cycleId))!.confirmed).toHaveLength(3);
});

it("corregir la categoría cambia el mismo gasto, también si se había deshecho el vínculo", async () => {
  await classify(["ALIBABA"], "mercaderia");
  expect(await classify(["ALIBABA"], "envio")).toMatchObject({ registered: 0, changed: 1 });
  await undoMatch(db, { cycleId, chargeId: ids.ALIBABA });
  expect((await classify(["ALIBABA"], "envio")).replayed).toBe(false);
  const all = await db.select().from(accountingExpenses).where(eq(accountingExpenses.category, "envio"));
  expect(all).toHaveLength(1);
  expect(all[0].amountMinor).toBe(30_000);
  expect((await cycleComparison(db, cycleId))!.confirmed).toHaveLength(1);
});

it("es todo o nada: una línea que no es gasto o es personal frena el conjunto", async () => {
  await expect(classify(["TAOBAO", "PAGO RECIBIDO"], "mercaderia")).rejects.toMatchObject({ status: 409 });
  await setChargeFlags(db, { cycleId, chargeId: ids.FEDEX, personal: true });
  await expect(classify(["TAOBAO", "FEDEX"], "impuestos")).rejects.toMatchObject({ status: 409 });
  await expect(classify(["TAOBAO"], "publicidad")).rejects.toMatchObject({ status: 400 });
  expect(await db.select().from(accountingExpenses)).toHaveLength(0);
});

it("un gasto asignado a una compra no cambia de categoría desde acá", async () => {
  await classify(["TAOBAO"], "mercaderia");
  const [e] = await db.select().from(accountingExpenses);
  await db.insert(costPurchases).values({ id: "compra-clasificar", supplier: "Proveedor", purchasedAt: Date.now(), currency: "USD", createdAt: Date.now(), createdByEmail: email });
  await db.insert(importDisbursements).values({ expenseId: e.id, purchaseId: "compra-clasificar" });
  await expect(classify(["TAOBAO"], "envio")).rejects.toMatchObject({ code: "already_linked" });
  expect(await saved()).toEqual({ TAOBAO: "mercaderia" });
});
