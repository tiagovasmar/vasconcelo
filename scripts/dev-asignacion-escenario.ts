import { eq } from "drizzle-orm";
import { costPurchaseItems, inquiryLines } from "../src/db/schema";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { createPurchase } from "../src/features/costos/service";
import { assignPurchaseUnits } from "../src/features/importaciones/order-assignments";
import { createManualWholesaleOrder } from "../src/features/pedidos/mayorista-manual";

/**
 * Escenario FICTICIO de la asignación simplificada (16/12/2026) para la vista previa local descartable (`PREVIEW_ASIGNACION=1`):
 * un pedido mayorista con 8 cajas de Aura Seeker, una asignación antigua (2 u. de una compra de hace 40 días), 3 compras recientes del producto
 * (hace 2, 5 y 9 días), 12 compras de más de 10 días y una compra reciente de OTRO producto (no debe ofrecerse). Fechas relativas a «hoy».
 * Se niega a correr fuera de una base local descartable.
 */
const DAY = 86_400_000;
const CAJA = "aura-seeker-caja";
const OTRA = "mega-brave-caja";

async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url) || new URL(url).port === "54400" || process.env.ENTORNO_LOCAL !== "1" || process.env.ENTORNO_DESCARTABLE !== "1") { console.error(`Rechazado: ${describeTarget(url)} no es una base local descartable.`); process.exit(1); }
  const db = scriptDb();
  const actor = { id: "dev-asignacion", email: (process.env.ADMIN_EMAIL ?? "dueno@example.com").toLowerCase() };
  const T = Date.now();
  let n = 0;
  const k = () => `escenario-asignacion-${String(++n).padStart(8, "0")}`;
  const purchase = async (daysAgo: number, productId: string, quantity: number, usd: number, extra: { supplier?: string; purchaseName?: string; reference?: string } = {}) => {
    const at = T - daysAgo * DAY;
    const { id } = await createPurchase(db, { supplier: extra.supplier ?? "Proveedor Japón (prueba)", reference: extra.reference ?? `PRUEBA-ASIG-${n}`, purchaseName: extra.purchaseName,
      purchasedAt: at, currency: "USD", rateToArs10k: 13_000_000, rateNote: "cotización ficticia", items: [{ productId, quantity, unitPriceOriginalMinor: usd }], expenses: [], idempotencyKey: k() },
    actor, at, { managedImport: true });
    const [row] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
    return { id, item: row.id };
  };

  const { reference } = await createManualWholesaleOrder(db, { contactName: "Mayorista Asignación (prueba)", amountUsdMinor: 48_000, rateMinor: 130_000,
    note: "Pedido FICTICIO de la vista previa de asignación de compras.", lines: [{ productId: CAJA, quantity: 8 }], idempotencyKey: k() }, actor, T - 45 * DAY);
  const [line] = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));

  // Asignación antigua: se ve siempre, aunque la compra tenga más de 10 días.
  const vieja = await purchase(40, CAJA, 2, 5_400, { supplier: "Samurai (prueba)", reference: "PRUEBA-ANTIGUA" });
  await assignPurchaseUnits(db, { inquiryId: reference, orderLineId: line.id, itemId: vieja.item, quantity: 2, idempotencyKey: k() }, actor, T - 38 * DAY);
  // 12 compras de más de 10 días con unidades libres.
  for (let i = 0; i < 12; i++) await purchase(11 + i * 3, CAJA, 2 + (i % 3), 5_300 + i * 10);
  // Otro producto, reciente: no se ofrece para esta línea.
  await purchase(1, OTRA, 6, 6_100, { supplier: "Taobao (prueba)" });
  // 3 compras recientes del producto.
  await purchase(9, CAJA, 4, 5_550);
  await purchase(5, CAJA, 3, 5_500, { supplier: "Samurai (prueba)", reference: "Pedido 131149 (prueba)" });
  await purchase(2, CAJA, 5, 5_600, { supplier: "Taobao (prueba)", purchaseName: "Reposición diciembre" });

  console.log(`Escenario de asignación FICTICIO cargado: pedido ${reference} (/admin/pedidos/${reference}).`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
