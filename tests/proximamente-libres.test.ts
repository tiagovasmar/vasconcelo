import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { costPurchaseItems, inquiryLines } from "@/db/schema";
import { createPurchase } from "@/features/costos/service";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { assignPurchaseUnits } from "@/features/importaciones/order-assignments";
import { deletePurchase } from "@/features/importaciones/purchase-delete";
import { incomingProducts, saveDestination, setPublication } from "@/features/importaciones/service";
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
  it("las unidades sin asignar no se publican solas (11/12/2026): solo lo marcado «Próximamente», menos lo que piden los pedidos abiertos", async () => {
    const free = async () => (await freeIncomingProducts(db as never)).get(CAJA)?.quantity ?? 0;
    // Compra de 18 cajas sin destino (pueden ser para mayoristas): no aparecen en la tienda, el panel sí las ve.
    const p = await purchase(18);
    expect(await free()).toBe(0);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(18);
    // El dueño destina 14 a stock propio (reventa): esas sí.
    const reventa = await saveDestination(db as never, { itemId: p.itemId, quantity: 14, destination: "reventa" });
    expect(await free()).toBe(14); // destinar a reventa las publica como «Próximamente» (como siempre)
    await setPublication(db as never, { allocationId: reventa.id, visibility: "privado" });
    expect(await free()).toBe(0); // si las pasa a privado, desaparecen
    await setPublication(db as never, { allocationId: reventa.id, visibility: "proximamente" });
    expect(await free()).toBe(14);
    // Pedidos que piden 15 con 3 vinculadas (de las 4 sin destino): las 12 que faltan se descuentan de lo publicado.
    const a = await order("Pide diez (prueba)", 10);
    await order("Pide cinco (prueba)", 5);
    await assignPurchaseUnits(db, { inquiryId: a.id, orderLineId: a.lineId, itemId: p.itemId, quantity: 3, idempotencyKey: key() }, actor, T);
    expect(await free()).toBe(2);
    expect((await incomingProducts(db as never)).get(CAJA)?.quantity).toBe(15); // 14 marcadas + 1 sin destino
    // Otra compra destinada a reventa suma; eliminada, deja de contar.
    const extra = await purchase(4);
    await saveDestination(db as never, { itemId: extra.itemId, quantity: 4, destination: "reventa" });
    expect(await free()).toBe(6);
    await deletePurchase(db, { purchaseId: extra.id, mode: "eliminar" }, actor, T);
    expect(await free()).toBe(2);
  });
});
