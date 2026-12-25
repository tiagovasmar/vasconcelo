import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { inquiryLines, saleLines } from "@/db/schema";
import type { AccountingPeriod } from "@/features/contabilidad/period";
import type { ProfitReport } from "@/features/costos/service";
import { listAllProducts } from "@/features/catalog/data";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { localDay } from "@/features/metricas/model";
import { shoppingListOrders } from "@/features/importaciones/shopping-list";

export const COVER_DAYS = 30;
export type TopProduct = {
  productId: string; title: string;
  /** Foto principal del catálogo (null = producto sin foto cargada). */
  image: string | null;
  units: number; retail: number; wholesale: number;
  /** Unidades vendidas en los últimos COVER_DAYS días. */
  recent: number;
  /** Unidades vendidas dentro del período elegido. */
  selected: number;
  /** null = stock sin cargar. */
  stock: number | null;
  /** Precio por menor que cobra hoy la tienda; null = sin precio. */
  priceMinor: number | null;
  /** Unidades compradas en camino que no son de ningún pedido. */
  incoming: number;
  /** Unidades ya vendidas en pedidos que todavía no se compraron. */
  owed: number;
  buy: number;
};

/** Lo que falta para cumplir los pedidos + lo que se vende en 30 días − lo que ya hay y lo que viene libre. */
export const suggestedBuy = (p: { recent: number; stock: number | null; incoming: number; owed: number }) =>
  Math.max(0, p.owed + p.recent - Math.max(0, p.stock ?? 0) - p.incoming);

/**
 * Unidades históricas por producto, minorista y mayorista juntos. Usa las mismas operaciones que suman en «Facturado» (`profitReport`):
 * ventas registradas y pedidos con importe acordado sin venta vinculada. Así una venta vinculada a su pedido no se cuenta dos veces.
 */
export async function topProducts(db: Db, history: ProfitReport, today = localDay(Date.now()), period: AccountingPeriod = {}): Promise<TopProduct[]> {
  const from = new Date(`${today}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - COVER_DAYS + 1);
  const since = from.toISOString().slice(0, 10);
  const ops = new Map(history.rows.filter((r) => r.kind !== "perdida").map((r) => [r.ref, r]));
  const refs = (kind: "venta" | "pedido") => [...ops.values()].filter((r) => r.kind === kind).map((r) => r.ref);
  const [sold, ordered, products, incoming, orders] = await Promise.all([
    db.select({ ref: saleLines.saleId, productId: saleLines.productId, title: saleLines.title, quantity: saleLines.quantity }).from(saleLines).where(inArray(saleLines.saleId, refs("venta"))),
    db.select({ ref: inquiryLines.inquiryId, productId: inquiryLines.productId, title: inquiryLines.title, quantity: inquiryLines.quantity }).from(inquiryLines).where(inArray(inquiryLines.inquiryId, refs("pedido"))),
    listAllProducts(undefined, db), freeIncomingProducts(db), shoppingListOrders(db),
  ]);
  const catalog = new Map(products.map((p) => [p.id, p]));
  const top = new Map<string, TopProduct>();
  for (const l of [...sold, ...ordered]) {
    const op = ops.get(l.ref)!;
    const p = top.get(l.productId) ?? { productId: l.productId, title: catalog.get(l.productId)?.title ?? l.title, image: catalog.get(l.productId)?.images[0]?.src ?? null, units: 0, retail: 0, wholesale: 0, recent: 0, selected: 0, stock: catalog.get(l.productId)?.stockQuantity ?? null, priceMinor: catalog.get(l.productId)?.priceMinor ?? null, incoming: 0, owed: 0, buy: 0 };
    p.units += l.quantity;
    if (op.channel === "mayorista") p.wholesale += l.quantity; else p.retail += l.quantity;
    if (op.day >= since && op.day <= today) p.recent += l.quantity;
    if ((!period.from || op.day >= period.from) && (!period.to || op.day <= period.to)) p.selected += l.quantity;
    top.set(l.productId, p);
  }
  for (const [id, i] of incoming) { const p = top.get(id); if (p) p.incoming += i.quantity; }
  for (const o of orders) for (const l of o.lines) { const p = top.get(l.productId); if (p) p.owed += l.missing; }
  return [...top.values()].map((p) => ({ ...p, buy: suggestedBuy(p) })).sort((a, b) => b.units - a.units || a.title.localeCompare(b.title, "es"));
}
