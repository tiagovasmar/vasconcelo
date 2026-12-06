import { eq } from "drizzle-orm";
import { costPurchaseItems, inquiryLines, orderTracks } from "../src/db/schema";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { createPurchase } from "../src/features/costos/service";
import { realCatalog } from "../src/content/catalog";
import { loadOverrides, saveProductChange } from "../src/features/catalog/overrides";
import { createDispatchFromLines } from "../src/features/importaciones/dispatch-lines";
import { assignPurchaseUnits } from "../src/features/importaciones/order-assignments";
import { updateShipmentCosts, updateShipmentStatus } from "../src/features/pedidos/envios";
import { senaFor } from "../src/features/pedidos/etapas";
import { createManualWholesaleOrder } from "../src/features/pedidos/mayorista-manual";
import { confirmPayment } from "../src/features/pedidos/pagos";
import { registerSale } from "../src/features/sales/service";

/**
 * Escenario FICTICIO de Compras (06/12/2026) para la vista previa local descartable: tres pedidos mayoristas, una compra de 6 cajas de Aura Seeker
 * asignadas y aumentada a 7, un despacho de 14 unidades con envío e impuestos repartidos, un pedido que viaja en parte, dos compras más con 14 unidades
 * sin despachar (para armar un despacho desde la pantalla) y ventas con costo pendiente de hace 12 y 13 días. Se niega a correr fuera de una base local descartable.
 */
const DAY = 86_400_000;
const CAJA = "aura-seeker-caja";
const OTRA = "mega-brave-caja";
const SIN_COSTO = "nihil-zero-caja";

async function main() {
  const url = scriptUrl();
  if (!isLocalTarget(url) || new URL(url).port === "54400" || process.env.ENTORNO_LOCAL !== "1" || process.env.ENTORNO_DESCARTABLE !== "1") { console.error(`Rechazado: ${describeTarget(url)} no es una base local descartable.`); process.exit(1); }
  const db = scriptDb();
  const actor = { id: "dev-compras", email: (process.env.ADMIN_EMAIL ?? "dueno@example.com").toLowerCase() };
  const T = Date.now();
  let n = 0;
  const k = () => `escenario-compras-${String(++n).padStart(8, "0")}`;
  const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

  const order = async (name: string, lines: Array<{ productId: string; quantity: number }>, usd: number) => {
    const { reference } = await createManualWholesaleOrder(db, { contactName: `${name} (prueba)`, amountUsdMinor: usd, rateMinor: 130_000, note: "Pedido FICTICIO de la vista previa de Compras.", lines, idempotencyKey: k() }, actor, T - 20 * DAY);
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, reference));
    const sena = senaFor(track.agreedMinor, "mayorista", track.agreedUsdMinor);
    if (sena) await confirmPayment(db, reference, { kind: "sena", method: "transferencia", amountMinor: sena, paidAt: T - 18 * DAY, idempotencyKey: k() }, actor, T - 18 * DAY);
    const ls = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
    return { id: reference, line: (productId: string) => ls.find((l) => l.productId === productId)!.id };
  };
  const purchase = async (supplier: string, items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>) => {
    const body = { supplier, reference: `PRUEBA-${n}`, purchasedAt: T - 15 * DAY, currency: "USD", rateToArs10k: 13_000_000, rateNote: "cotización ficticia", items, expenses: [], idempotencyKey: k() };
    const { id } = await createPurchase(db, body, actor, T - 15 * DAY, { managedImport: true });
    const rows = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
    return { id, body, item: (i = 0) => rows[i].id };
  };
  const assign = (inquiryId: string, orderLineId: number, itemId: number, quantity: number) => assignPurchaseUnits(db, { inquiryId, orderLineId, itemId, quantity, idempotencyKey: k() }, actor, T - 14 * DAY);

  const a = await order("Mayorista Andrea", [{ productId: CAJA, quantity: 6 }], 60_000);
  const b = await order("Mayorista Bruno", [{ productId: CAJA, quantity: 5 }], 50_000);
  const c = await order("Mayorista Carla", [{ productId: OTRA, quantity: 4 }, { productId: CAJA, quantity: 2 }], 60_000);

  // Bug A: 6 cajas asignadas a Andrea y después la compra sube a 7 (queda 1 libre para stock propio).
  const p1 = await purchase("Proveedor Japón (prueba)", [{ productId: CAJA, quantity: 6, unitPriceOriginalMinor: 7_500 }]);
  await assign(a.id, a.line(CAJA), p1.item(), 6);
  await createPurchase(db, { ...p1.body, idempotencyKey: k(), items: [{ productId: CAJA, quantity: 7, unitPriceOriginalMinor: 7_500 }] }, actor, T - 14 * DAY, { managedImport: true, editId: p1.id });

  // Bruno: 3 de 5 en una segunda compra; viajan esas 3 y después se le asignan 2 que todavía no salieron → «En camino parcial».
  const p2 = await purchase("Proveedor Japón (prueba)", [{ productId: CAJA, quantity: 10, unitPriceOriginalMinor: 7_400 }]);
  await assign(b.id, b.line(CAJA), p2.item(), 3);
  const sh = await createDispatchFromLines(db, { label: "Despacho Japón 14 u. (prueba)", idempotencyKey: k(), lines: [
    { itemId: p1.item(), quantity: 7, expectedPending: 7 }, { itemId: p2.item(), quantity: 7, expectedPending: 10 },
  ] }, actor, T - 12 * DAY);
  await assign(b.id, b.line(CAJA), p2.item(), 2);
  await updateShipmentCosts(db, sh.id, { freightMinor: 14_000_000, customsMinor: 7_000_100 }, T - 12 * DAY);
  await updateShipmentStatus(db, sh.id, { status: "enviado_proveedor", occurredAt: T - 11 * DAY, idempotencyKey: k() }, actor, T - 11 * DAY);
  await updateShipmentStatus(db, sh.id, { status: "en_transito", occurredAt: T - 10 * DAY, idempotencyKey: k() }, actor, T - 10 * DAY);

  // Bug B: dos compras con 14 unidades sin despachar, para armar el despacho desde «Despachos agrupados».
  await purchase("Proveedor Miami (prueba)", [{ productId: OTRA, quantity: 8, unitPriceOriginalMinor: 8_000 }]);
  await purchase("Proveedor Miami (prueba)", [{ productId: OTRA, quantity: 6, unitPriceOriginalMinor: 8_100 }]);
  void c; // Carla queda sin compras: aparece en «Armar lista de compra».

  // Ventas con costo pendiente: la de hace 12 días no avisa; la de hace 13 sí.
  await saveProductChange(db, realCatalog.products, SIN_COSTO, { stock: 5, expectedVersion: (await loadOverrides(db)).get(SIN_COSTO)?.updatedAt ?? 0 }, actor);
  for (const days of [12, 13]) {
    await registerSale(db, { items: [{ productId: SIN_COSTO, quantity: 1, unitPriceMinor: 9_000_000 }], paymentMethod: "efectivo", soldOn: arDay.format(T - days * DAY), customer: { name: `Cliente ${days} días (prueba)` }, idempotencyKey: k() }, actor);
  }
  console.log(`Escenario de Compras FICTICIO cargado: pedidos ${a.id}, ${b.id}, ${c.id}; despacho ${sh.id}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
