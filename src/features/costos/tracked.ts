import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { inquiries, inquiryLines, orderTracks } from "@/db/schema";
import { recordArchiveFilter } from "@/features/admin/record-archives";
import { RATE_SCALE } from "@/features/fx/convert";
import { orderLinkedCosts } from "@/features/importaciones/order-assignments";

export type MissingCost = { what: "mercadería" | "envío" | "impuestos" | "despacho" | "precio"; href: string; where: string };
export type TrackedProduct = {
  productId: string; title: string;
  /** Unidades de pedidos por mayor con compras asignadas, y cuántas ya tienen mercadería, envío e impuestos. */
  units: number; complete: number;
  /** Promedios por unidad (centavos de ARS) de las unidades completas; null = ninguna todavía. */
  unitCostMinor: number | null; merchMinor: number | null; freightMinor: number | null; customsMinor: number | null;
  /** Precio por mayor cobrado por unidad en esas mismas unidades; null = pedidos sin precio. */
  unitPriceMinor: number | null;
  missing: MissingCost[];
  /** Ganancia por unidad ANTES de impuestos, cuando solo faltan los impuestos. No entra en el ranking ni es un costo final. */
  beforeTaxMinor: number | null;
};

/**
 * Costo real por producto. Sale SOLO de las unidades de compras asignadas a pedidos por mayor (decisión del dueño, 23/12/2026: lo anterior a esa función y los
 * costos cargados a mano no cuentan). `since` = primer pedido con compras asignadas. Un costo incompleto nunca se promedia: queda en `missing`.
 */
export async function trackedCosts(db: Db): Promise<{ since: number | null; products: Map<string, TrackedProduct> }> {
  const orders = await db.select({ id: orderTracks.inquiryId, at: orderTracks.createdAt, agreed: orderTracks.agreedMinor, rate: inquiries.fxRate10k }).from(orderTracks)
    .innerJoin(inquiries, eq(inquiries.id, orderTracks.inquiryId))
    .where(and(eq(orderTracks.kind, "mayorista"), sql`${orderTracks.cancelledAt} is null`, recordArchiveFilter("wholesale", sql`${orderTracks.inquiryId}`)));
  const ids = orders.map((o) => o.id);
  const linked = await orderLinkedCosts(db, ids);
  const lines = ids.length ? await db.select().from(inquiryLines).where(inArray(inquiryLines.inquiryId, ids)) : [];
  const products = new Map<string, TrackedProduct & { priced: number; revenue: number; taxless: number; taxlessProfit: number }>();
  const unpriced = new Map<string, MissingCost[]>();
  let since: number | null = null;
  for (const o of orders) {
    const rows = linked.get(o.id)?.rows ?? [];
    if (!rows.length) continue;
    since = since === null ? o.at : Math.min(since, o.at);
    // El total acordado manda: si se corrigió a mano, cada renglón se ajusta en proporción.
    const own = lines.filter((l) => l.inquiryId === o.id).map((l) => ({ id: l.id, quantity: l.quantity,
      ars: l.unitPriceUsdMinor && o.rate ? l.unitPriceUsdMinor * l.quantity * o.rate / RATE_SCALE : l.lineSubtotalMinor }));
    // Pedido con un solo renglón y sin precio por producto: el total acordado es de ese renglón.
    if (own.length === 1 && own[0].ars <= 0 && o.agreed) own[0].ars = o.agreed;
    const listed = own.reduce((n, l) => n + l.ars, 0);
    const scale = own.some((l) => l.ars <= 0) ? null : o.agreed !== null ? o.agreed / listed : 1;
    for (const r of rows) {
      const p = products.get(r.productId) ?? { productId: r.productId, title: lines.find((l) => l.id === r.lineId)!.title, units: 0, complete: 0, unitCostMinor: null, merchMinor: null, freightMinor: null, customsMinor: null,
        unitPriceMinor: null, missing: [], beforeTaxMinor: null, priced: 0, revenue: 0, taxless: 0, taxlessProfit: 0 };
      products.set(r.productId, p);
      p.units += r.quantity;
      const line = own.find((l) => l.id === r.lineId);
      const revenue = line && scale !== null ? line.ars / line.quantity * scale * r.quantity : null;
      if (r.merchMinor === null || r.freightMinor === null || r.customsMinor === null) {
        const add = (m: MissingCost) => { if (!p.missing.some((x) => x.what === m.what && x.href === m.href)) p.missing.push(m); };
        const purchase = { href: `/admin/compras/${r.purchaseId}`, where: `compra #${r.purchaseNumber}` };
        const trip = (t: (typeof r.travel)[number]) => ({ href: `/admin/compras?vista=${t.miami ? "miami" : "despachos"}#${t.shipmentId}`, where: t.label });
        if (r.merchMinor === null) add({ what: "mercadería", ...purchase });
        if (r.unshipped > 0) add({ what: "despacho", ...purchase });
        if (r.samurai) {
          // Samurai: el envío que falta es el de Argentina (en su despacho) o algo de la propia compra; el tramo a Miami no pide importes.
          if (r.samurai.missing === "argentina") for (const t of r.travel) { if (!t.miami && t.freightMinor === null) add({ what: "envío", ...trip(t) }); }
          else if (r.samurai.missing) add({ what: "envío", ...purchase });
          if (r.customsMinor === null) add({ what: "impuestos", ...purchase });
        } else for (const t of r.travel) {
          if (r.freightMinor === null && t.freightMinor === null) add({ what: "envío", ...trip(t) });
          if (r.customsMinor === null && t.customsMinor === null) add({ what: "impuestos", ...trip(t) });
        }
        if (r.merchMinor !== null && r.freightMinor !== null && revenue !== null) { p.taxless += r.quantity; p.taxlessProfit += revenue - r.merchMinor - r.freightMinor; }
        if (!p.missing.length) add({ what: r.freightMinor === null ? "envío" : "impuestos", ...purchase });
        continue;
      }
      p.complete += r.quantity;
      p.merchMinor = (p.merchMinor ?? 0) + r.merchMinor;
      p.freightMinor = (p.freightMinor ?? 0) + r.freightMinor;
      p.customsMinor = (p.customsMinor ?? 0) + r.customsMinor;
      if (revenue !== null) { p.revenue += revenue; p.priced += r.quantity; }
      else unpriced.set(r.productId, [...(unpriced.get(r.productId) ?? []), { what: "precio", href: `/admin/pedidos/${o.id}`, where: `el pedido ${o.id}` }]);
    }
  }
  for (const [id, list] of unpriced) { const p = products.get(id)!; if (!p.priced) p.missing.push(...list.filter((m, i) => list.findIndex((x) => x.href === m.href) === i)); }
  const per = (n: number | null, units: number) => n === null || !units ? null : Math.round(n / units);
  return { since, products: new Map([...products].map(([id, { priced, revenue, taxless, taxlessProfit, ...p }]) => [id, { ...p,
    unitCostMinor: p.complete ? per(p.merchMinor! + p.freightMinor! + p.customsMinor!, p.complete) : null,
    merchMinor: per(p.merchMinor, p.complete), freightMinor: per(p.freightMinor, p.complete), customsMinor: per(p.customsMinor, p.complete),
    beforeTaxMinor: p.complete ? null : per(taxless ? taxlessProfit : null, taxless),
    unitPriceMinor: per(priced ? revenue : null, priced) }])) };
}
