import { activeExpense } from "./active-expense";
import { shipmentSplits } from "@/features/importaciones/order-assignments";
import { purchaseNames } from "@/features/importaciones/purchase-names";
import { purchaseTitle } from "@/features/importaciones/purchase-number";
import { inArray, and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { accountingExpenses, adminRecordArchives, costExpenses, costPurchaseItems, costPurchases, importAllocations, importDisbursements, importParcels, importTransitParcels, inquiries, shipmentItems, shipments, wholesaleOrderCosts } from "@/db/schema";
import { SAMURAI_PATTERN } from "@/features/costos/samurai";
import { samuraiLegs } from "@/features/costos/samurai-legs";
import { divRound, itemBaseCostMinor } from "@/features/costos/service";
import { RATE_SCALE } from "@/features/fx/convert";
import { accountingDateFilter, accountingDay, type AccountingPeriod } from "./period";

const categories = {
  products: "Mercadería",
  shipping: "Envíos",
  customs: "Aduana e impuestos",
  fees: "Comisiones",
  importPayments: "Pagos vinculados a compras",
  general: "Gastos generales",
  advertising: "Publicidad",
  other: "Otros",
} as const;
type Category = keyof typeof categories;

const categoryByKind: Readonly<Record<string, Category | undefined>> = {
  mercaderia: "products",
  envio: "shipping",
  aduana: "customs",
  impuestos: "customs",
  comision: "fees",
  comisiones_compra: "fees",
};

function breakdown(totals: Map<Category, number>) {
  return (Object.keys(categories) as Category[]).flatMap((key) =>
    totals.has(key) ? [{ key, label: categories[key], total: totals.get(key)! }] : []);
}

function add<Key>(totals: Map<Key, number>, key: Key, amount: number) {
  totals.set(key, (totals.get(key) ?? 0) + amount);
}

const expenseGroups = { products: "Producto", shipping: "Envío", customs: "Impuestos", other: "Otros" } as const;
type ExpenseGroup = keyof typeof expenseGroups;

export function spendingGroups(rows: Array<{ key: Category; total: number }>) {
  const totals = { products: 0, shipping: 0, customs: 0, other: 0 };
  for (const { key, total } of rows) {
    const group = key === "products" || key === "shipping" || key === "customs" ? key : "other";
    totals[group] += total;
  }
  return (Object.keys(expenseGroups) as ExpenseGroup[]).map(key => ({ key, label: expenseGroups[key], total: totals[key] }));
}

export function pendingSpendingGroups(expenses: Array<{ category: string; amountMinor: number }>) {
  return spendingGroups(expenses.map(expense => ({ key: categoryByKind[expense.category] ?? "other", total: expense.amountMinor })));
}

export async function spendingReport(db: Db, period: AccountingPeriod) {
  const expenseDay = accountingDay(sql`coalesce(${accountingExpenses.paidAt}, ${accountingExpenses.spentAt})`);
  const wholesaleDay = accountingDay(sql`${wholesaleOrderCosts.paidAt}`);
  const purchaseDay = accountingDay(sql`coalesce(${costPurchases.orderedAt}, ${costPurchases.purchasedAt})`);
  const dispatchDay = accountingDay(sql`coalesce(${shipments.transitAt}, ${shipments.sentAt}, ${shipments.createdAt})`);
  const customsDay = accountingDay(sql`coalesce(${shipments.customsPaidAt}, ${shipments.transitAt}, ${shipments.sentAt}, ${shipments.createdAt})`);
  const dispatchInPeriod = accountingDateFilter(dispatchDay, period) ?? sql`true`;
  const customsInPeriod = accountingDateFilter(customsDay, period) ?? sql`true`;
  // Una compra ELIMINADA (sin movimientos) no suma; una ARCHIVADA conserva sus movimientos y sus costos siguen contando.
  const deletedPurchase = sql`exists (select 1 from ${adminRecordArchives} where ${adminRecordArchives.kind} = 'purchase' and ${adminRecordArchives.recordId} = ${costPurchases.id}
    and ${adminRecordArchives.archivedAt} is not null and ${adminRecordArchives.mode} = 'eliminada')`;
  const purchasesInPeriod = and(
    or(eq(costPurchases.managedImport, true), eq(costPurchases.status, "confirmada"), isNotNull(costPurchases.orderedAt), isNotNull(costPurchases.paidUsdMinor)),
    accountingDateFilter(purchaseDay, period),
    sql`not ${deletedPurchase}`,
  );
  // El envío y los impuestos de una compra que viaja en un despacho (a Argentina o a Miami) con esos importes cargados se cuentan en el despacho, no en la compra.
  // Samurai es la excepción: su factura llega hasta EE. UU. y el despacho a Argentina es otro gasto, así que se cuentan los dos.
  const coveredByDispatch = sql`(${costPurchases.supplier} !~* ${SAMURAI_PATTERN} and (exists (
    select 1 from ${importParcels}
    join ${importAllocations} on ${importAllocations.id} = ${importParcels.allocationId}
    join ${costPurchaseItems} on ${costPurchaseItems.id} = ${importAllocations.itemId}
    join ${shipments} on ${shipments.id} = ${importParcels.shipmentId}
    where ${costPurchaseItems.purchaseId} = ${costPurchases.id}
      and ((${costExpenses.kind} = 'envio' and ${shipments.freightMinor} is not null)
        or (${costExpenses.kind} = 'impuestos' and ${shipments.customsMinor} is not null))
  ) or exists (
    select 1 from ${importTransitParcels}
    join ${costPurchaseItems} on ${costPurchaseItems.id} = ${importTransitParcels.itemId}
    join ${shipments} on ${shipments.id} = ${importTransitParcels.shipmentId}
    where ${costPurchaseItems.purchaseId} = ${costPurchases.id}
      and ((${costExpenses.kind} = 'envio' and ${shipments.freightMinor} is not null)
        or (${costExpenses.kind} = 'impuestos' and ${shipments.customsMinor} is not null))
  )))`;

  const [orderDispatches, expenses, wholesaleCosts, purchaseItems, purchaseExtras] = await Promise.all([
    db.select({
      id: shipments.id,
      freight: sql<number | null>`case when ${dispatchInPeriod} then ${shipments.freightMinor} end`.mapWith(Number),
      customs: sql<number | null>`case when ${customsInPeriod} then ${shipments.customsMinor} end`.mapWith(Number),
    }).from(shipments).where(and(
      or(and(isNotNull(shipments.freightMinor), dispatchInPeriod), and(isNotNull(shipments.customsMinor), customsInPeriod)),
      or(
        sql`exists (select 1 from ${shipmentItems} where ${shipmentItems.shipmentId} = ${shipments.id})`,
        sql`exists (select 1 from ${importParcels} where ${importParcels.shipmentId} = ${shipments.id})`,
        // Tramos Japón → Miami: su envío y sus impuestos también son gastos de importación (antes no se sumaban).
        sql`exists (select 1 from ${importTransitParcels} where ${importTransitParcels.shipmentId} = ${shipments.id})`,
      ),
    )),
    db.select({ day: sql<string>`${expenseDay}::text`, amount: accountingExpenses.amountMinor, category: accountingExpenses.category, purchaseId: importDisbursements.purchaseId })
      .from(accountingExpenses)
      .leftJoin(importDisbursements, eq(importDisbursements.expenseId, accountingExpenses.id))
      .where(and(activeExpense, ne(accountingExpenses.paymentMethod, "pendiente"), accountingDateFilter(expenseDay, period))),
    db.select({
      day: sql<string>`${wholesaleDay}::text`, kind: wholesaleOrderCosts.category, amount: wholesaleOrderCosts.amountMinor,
      currency: wholesaleOrderCosts.currency, ars: wholesaleOrderCosts.arsMinor, orderRate: inquiries.fxRate10k,
    }).from(wholesaleOrderCosts)
      .innerJoin(inquiries, eq(inquiries.id, wholesaleOrderCosts.inquiryId))
      .where(and(isNull(wholesaleOrderCosts.voidedAt), accountingDateFilter(wholesaleDay, period))),
    db.select({
      purchaseId: costPurchases.id, currency: costPurchases.currency, rateToArs10k: costPurchases.rateToArs10k,
      quantity: costPurchaseItems.quantity, unitPrice: costPurchaseItems.unitPriceOriginalMinor,
    }).from(costPurchaseItems).innerJoin(costPurchases, eq(costPurchaseItems.purchaseId, costPurchases.id))
      .where(purchasesInPeriod),
    db.select({ purchaseId: costPurchases.id, kind: costExpenses.kind, amount: costExpenses.amountMinor, certainty: costExpenses.certainty })
      .from(costExpenses).innerJoin(costPurchases, eq(costExpenses.purchaseId, costPurchases.id))
      .where(and(purchasesInPeriod, sql`not ${coveredByDispatch}`)),
  ]);

  const paid = new Map<Category, number>();
  const recordedCosts = new Map<Category, number>();
  const byDay = new Map<string, number>();
  const unconverted = new Map<Category, number>();
  for (const expense of expenses) {
    const category = categoryByKind[expense.category] ?? (expense.category === "publicidad" ? "advertising" : expense.purchaseId ? "importPayments" : "general");
    add(paid, category, expense.amount);
    if (!expense.purchaseId) add(recordedCosts, category, expense.amount);
    add(byDay, expense.day, expense.amount);
  }
  for (const cost of wholesaleCosts) {
    const category = categoryByKind[cost.kind] ?? "other";
    const amount = cost.currency === "ARS" ? cost.amount : cost.ars ??
      (cost.orderRate && cost.orderRate > 0 ? divRound(BigInt(cost.amount) * BigInt(cost.orderRate), BigInt(RATE_SCALE)) : null);
    if (amount === null) {
      add(unconverted, category, cost.amount);
      continue;
    }
    add(paid, category, amount);
    add(recordedCosts, category, amount);
    add(byDay, cost.day, amount);
  }

  const purchase = new Map<Category, number>();
  const estimated = new Map<Category, number>();
  let pendingPurchaseCosts = 0;
  const details = new Map<string, Map<Category, number>>();
  function record(id: string, category: Category, amount: number) {
    const entry = details.get(id) ?? new Map<Category, number>();
    add(entry, category, amount);
    details.set(id, entry);
    add(purchase, category, amount);
  }
  for (const item of purchaseItems) record(item.purchaseId, "products", itemBaseCostMinor(item, item.unitPrice, item.quantity));
  for (const extra of purchaseExtras) {
    const category = categoryByKind[extra.kind] ?? "other";
    if (extra.amount === null) pendingPurchaseCosts++;
    else if (extra.certainty === "estimado") add(estimated, category, extra.amount);
    else record(extra.purchaseId, category, extra.amount);
  }

  const splits = orderDispatches.length ? await shipmentSplits(db, orderDispatches.map(d => d.id)) : null;
  const legRules = await samuraiLegs(db, splits?.values() ?? []);
  for (const dispatch of orderDispatches) {
    const miami = splits?.get(dispatch.id)?.leg === "miami";
    const rows = splits?.get(dispatch.id)?.rows ?? [];
    for (const [key, field, total] of [["shipping", "freightMinor", dispatch.freight], ["customs", "customsMinor", dispatch.customs]] as const) {
      if (total === null) continue;
      let remainder = total;
      for (const row of rows) {
        if (!row.purchaseId || !row[field]) continue;
        const part = row[field] ?? 0;
        // El tramo a Miami que repite la factura de Samurai ya está contado en la compra.
        const repeated = miami && legRules.purchases.has(row.purchaseId) && (field === "freightMinor" ? !legRules.legIsUs.has(row.purchaseId) && !legRules.kilo.has(dispatch.id) : legRules.taxed.has(row.purchaseId));
        if (!repeated) record(row.purchaseId, key, part);
        remainder -= part;
      }
      if (remainder) record("", key, remainder);
    }
  }
  const ids = [...details.keys()].filter(Boolean);
  const meta = ids.length ? await db.select({id: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier,
    reference: costPurchases.reference, date: costPurchases.purchasedAt, status: costPurchases.status})
    .from(costPurchases).where(inArray(costPurchases.id, ids)) : [];
  const names = await purchaseNames(db, ids);
  const purchaseDetails = [...details].map(([id, costs]) => {
    const p = meta.find(m => m.id === id);
    const label = p ? [purchaseTitle(p), names.get(id)].filter(Boolean).join(" · ") : "Despachos sin compra vinculada";
    const products = costs.get("products") ?? 0, shipping = costs.get("shipping") ?? 0, customs = costs.get("customs") ?? 0;
    const total = [...costs.values()].reduce((a,b) => a+b, 0);
    return {id, label, date: p?.date ?? 0, open: p?.status === "borrador", products, shipping, customs, other: total-products-shipping-customs, total};
  }).sort((a,b) => b.date-a.date);
  for (const [category, amount] of purchase) add(recordedCosts, category, amount);

  return {
    paid: breakdown(paid), paidTotal: [...paid.values()].reduce((sum, value) => sum + value, 0),
    daily: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) => ({ day, total })),
    unconverted: breakdown(unconverted),
    purchaseDetails, purchase: breakdown(purchase), estimated: breakdown(estimated), pendingPurchaseCosts,
    recordedCosts: breakdown(recordedCosts),
  };
}

export type SpendingReport = Awaited<ReturnType<typeof spendingReport>>;
