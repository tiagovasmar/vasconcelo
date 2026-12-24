import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers, inquiries, inquiryLines, inquirySales, orderPayments, orderTracks, saleLines, salePayments, sales } from "@/db/schema";
import type { AccountingPeriod } from "@/features/contabilidad/period";
import { profitReport, type ProfitReport, type ProfitRow } from "@/features/costos/service";

/**
 * Listado único de ventas «tipo tienda online»: ventas registradas, pedidos con importe acordado, ventas agendadas y, por separado, consultas web por transferencia
 * que todavía esperan el pago. No calcula nada nuevo: cobrado y pendiente salen de `profitReport` (la misma fuente que Facturación y Contabilidad),
 * así los números coinciden en todas las pantallas.
 */
export type SaleState = "cobrada" | "parcial" | "a_cobrar" | "agendada" | "esperando_pago";
export type SaleListRow = {
  ref: string;
  href: string;
  /** venta = registrada en el panel o por comprobante · pedido = encargo/mayorista con importe acordado · agendada = venta con entrega agendada · web = compra web esperando la transferencia */
  source: "venta" | "pedido" | "agendada" | "web";
  channel: "mayorista" | "minorista";
  day: string;
  at: number;
  customer: string | null;
  /** Perfil de cliente (venta, pedido o compra web), si tiene. */
  customerId: string | null;
  items: string;
  currency: "ARS" | "USD";
  /** Subtotal en la moneda de la venta (centavos). */
  subtotal: number;
  /** Equivalente en pesos (centavos) que usan Facturación y Contabilidad. */
  subtotalArs: number;
  collectedArs: number | null;
  outstandingArs: number;
  /** Pendiente en la moneda de la venta. En USD es proporcional al importe en pesos (aproximado). */
  outstanding: number;
  state: SaleState;
  /** Dónde se registra el cobro. */
  payHref: string;
  /** Venta sin pedido vinculado: acepta cobro rápido (seña o saldo) desde el listado. */
  quickCollect: boolean;
  costPending: boolean;
};

export type SaleListFilters = { canal?: string; cobro?: string; q?: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const inPeriod = (day: string, p: AccountingPeriod) => (!p.from || day >= p.from) && (!p.to || day <= p.to);
const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

function stateOf(r: { collectedArs: number | null; outstandingArs: number }): SaleState {
  if (r.outstandingArs <= 0) return "cobrada";
  if ((r.collectedArs ?? 0) > 0) return "parcial";
  return "a_cobrar";
}

/** `history`: el `profitReport` de todo el historial, si la pantalla ya lo tiene. */
export async function salesListing(db: Db, period: AccountingPeriod, filters: SaleListFilters = {}, history?: ProfitReport) {
  const report = history ?? await profitReport(db, {});
  const profitRows = report.rows.filter((r): r is ProfitRow & { kind: "venta" | "pedido" } => r.kind === "venta" || r.kind === "pedido");
  const saleIds = profitRows.filter((r) => r.kind === "venta").map((r) => r.ref);
  const orderIds = profitRows.filter((r) => r.kind === "pedido").map((r) => r.ref);

  const [saleInfo, links, orderInfo, scheduled, webOrders] = await Promise.all([
    db.select({ id: sales.id, customerId: sales.customerId, contact: sales.customerContact, customer: customers.name, totalMinor: sales.totalMinor, totalUsdMinor: sales.totalUsdMinor })
      .from(sales).leftJoin(customers, eq(customers.id, sales.customerId)).where(inArray(sales.id, saleIds)),
    db.select({ saleId: inquirySales.saleId, inquiryId: inquirySales.inquiryId, name: inquiries.contactName, customerId: inquiries.customerId }).from(inquirySales)
      .innerJoin(inquiries, eq(inquiries.id, inquirySales.inquiryId)).where(and(inArray(inquirySales.saleId, saleIds), eq(inquirySales.active, true))),
    db.select({ id: orderTracks.inquiryId, name: inquiries.contactName, customerId: inquiries.customerId, agreed: orderTracks.agreedMinor, agreedUsd: orderTracks.agreedUsdMinor })
      .from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId)).where(inArray(orderTracks.inquiryId, orderIds)),
    db.select({ s: sales, paid: sql<number>`(select coalesce(sum(${salePayments.amountMinor}),0) from ${salePayments} where ${salePayments.saleId} = ${sales.id} and ${salePayments.status} = 'confirmado')`.mapWith(Number), customer: customers.name, day: sql<string>`coalesce(${sales.scheduledFor}, ${sales.soldOn})` }).from(sales).leftJoin(customers, eq(customers.id, sales.customerId))
      .where(and(eq(sales.status, "agendada"), sql`${sales.totalMinor} > 0`)),
    // Compra web de stock propio por transferencia que todavía no subió el comprobante (sin venta vinculada) y sin pagos confirmados.
    db.select({ i: inquiries, t: orderTracks }).from(orderTracks).innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId))
      .where(and(eq(orderTracks.kind, "stock"), ne(inquiries.crmStatus, "no_concretada"), isNull(orderTracks.cancelledAt), ne(orderTracks.stage, "entregado"),
        sql`not exists (select 1 from ${inquirySales} where ${inquirySales.inquiryId} = ${orderTracks.inquiryId} and ${inquirySales.active})`,
        sql`not exists (select 1 from ${orderPayments} where ${orderPayments.inquiryId} = ${orderTracks.inquiryId} and ${orderPayments.status} = 'confirmado')`)),
  ]);
  const schedIds = scheduled.map(({ s }) => s.id);
  const webIds = webOrders.map(({ i }) => i.id);
  const [schedLines, orderLines] = await Promise.all([
    db.select().from(saleLines).where(inArray(saleLines.saleId, schedIds)),
    db.select().from(inquiryLines).where(inArray(inquiryLines.inquiryId, [...orderIds, ...webIds])),
  ]);
  const itemsOf = (lines: Array<{ quantity: number; title: string }>) => lines.map((l) => `${l.quantity} × ${l.title}`).join(", ");
  const saleBy = new Map(saleInfo.map((s) => [s.id, s]));
  const linkBy = new Map(links.map((l) => [l.saleId, l]));
  const orderBy = new Map(orderInfo.map((o) => [o.id, o]));

  const rows: SaleListRow[] = profitRows.map((r) => {
    const base = { day: r.day, at: r.at, channel: r.channel, subtotalArs: r.revenueMinor, collectedArs: r.collectedMinor, outstandingArs: r.outstandingMinor, costPending: r.costPending };
    if (r.kind === "venta") {
      const s = saleBy.get(r.ref);
      const link = linkBy.get(r.ref);
      const usd = s?.totalUsdMinor && s.totalMinor > 0 ? s.totalUsdMinor : null;
      const ratio = usd ? usd / s!.totalMinor : 1;
      return { ...base, ref: r.ref, href: `/admin/ventas/${r.ref}`, source: "venta", customer: s?.customer ?? link?.name ?? s?.contact ?? null, customerId: s?.customerId ?? link?.customerId ?? null, items: r.label,
        currency: usd ? "USD" : "ARS", subtotal: usd ? Math.round(r.revenueMinor * ratio) : r.revenueMinor, outstanding: Math.round(r.outstandingMinor * ratio),
        state: stateOf(base), payHref: link ? `/admin/pedidos/${link.inquiryId}#admin-pago` : `/admin/ventas/${r.ref}#cobros`, quickCollect: !link };
    }
    const o = orderBy.get(r.ref);
    const usd = o?.agreedUsd && o.agreed ? o.agreedUsd : null;
    const ratio = usd ? usd / o!.agreed! : 1;
    return { ...base, ref: r.ref, href: `/admin/pedidos/${r.ref}`, source: "pedido", customer: o?.name ?? null, customerId: o?.customerId ?? null, items: itemsOf(orderLines.filter((l) => l.inquiryId === r.ref)) || r.label,
      currency: usd ? "USD" : "ARS", subtotal: usd ? Math.round(r.revenueMinor * ratio) : r.revenueMinor, outstanding: Math.round(r.outstandingMinor * ratio),
      state: stateOf(base), payHref: `/admin/pedidos/${r.ref}#admin-pago`, quickCollect: false };
  });
  for (const { s, customer, day, paid } of scheduled) {
    const due = Math.max(0, s.totalMinor - paid);
    const usd = s.totalUsdMinor && s.totalMinor > 0 ? s.totalUsdMinor : null;
    rows.push({ ref: s.id, href: `/admin/ventas/${s.id}`, source: "agendada", channel: "minorista", day: day ?? arDay.format(s.createdAt), at: s.createdAt, customer: customer ?? s.customerContact, customerId: s.customerId,
      items: itemsOf(schedLines.filter((l) => l.saleId === s.id)), currency: usd ? "USD" : "ARS", subtotal: usd ?? s.totalMinor, subtotalArs: s.totalMinor, collectedArs: paid,
      outstandingArs: due, outstanding: usd ? Math.round(due * usd / s.totalMinor) : due, state: due ? "agendada" : "cobrada", payHref: `/admin/ventas/${s.id}`, quickCollect: false, costPending: false });
  }
  const inquiriesOnly: SaleListRow[] = [];
  for (const { i } of webOrders) {
    const total = Math.max(0, i.subtotalMinor - i.discountMinor - i.comboDiscountMinor - i.promotionDiscountMinor);
    if (total <= 0) continue;
    inquiriesOnly.push({ ref: i.id, href: `/admin/pedidos/${i.id}`, source: "web", channel: "minorista", day: arDay.format(i.createdAt), at: i.createdAt, customer: i.contactName, customerId: i.customerId,
      items: itemsOf(orderLines.filter((l) => l.inquiryId === i.id)), currency: "ARS", subtotal: total, subtotalArs: total, collectedArs: 0, outstandingArs: total, outstanding: total,
      state: "esperando_pago", payHref: `/admin/pedidos/${i.id}#comprobantes`, quickCollect: false, costPending: false });
  }
  rows.sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);

  const q = norm(filters.q?.trim() ?? "");
  const matches = (r: SaleListRow) => (filters.canal !== "mayorista" || r.channel === "mayorista") && (filters.canal !== "minorista" || r.channel === "minorista")
    && (!q || norm(`${r.ref} ${r.customer ?? ""} ${r.items}`).includes(q));
  const toCollect = rows.filter((r) => r.state !== "cobrada" && matches(r)).sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at);
  const list = rows.filter((r) => inPeriod(r.day, period) && matches(r) && (filters.cobro !== "cobradas" || r.state === "cobrada") && (filters.cobro !== "pendientes" || r.state !== "cobrada"));
  const sum = (rs: SaleListRow[], cur: "ARS" | "USD", f: (r: SaleListRow) => number) => rs.filter((r) => r.currency === cur).reduce((n, r) => n + f(r), 0);
  return {
    webInquiries: inquiriesOnly.filter(r => matches(r) && inPeriod(r.day, period)).sort((a,b) => b.at - a.at),
    toCollect,
    rows: list,
    totals: {
      count: list.length,
      mayoristas: list.filter((r) => r.channel === "mayorista").length,
      minoristas: list.filter((r) => r.channel === "minorista").length,
      ars: sum(list, "ARS", (r) => r.subtotal), usd: sum(list, "USD", (r) => r.subtotal),
      toCollectArs: sum(toCollect, "ARS", (r) => r.outstanding), toCollectUsd: sum(toCollect, "USD", (r) => r.outstanding),
      toCollectArsEquivalent: toCollect.reduce((n, r) => n + r.outstandingArs, 0),
    },
  };
}
