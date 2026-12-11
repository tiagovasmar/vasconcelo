import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, inquiryLines } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { deletePurchase } from "@/features/importaciones/purchase-delete";
import { incomingProducts } from "@/features/importaciones/service";
import { createManualWholesaleOrder } from "@/features/pedidos/mayorista-manual";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Corrección del dueño (09/12/2026): «Próximamente» solo muestra unidades que no son de nadie. PostgreSQL descartable y datos ficticios. */
const actor = { id: "admin", email: "admin@example.test" };
const CAJA = "storm-caja";
const T = Date.now() - 10 * 86_400_000;
let db: TestDb;
let n = 0;
const key = () => `proximamente-libres-${String(++n).padStart(8, "0")}`;

beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; });

async function order(name: string, quantity: number) {
  const { reference } = await createManualWholesaleOrder(db, { contactName: name, amountUsdMinor: 20_000, rateMinor: 150_000, note: null, lines: [{ productId: CAJA, quantity }], idempotencyKey: key() }, actor, T);
  const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  return { id: reference, lineId: line.id };
}
async function purchase(quantity: number) {
  const { id } = await createPurchase(db, { supplier: "Agente China (prueba)", reference: `CN-${n}`, purchasedAt: T, currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 72_000, usdToArs10k: 14_400_000,
    items: [{ productId: CAJA, quantity, unitPriceOriginalMinor: 50_000 }], expenses: [], idempotencyKey: key() }, actor, T, { managedImport: true });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { id, itemId: item.id };
}

describe("«Próximamente» de la tienda: solo lo que no es de nadie", () => {
  it("descuenta lo que piden los pedidos abiertos sin unidades vinculadas, y no cuenta compras eliminadas", async () => {
    const free = async () => (await freeIncomingProducts(db as never)).get(CAJA)?.quantity ?? 0;
    // Compra de 14 cajas sin asignar: sin pedidos, las 14 son libres.
    const p = await purchase(14);
    expect(await free()).toBe(14);
    // Pedidos que piden 15 y solo 3 vinculadas: las 12 que faltan vincular son de esos pedidos; no queda nada libre.
    const a = await order("Pide diez (prueba)", 10);
    await order("Pide cinco (prueba)", 5);
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.lineId, itemId: p.itemId, quantity: 3, idempotencyKey: key() }, actor, T);
    expect(await free()).toBe(0);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(11); // el panel sigue viendo todo lo que viene
    // Una segunda compra de 4: libres = 14 + 4 − 3 asignadas − 12 que faltan = 3.
    const extra = await purchase(4);
    expect(await free()).toBe(3);
    // Eliminada, deja de contar.
    await deletePurchase(db, { purchaseId: extra.id, mode: "eliminar" }, actor, T);
    expect(await free()).toBe(0);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(11);
  });
});
