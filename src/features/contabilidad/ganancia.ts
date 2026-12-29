import { and, eq, inArray, sql } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { accountingExpenses } from "@/db/schema";
import { estimateSamples } from "@/features/costos/estimador-datos";
import { estimateCost } from "@/features/costos/estimador";
import { loadSizes, sizeOf } from "@/features/costos/product-size";
import { profitProducts } from "@/features/costos/profit";
import type { ProfitRow } from "@/features/costos/service";
import { activeExpense } from "./active-expense";
import { accountingDateFilter, accountingDay, type AccountingPeriod } from "./period";

/** Costo por unidad en centavos de pesos. `estimated` = es una referencia a mano, o le falta envío o impuestos y se completó con lo pagado por productos parecidos. */
export type UnitCost = { ars: number; estimated: boolean };
export type UnitCosts = ReadonlyMap<string, UnitCost>;

/**
 * Costo por unidad de cada producto. Manda lo que se pagó de verdad: el promedio de las compras y, si todavía no tienen el envío o los impuestos, ese concepto
 * se estima como en la calculadora. El costo cargado a mano se usa solo si no hay compras: suele ser una referencia vieja. Sin ninguno de los dos, el producto
 * no figura: su costo queda pendiente, nunca en cero.
 */
export async function productUnitCosts(db: Db): Promise<UnitCosts> {
  const [{ rows }, sizes] = await Promise.all([profitProducts(db), loadSizes(db)]);
  const samples = estimateSamples([...new Set(rows.flatMap((r) => r.average ?? []))], sizes);
  const out = new Map<string, UnitCost>();
  for (const r of rows) {
    if (r.cost && r.basis === "promedio") { out.set(r.id, { ars: r.cost.ars, estimated: false }); continue; }
    if (r.cost && r.basis === "manual") out.set(r.id, { ars: r.cost.ars, estimated: true });
    const lines = r.bought?.lines, goods = lines?.goods.value;
    if (!lines || lines.goods.missing || !goods?.usd) continue;
    const product = catalog.products.find((p) => p.id === r.id), rate = goods.ars / goods.usd;
    const guess = estimateCost({ productId: r.id, kind: product?.kind ?? "single", language: product?.language ?? "", size: sizeOf(r.id, sizes) }, goods.usd, samples).parts;
    const parts = (["commission", "other", "freight", "customs"] as const).map((p) => !lines[p].missing ? lines[p].value?.ars ?? 0
      : guess[p] ? Math.max(guess[p].amount * rate, lines[p].value?.ars ?? 0) : null);
    if (parts.some((p) => p === null)) continue;
    out.set(r.id, { ars: goods.ars + parts.reduce<number>((n, p) => n + p!, 0), estimated: true });
  }
  return out;
}

/** Gastos de tarjeta que no son de un producto (publicidad y generales). La mercadería, el envío y los impuestos ya están en el costo de lo vendido. */
export async function otherCardExpenses(db: Db, period: AccountingPeriod = {}) {
  const [row] = await db.select({ n: sql<string>`coalesce(sum(${accountingExpenses.amountMinor}), 0)` }).from(accountingExpenses)
    .where(and(activeExpense, eq(accountingExpenses.paymentMethod, "tarjeta"), inArray(accountingExpenses.category, ["general", "publicidad"]),
      accountingDateFilter(accountingDay(sql`${accountingExpenses.spentAt}`), period)));
  return Number(row.n);
}

export type GeneralProfit = {
  soldMinor: number;
  /** Costo de lo vendido (con comisiones y paquetes perdidos). `estimatedMinor` es la parte que incluye un estimado. */
  costMinor: number; estimatedMinor: number;
  otherMinor: number;
  /** Vendido sin costo de compra cargado: no entra en la ganancia. */
  pendingMinor: number; pendingProducts: string[];
  /** null = nada de lo vendido tiene costo. */
  profitMinor: number | null;
};

/**
 * Ganancia general (28/12/2026; reemplaza «facturado − tarjeta») = vendido − costo de los productos vendidos − otros gastos de tarjeta.
 * Así cada venta se compara con su propio costo, sin importar en qué mes ni con qué medio se pagó la mercadería. Solo lee.
 */
export function generalProfit(rows: ProfitRow[], costs: UnitCosts, otherMinor = 0): GeneralProfit {
  let sold = 0, cost = 0, estimated = 0, pending = 0;
  const missing = new Set<string>();
  for (const r of rows) {
    sold += r.revenueMinor;
    cost += r.commissionMinor;
    // Costo real completo de la operación (o un paquete perdido).
    if (!r.costPending && r.costMinor !== null) { cost += r.costMinor; continue; }
    const parts = r.parts.map((p) => ({ ...p, cost: p.unitCostMinor !== null ? { ars: p.unitCostMinor, estimated: false } : costs.get(p.productId) }));
    const unknown = parts.filter((p) => !p.cost);
    for (const p of unknown) missing.add(p.title);
    if (unknown.length === parts.length) { pending += r.revenueMinor; continue; }
    // Lo vendido sin costo se aparta según el precio de cada renglón; si el pedido no los tiene, según las unidades.
    const priced = parts.every((p) => p.priceMinor > 0), weigh = (list: typeof parts) => list.reduce((n, p) => n + (priced ? p.priceMinor : p.quantity), 0);
    if (unknown.length) pending += Math.round(r.revenueMinor * weigh(unknown) / weigh(parts));
    const sum = (list: typeof parts) => list.reduce((n, p) => n + (p.cost?.ars ?? 0) * p.quantity, 0);
    // Lo que se perdió en un paquete ya figura en su propia fila.
    const own = Math.max(0, Math.round(sum(parts)) - r.lostMinor);
    cost += own;
    estimated += Math.min(own, Math.round(sum(parts.filter((p) => p.cost?.estimated))));
  }
  return { soldMinor: sold, costMinor: cost, estimatedMinor: estimated, otherMinor, pendingMinor: pending, pendingProducts: [...missing].sort((a, b) => a.localeCompare(b, "es")),
    profitMinor: sold > 0 && pending >= sold ? null : sold - pending - cost - otherMinor };
}
