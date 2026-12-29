import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { orderPayments, orderTracks } from "@/db/schema";
import { listTemplates } from "@/features/contabilidad/plantillas";
import { shoppingListOrders } from "@/features/importaciones/shopping-list";
import { fullyPaidAt } from "@/features/pedidos/estado-mayorista";
import { senaFor } from "@/features/pedidos/etapas";

/** Umbrales de los avisos del inicio del panel. Son criterios de trabajo, no reglas comerciales: se pueden cambiar acá. */
export const PENDING_RULES = { buyDays: 2, costDays: 12 } as const;

const DAY = 86_400_000;
const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

/** Día límite (AR) para «costo pendiente viejo»: una venta del día de hoy − 12 todavía no avisa; la de hace 13 días sí («más de 12 días»). */
export function staleCostLimit(now = Date.now(), days: number = PENDING_RULES.costDays) {
  return arDay.format(now - days * DAY);
}

/** Ventas con «Costo pendiente» hace más de `days` días desde la fecha de la venta. Las usa la lista filtrada de Costos. */
export function staleCostRows<T extends { costPending: boolean; day: string; kind: string }>(rows: T[], now = Date.now(), days: number = PENDING_RULES.costDays) {
  const limit = staleCostLimit(now, days);
  return rows.filter((r) => r.kind !== "perdida" && r.costPending && r.day < limit);
}

export type OperationalAlert = { id: string; tone: "alerta" | "aviso"; title: string; detail: string; href: string; action: string; n: number };

const dayNumber = (ms: number) => Date.parse(`${arDay.format(ms)}T00:00:00Z`) / DAY;

export type UnboughtOrder = { inquiryId: string; name: string | null; kind: "mayorista" | "encargo"; days: number; deposit: boolean; units: number; products: Array<{ title: string; missing: number }> };

/**
 * Productos que pidieron los clientes y todavía no se compraron, desde `PENDING_RULES.buyDays` días corridos (pedido del dueño, 28/12/2026).
 * El faltante es el mismo de «Armar lista». Los días se cuentan desde que se cubrió la seña; si no hay una seña registrada, desde el pedido, y se aclara. Solo lee.
 */
export async function unboughtOrders(db: Db, now = Date.now()): Promise<UnboughtOrder[]> {
  const orders = (await shoppingListOrders(db)).filter((o) => o.missing > 0);
  if (!orders.length) return [];
  const ids = orders.map((o) => o.inquiryId);
  const [tracks, payments] = await Promise.all([
    db.select({ id: orderTracks.inquiryId, kind: orderTracks.kind, agreed: orderTracks.agreedMinor, agreedUsd: orderTracks.agreedUsdMinor }).from(orderTracks).where(inArray(orderTracks.inquiryId, ids)),
    db.select({ id: orderPayments.inquiryId, amountMinor: orderPayments.amountMinor, paidAt: orderPayments.paidAt, createdAt: orderPayments.createdAt }).from(orderPayments)
      .where(and(inArray(orderPayments.inquiryId, ids), eq(orderPayments.status, "confirmado"))),
  ]);
  const trackOf = new Map(tracks.map((t) => [t.id, t]));
  return orders.map((o) => {
    const t = trackOf.get(o.inquiryId);
    const paid = payments.filter((p) => p.id === o.inquiryId), sena = t ? senaFor(t.agreed, o.kind, t.agreedUsd) : null;
    // Sin importe acordado no se puede calcular la seña: vale el primer pago confirmado.
    const paidAt = sena === null ? (paid.length ? Math.min(...paid.map((p) => p.paidAt)) : null) : fullyPaidAt(paid, sena);
    return { inquiryId: o.inquiryId, name: o.name, kind: o.kind, days: dayNumber(now) - dayNumber(paidAt ?? o.createdAt), deposit: paidAt !== null, units: o.missing,
      products: o.lines.filter((l) => l.missing > 0).map((l) => ({ title: l.title, missing: l.missing })) };
  }).filter((o) => o.days >= PENDING_RULES.buyDays).sort((a, b) => Number(b.deposit) - Number(a.deposit) || b.days - a.days);
}

/** Gastos que se repiten y no se cargaron este mes. Los demás avisos (saldos, costos, despachos y tarjeta) se quitaron por pedido del dueño: ya los mide en sus secciones. */
export async function operationalAlerts(db: Db, now = Date.now()): Promise<OperationalAlert[]> {
  const today = arDay.format(now);
  const templates = await listTemplates(db, today.slice(0, 7));
  const alerts: OperationalAlert[] = [];
  const dueTemplates = templates.filter((t) => !t.loaded && (t.day ?? 1) <= Number(today.slice(8, 10)));
  if (dueTemplates.length) alerts.push({ id: "gastos-del-mes", tone: "aviso", n: dueTemplates.length, title: "Gastos de todos los meses sin cargar",
    detail: `Falta cargar: ${dueTemplates.slice(0, 3).map((t) => t.description).join(", ")}${dueTemplates.length > 3 ? "…" : ""}.`, href: "/admin/contabilidad/movimientos#recurrentes", action: "Cargar gastos" });
  return alerts;
}
