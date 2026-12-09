import { eq } from "drizzle-orm";
import { costPurchaseItems, inquiryLines, orderPayments, orderTracks } from "../src/db/schema";
import { describeTarget, isLocalTarget, scriptDb, scriptUrl } from "./lib/env";
import { createPurchase } from "../src/features/costos/service";
import { realCatalog } from "../src/content/catalog";
import { loadOverrides, saveProductChange } from "../src/features/catalog/overrides";
import { createDispatchFromLines } from "../src/features/importaciones/dispatch-lines";
import { assignPurchaseUnits } from "../src/features/importaciones/order-assignments";
import { updateShipmentCosts, updateShipmentMetadata, updateShipmentStatus } from "../src/features/pedidos/envios";
import { setCustomerDelivery } from "../src/features/pedidos/entrega-mayorista";
import { createInternalArticle } from "../src/features/importaciones/internal-articles";
import { senaFor } from "../src/features/pedidos/etapas";
import { createManualWholesaleOrder } from "../src/features/pedidos/mayorista-manual";
import { confirmPayment } from "../src/features/pedidos/pagos";
import { registerSale } from "../src/features/sales/service";

/**
 * Escenario FICTICIO de Compras (06/12/2026) para la vista previa local descartable: tres pedidos mayoristas, una compra de 6 cajas de Aura Seeker
 * asignadas y aumentada a 7, un despacho de 14 unidades con envío e impuestos repartidos, un pedido que viaja en parte, dos compras más con 14 unidades
 * sin despachar (para armar un despacho desde la pantalla), compras en yenes con un envío a Miami ya llegado y otro en viaje, y ventas con costo pendiente de hace 12 y 13 días. Se niega a correr fuera de una base local descartable.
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
  const p3 = await purchase("Proveedor Miami (prueba)", [{ productId: OTRA, quantity: 8, unitPriceOriginalMinor: 8_000 }]);
  const p4 = await purchase("Proveedor Miami (prueba)", [{ productId: OTRA, quantity: 6, unitPriceOriginalMinor: 8_100 }]);

  // Japón en yenes → Miami → Argentina: un envío ya llegó a Miami (con envío en yenes e impuestos en dólares) y otro viaja; Carla recibe 2 cajas de la compra en yenes.
  const yen = async (items: Array<{ productId: string; quantity: number; unitPriceOriginalMinor: number }>) => {
    const { id } = await createPurchase(db, { supplier: "Proveedor Japón en yenes (prueba)", reference: `PRUEBA-JPY-${n}`, purchasedAt: T - 9 * DAY, currency: "JPY", rateToArs10k: 91_500, rmbPerUsd10k: 1_500_000, usdToArs10k: 13_725_000, rateNote: "cotización ficticia", items, expenses: [], idempotencyKey: k() }, actor, T - 9 * DAY, { managedImport: true });
    const rows = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
    return { id, item: (i = 0) => rows[i].id };
  };
  const j1 = await yen([{ productId: CAJA, quantity: 4, unitPriceOriginalMinor: 1_500_000 }]);
  const j2 = await yen([{ productId: OTRA, quantity: 3, unitPriceOriginalMinor: 1_400_000 }]);
  await assign(c.id, c.line(CAJA), j1.item(), 2);
  const m1 = await createDispatchFromLines(db, { label: "Japón → Miami · caja 1 (prueba)", idempotencyKey: k(), leg: "miami", lines: [{ itemId: j1.item(), quantity: 4, expectedPending: 4 }] }, actor, T - 8 * DAY);
  await updateShipmentStatus(db, m1.id, { status: "enviado_proveedor", occurredAt: T - 8 * DAY, idempotencyKey: k() }, actor, T - 8 * DAY);
  await updateShipmentCosts(db, m1.id, { freightCurrency: "JPY", freightAmountMinor: 800_000, freightRateText: "9,15", customsCurrency: "USD", customsAmountMinor: 1_500, customsRateText: "1.372,5" }, T - 8 * DAY);
  await updateShipmentStatus(db, m1.id, { status: "recibido_origen", occurredAt: T - 4 * DAY, idempotencyKey: k() }, actor, T - 4 * DAY);
  const m2 = await createDispatchFromLines(db, { label: "Japón → Miami · caja 2 (prueba)", idempotencyKey: k(), leg: "miami", lines: [{ itemId: j2.item(), quantity: 3, expectedPending: 3 }] }, actor, T - 3 * DAY);
  await updateShipmentStatus(db, m2.id, { status: "enviado_proveedor", occurredAt: T - 2 * DAY, idempotencyKey: k() }, actor, T - 2 * DAY);

  // Ventas con costo pendiente: la de hace 12 días no avisa; la de hace 13 sí.
  await saveProductChange(db, realCatalog.products, SIN_COSTO, { stock: 5, expectedVersion: (await loadOverrides(db)).get(SIN_COSTO)?.updatedAt ?? 0 }, actor);
  for (const days of [12, 13]) {
    await registerSale(db, { items: [{ productId: SIN_COSTO, quantity: 1, unitPriceMinor: 9_000_000 }], paymentMethod: "efectivo", soldOn: arDay.format(T - days * DAY), customer: { name: `Cliente ${days} días (prueba)` }, idempotencyKey: k() }, actor);
  }
  // Entrega, seguimiento y numeración (09/12/2026): números de seguimiento, tramo Miami → Argentina, pedidos cobrados con y sin entrega, y una compra con un artículo interno.
  await updateShipmentMetadata(db, sh.id, { carrier: "FedEx", trackingNumber: "771234567890" }, T - 11 * DAY);
  await updateShipmentMetadata(db, m1.id, { carrier: "DHL Express", trackingNumber: "1234567890" }, T - 8 * DAY);
  await updateShipmentMetadata(db, m2.id, { carrier: "Japan Post EMS", trackingNumber: "EE123456789JP" }, T - 2 * DAY);
  const toArg = await createDispatchFromLines(db, { label: "Miami → Argentina (prueba)", idempotencyKey: k(), lines: [{ itemId: j1.item(), quantity: 4, expectedPending: 4 }] }, actor, T - 3 * DAY);
  await updateShipmentMetadata(db, toArg.id, { carrier: "UPS", trackingNumber: "1Z999AA10123456784" }, T - 3 * DAY);
  await updateShipmentStatus(db, toArg.id, { status: "enviado_proveedor", occurredAt: T - 2 * DAY, idempotencyKey: k() }, actor, T - 2 * DAY);
  const payAll = async (id: string) => {
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id));
    const paid = (await db.select().from(orderPayments).where(eq(orderPayments.inquiryId, id))).filter((x) => x.status === "confirmado").reduce((s, x) => s + x.amountMinor, 0);
    const rest = (track.agreedMinor ?? 0) - paid;
    if (rest > 0) await confirmPayment(db, id, { kind: "otro", method: "transferencia", amountMinor: rest, paidAt: T - 2 * DAY, idempotencyKey: k() }, actor, T - 2 * DAY);
  };
  const deliver = async (id: string, at: number) => {
    const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, id));
    await setCustomerDelivery(db, id, { delivered: true, deliveredAt: at, version: track.updatedAt }, actor, T - DAY);
  };
  // Andrea: cobrada y entregada → «Finalizados». Diego: cobrado y pendiente de entrega. Eva: entregada con saldo pendiente.
  await payAll(a.id);
  await deliver(a.id, T - DAY);
  const d = await order("Mayorista Diego", [{ productId: OTRA, quantity: 2 }], 20_000);
  await assign(d.id, d.line(OTRA), p3.item(), 2);
  await payAll(d.id);
  const e = await order("Mayorista Eva", [{ productId: OTRA, quantity: 1 }], 10_000);
  await assign(e.id, e.line(OTRA), p4.item(), 1);
  await deliver(e.id, T - 2 * DAY);
  // Compra con una carta suelta que no está en el catálogo: se carga como artículo interno (no se publica).
  const { article } = await createInternalArticle(db, { title: "Magikarp AR 080/073 (carta suelta, prueba)", category: "carta" }, actor, T - 5 * DAY);
  await createPurchase(db, { supplier: "Samurai (prueba)", reference: "PRUEBA-131149", purchasedAt: T - 5 * DAY, currency: "JPY", rateToArs10k: 91_500, rmbPerUsd10k: 1_500_000, usdToArs10k: 13_725_000, rateNote: "cotización ficticia", items: [{ productId: CAJA, quantity: 2, unitPriceOriginalMinor: 1_480_000 }, { productId: article.id, quantity: 1, unitPriceOriginalMinor: 120_000 }], expenses: [], idempotencyKey: k() }, actor, T - 5 * DAY, { managedImport: true });
  console.log(`Escenario de Compras FICTICIO cargado: pedidos ${a.id}, ${b.id}, ${c.id}, ${d.id}, ${e.id}; despacho ${sh.id}; envíos a Miami ${m1.id} y ${m2.id}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
