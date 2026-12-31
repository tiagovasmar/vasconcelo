import { isSamurai } from "@/features/costos/samurai";
import { loadSizes } from "@/features/costos/product-size";
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import type { Tx } from "@/db/lock";
import { appliedCosts, costExpenseShares, costExpenses, costPurchaseItems, costPurchases, saleLines, sales } from "@/db/schema";
import { divRound, expenseShares, itemBaseCostMinor } from "@/features/costos/service";
import { arsMinorToUsdMinor, usdToArsExactMinor } from "@/features/fx/convert";
import { isSingleProductId } from "./productos";
import { loadSingleStates, type SingleState } from "./estado";

/**
 * Costo REAL de cada ejemplar, SOLO para el panel. No hay fórmulas nuevas: se usan las de Compras (`itemBaseCostMinor`, `expenseShares` y el costo final por
 * unidad que congela `confirmPurchase`, que ya incluye comisión de Taobao, otros gastos, envío internacional, tramo a Miami e impuestos del despacho).
 *  - Compra con costos cerrados → «definitivo» = `final_unit_cost_minor`.
 *  - Compra abierta → «provisional» = (mercadería + gastos cargados repartidos) / unidades. Falta lo que todavía no se cargó (envío, aduana, tramos del despacho).
 *    Cuando la compra se cierra, el costo pasa solo a definitivo. El precio de venta elegido NUNCA se toca.
 *  - Single creado desde fotos → el costo que cargó el dueño (USD) o «pendiente».
 * Dólares: el costo está en pesos y se pasa a USD con la cotización de la PROPIA compra (`usd_to_ars_10k`); si la compra no la tiene, con la cotización vigente (se avisa).
 */
export type SingleCost = {
  kind: "definitivo" | "provisional" | "pendiente";
  acquisitionArsMinor: number | null;
  finalArsMinor: number | null;
  acquisitionUsdMinor: number | null;
  finalUsdMinor: number | null;
  rate10k: number | null;
  rateSource: "compra" | "vigente" | null;
  breakdown: Array<{ label: string; arsMinor: number }>;
  missing: string[];
};

const KIND_LABEL: Record<string, string> = { envio: "Envío", impuestos: "Impuestos y aduana", otros: "Otros gastos", comisiones_compra: "Comisión de compra" };
const expenseLabel = (e: { kind: string; description: string | null }) => (e.kind === "comisiones_compra" && /taobao/i.test(e.description ?? "") ? "Comisión Taobao (proporcional)" : KIND_LABEL[e.kind] ?? e.kind);

const pending = (missing: string[]): SingleCost => ({ kind: "pendiente", acquisitionArsMinor: null, finalArsMinor: null, acquisitionUsdMinor: null, finalUsdMinor: null, rate10k: null, rateSource: null, breakdown: [], missing });

export async function singleCosts(q: Db | Tx, states: SingleState[], currentRate10k: number | null): Promise<Map<string, SingleCost>> {
  const out = new Map<string, SingleCost>();
  const purchaseIds = [...new Set(states.flatMap((s) => (s.purchase ? [s.purchase.id] : [])))];
  const purchases = purchaseIds.length ? await q.select().from(costPurchases).where(inArray(costPurchases.id, purchaseIds)) : [];
  const items = purchaseIds.length ? await q.select().from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, purchaseIds)).orderBy(costPurchaseItems.id) : [];
  const expenses = purchaseIds.length ? await q.select().from(costExpenses).where(inArray(costExpenses.purchaseId, purchaseIds)).orderBy(costExpenses.id) : [];
  const sizes = await loadSizes(q);
  const shares = expenses.length ? await q.select().from(costExpenseShares).where(inArray(costExpenseShares.expenseId, expenses.map((e) => e.id))) : [];
  for (const s of states) {
    if (s.row.source === "fotos" || !s.purchase) {
      const usd = s.row.manualCostUsdMinor;
      if (usd === null) { out.set(s.row.id, pending(["Cargá el costo de este ejemplar (no viene de una compra registrada)."])); continue; }
      const ars = currentRate10k ? usdToArsExactMinor(usd, currentRate10k) : null;
      out.set(s.row.id, { kind: "definitivo", acquisitionArsMinor: ars, finalArsMinor: ars, acquisitionUsdMinor: usd, finalUsdMinor: usd, rate10k: currentRate10k, rateSource: currentRate10k ? "vigente" : null, breakdown: ars ? [{ label: "Costo cargado a mano", arsMinor: ars }] : [], missing: [] });
      continue;
    }
    const p = purchases.find((x) => x.id === s.purchase!.id)!;
    const all = items.filter((i) => i.purchaseId === p.id);
    const k = all.findIndex((i) => i.id === s.item?.id);
    if (k < 0) { out.set(s.row.id, pending(["El renglón de la compra ya no existe."])); continue; }
    const item = all[k];
    const base = all.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
    const rate10k = p.usdToArs10k ?? (p.currency === "USD" ? p.rateToArs10k : null) ?? currentRate10k;
    const rateSource = p.usdToArs10k || (p.currency === "USD" && p.rateToArs10k) ? "compra" as const : currentRate10k ? "vigente" as const : null;
    const unit = (total: number) => divRound(BigInt(total), BigInt(item.quantity));
    const acquisition = unit(base[k]);
    const exps = expenses.filter((e) => e.purchaseId === p.id);
    const breakdown: SingleCost["breakdown"] = [{ label: "Costo original (mercadería)", arsMinor: acquisition }];
    const missing: string[] = [];
    let final: number;
    let kind: SingleCost["kind"];
    if (p.status === "confirmada" && item.finalUnitCostMinor !== null) {
      kind = "definitivo";
      final = item.finalUnitCostMinor;
      let counted = acquisition;
      for (const e of exps) {
        const sh = shares.find((x) => x.expenseId === e.id && x.itemId === item.id)?.shareMinor ?? 0;
        if (!sh) continue;
        breakdown.push({ label: expenseLabel(e), arsMinor: unit(sh) });
        counted += unit(sh);
      }
      if (final - counted !== 0) breakdown.push({ label: "Envío internacional, Miami e impuestos del despacho", arsMinor: final - counted });
    } else {
      kind = "provisional";
      let total = base[k];
      for (const e of exps) {
        const sh = expenseShares(all, base, e, sizes)[k];
        if (e.amountMinor === null || e.certainty !== "definitivo") missing.push(`${expenseLabel(e)}: ${e.amountMinor === null ? "pendiente" : "estimado"}`);
        if (!sh) continue;
        total += sh;
        breakdown.push({ label: expenseLabel(e), arsMinor: unit(sh) });
      }
      if (isSamurai(p.supplier)) missing.push("Envío a Argentina (se suma al cerrar la compra)");
      else if (!exps.some((e) => e.kind === "envio")) missing.push("Envío internacional y tramos del despacho (todavía sin repartir)");
      if (!isSamurai(p.supplier) && !exps.some((e) => e.kind === "impuestos")) missing.push("Impuestos y aduana (todavía sin repartir)");
      final = unit(total);
    }
    out.set(s.row.id, {
      kind, acquisitionArsMinor: acquisition, finalArsMinor: final, rate10k, rateSource,
      acquisitionUsdMinor: arsMinorToUsdMinor(acquisition, rate10k), finalUsdMinor: arsMinorToUsdMinor(final, rate10k), breakdown, missing,
    });
  }
  return out;
}

/**
 * Congela el costo de cada línea de single de una venta (misma tabla `applied_costs` que el resto). Solo con costo DEFINITIVO: uno provisional deja
 * la línea «Costo pendiente» y se completa sola cuando la compra se cierra (`settleSingleSaleCosts`). Idempotente.
 */
export async function snapshotSingleSaleCosts(q: Db | Tx, saleId: string | null, now: number): Promise<number> {
  const lines = await q.select({ id: saleLines.id, productId: saleLines.productId, saleId: saleLines.saleId, fx: sales.fxRate10k }).from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(and(saleId ? eq(saleLines.saleId, saleId) : undefined, eq(sales.status, "registrada")));
  const singles = lines.filter((l) => isSingleProductId(l.productId));
  if (!singles.length) return 0;
  const done = new Set((await q.select({ refId: appliedCosts.refId }).from(appliedCosts).where(and(eq(appliedCosts.refKind, "sale_line"), inArray(appliedCosts.refId, singles.map((l) => l.id))))).map((r) => r.refId));
  const todo = singles.filter((l) => !done.has(l.id));
  if (!todo.length) return 0;
  const states = await loadSingleStates(q, { productIds: todo.map((l) => l.productId) });
  let n = 0;
  for (const l of todo) {
    const s = states.find((x) => x.row.productId === l.productId);
    if (!s) continue;
    const cost = (await singleCosts(q, [s], l.fx)).get(s.row.id);
    if (!cost || cost.kind !== "definitivo" || cost.finalArsMinor === null) continue;
    const r = await q.insert(appliedCosts).values({ refKind: "sale_line", refId: l.id, unitCostMinor: cost.finalArsMinor, basis: s.purchase ? "promedio_compras" : "manual", createdAt: now })
      .onConflictDoNothing().returning({ id: appliedCosts.id });
    n += r.length;
  }
  return n;
}

/** Completa el costo de ventas de singles que quedaron pendientes porque la compra estaba abierta (se llama al abrir el panel de singles). */
export const settleSingleSaleCosts = (db: Db, now = Date.now()) => snapshotSingleSaleCosts(db, null, now);
