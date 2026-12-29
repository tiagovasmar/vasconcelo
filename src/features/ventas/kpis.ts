import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, orderTracks, storeMetrics } from "@/db/schema";
import { adminProducts } from "@/features/admin/operations";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { generalProfit, otherCardExpenses, productUnitCosts, type GeneralProfit } from "@/features/contabilidad/ganancia";
import type { AccountingPeriod } from "@/features/contabilidad/period";
import { profitReport } from "@/features/costos/service";
import { incomingProfit } from "@/features/importaciones/incoming-profit";
import { localDay } from "@/features/metricas/model";
import { costPurchases } from "@/db/schema";
import { salesListing, type SaleListRow } from "./listado";

const DAY = 86_400_000;
const lastDay = (month: string) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
export const shiftMonth = (month: string, by: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** El mes elegido y con qué se compara: el mes en curso contra los mismos días del mes anterior; un mes cerrado, contra el mes anterior entero. */
export function kpiPeriods(month: string, today: string) {
  const current = month === today.slice(0, 7);
  const before = shiftMonth(month, -1);
  const end = lastDay(before);
  const cut = current ? `${before}-${today.slice(8)}` : end;
  return { current, period: { from: `${month}-01`, to: lastDay(month) }, previous: { from: `${before}-01`, to: cut < end ? cut : end } };
}

const inside = (day: string, p: AccountingPeriod) => day >= p.from! && day <= p.to!;

/** Números de ventas de un período, a partir del listado único de ventas (el mismo que Contabilidad y «Todas las ventas»). */
export function salesKpis(all: SaleListRow[], gain: GeneralProfit, p: AccountingPeriod) {
  const rows = all.filter((r) => inside(r.day, p));
  const billed = rows.reduce((n, r) => n + r.subtotalArs, 0);
  // Un cobro de más en una operación no tapa lo que falta en otra.
  const collected = rows.reduce((n, r) => n + Math.max(0, r.subtotalArs - r.outstandingArs), 0);
  const by = new Map<string, number>();
  for (const r of rows) if (r.customerId) by.set(r.customerId, (by.get(r.customerId) ?? 0) + r.subtotalArs);
  const [top] = [...by].sort((a, b) => b[1] - a[1]);
  const returning = [...by.keys()].filter((id) => {
    const days = all.filter((r) => r.customerId === id && r.day <= p.to!).map((r) => r.day);
    return days.some((d) => inside(d, p) && days.some((other) => other < d));
  }).length;
  return {
    operations: rows.length, billed, profit: gain.profitMinor, spent: gain.costMinor + gain.otherMinor, pendingCost: gain.pendingMinor, estimatedCost: gain.estimatedMinor,
    collected, collectedShare: billed > 0 ? collected / billed * 100 : null,
    top: top && billed > 0 ? { id: top[0], minor: top[1], share: top[1] / billed * 100 } : null,
    customers: by.size, returning, returningShare: by.size ? returning / by.size * 100 : null,
    withoutCustomer: rows.filter((r) => !r.customerId).length,
  };
}

/** Días corridos desde que se creó el pedido por mayor hasta que se marcó entregado. */
function deliveryKpi(orders: { created: number; delivered: number | null }[], p: AccountingPeriod) {
  const days = orders.flatMap((o) => o.delivered !== null && inside(localDay(o.delivered), p) ? [daysBetween(localDay(o.created), localDay(o.delivered))] : []).filter((n) => n >= 0);
  return { count: days.length, average: days.length ? days.reduce((a, b) => a + b, 0) / days.length : null };
}

async function visitsKpi(db: Db, p: AccountingPeriod) {
  const day = sql`(to_timestamp(${storeMetrics.createdAt} / 1000.0) at time zone 'America/Argentina/Buenos_Aires')::date`;
  const people = (kind: string) => sql<number>`count(distinct ${storeMetrics.visitor}) filter (where ${storeMetrics.kind} = ${kind})`.mapWith(Number);
  const [r] = await db.select({ visits: people("page"), carts: people("add"), orders: people("submit") }).from(storeMetrics)
    .where(sql`${day} between ${p.from!}::date and ${p.to!}::date`);
  return { ...r, share: r.visits ? r.orders / r.visits * 100 : null };
}

/** Tablero «Cómo va el negocio». Solo lee; no calcula nada con datos que falten: lo que no se puede medir sale null. */
export async function businessKpis(db: Db, month: string, now = Date.now()) {
  const today = localDay(now);
  const { current, period, previous } = kpiPeriods(month, today);
  const [history, unitCosts] = await Promise.all([profitReport(db), productUnitCosts(db)]);
  const { rows } = await salesListing(db, {}, {}, history);
  const gain = async (p: { from: string; to: string }) => generalProfit(history.rows.filter((r) => inside(r.day, p)), unitCosts, await otherCardExpenses(db, p));
  const all = rows.filter((r) => r.source !== "agendada");
  const now_ = salesKpis(all, await gain(period), period);
  const before = salesKpis(all, await gain(previous), previous);
  const [topName] = now_.top ? await db.select({ name: customers.name }).from(customers).where(eq(customers.id, now_.top.id)) : [];
  const orders = await db.select({ created: orderTracks.createdAt, delivered: orderTracks.customerDeliveredAt }).from(orderTracks)
    .where(and(eq(orderTracks.kind, "mayorista"), isNull(orderTracks.cancelledAt), recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`)));
  const open = orders.filter((o) => o.delivered === null);
  const [since] = await db.select({ at: sql<string | null>`min(${storeMetrics.createdAt})` }).from(storeMetrics);
  const firstSale = all.reduce<string | null>((d, r) => d === null || r.day < d ? r.day : d, null);
  return {
    month, today, current, period, previous, firstMonth: (firstSale ?? today).slice(0, 7),
    hasPrevious: before.operations > 0,
    sales: { now: now_, before, topName: topName?.name ?? null },
    delivery: { now: deliveryKpi(orders, period), before: deliveryKpi(orders, previous), open: open.length,
      oldest: open.length ? Math.max(...open.map((o) => daysBetween(localDay(o.created), today))) : null },
    visits: { now: await visitsKpi(db, period), before: await visitsKpi(db, previous), since: since?.at ? localDay(Number(since.at)) : null },
    goods: await goodsKpi(db, today),
  };
}
export type BusinessKpis = Awaited<ReturnType<typeof businessKpis>>;

/** Mercadería propia de HOY: en camino a lo que ya se puso (compra, envíos e impuestos cargados) y en la tienda a precio de venta. */
async function goodsKpi(db: Db, today: string) {
  const incoming = await incomingProfit(db);
  const { products: rows, singles } = await adminProducts(db);
  // Un single publicado tiene stock 1 aunque todavía viaje: hasta que llega cuenta solo en camino.
  const stock = rows.filter((p) => (p.stock ?? 0) > 0 && singles.states.get(p.id)?.arrived !== false);
  const dates = new Map((await db.select({ id: costPurchases.id, at: costPurchases.purchasedAt }).from(costPurchases)).map((p) => [p.id, p.at]));
  // Antigüedad promedio, con el peso de la plata que hay en cada compra.
  let money = 0, weighted = 0;
  for (const p of incoming.rows) for (const s of p.sources) {
    const at = dates.get(s.purchaseId);
    if (s.cost.goods === null || at === undefined) continue;
    const amount = (s.cost.goods.ars + s.cost.commission.ars + s.cost.other.ars + s.cost.miami.ars + (s.cost.freight?.ars ?? 0) + (s.cost.customs?.ars ?? 0)) * s.units;
    money += amount; weighted += amount * Math.max(0, daysBetween(localDay(at), today));
  }
  return {
    incomingMinor: incoming.totals.investedMinor, incomingUnits: incoming.totals.units, days: money ? Math.round(weighted / money) : null,
    incomplete: incoming.rows.some((p) => p.missing.length > 0),
    stockUnits: stock.reduce((n, p) => n + p.stock!, 0), stockSaleMinor: stock.reduce((n, p) => n + (p.ars ?? 0) * p.stock!, 0),
    stockWithoutPrice: stock.filter((p) => p.ars === null).length,
  };
}
