import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { accountingExpenses, adminRecordArchives, costExpenses, costPurchaseItems, costPurchases, importAllocations, importDisbursements, importParcels, importTransitParcels, inquiries, shipmentItems, shipments, wholesaleOrderCosts } from "@/db/schema";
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
    or(eq(costPurchases.status, "confirmada"), isNotNull(costPurchases.orderedAt), isNotNull(costPurchases.paidUsdMinor)),
    accountingDateFilter(purchaseDay, period),
    sql`not ${deletedPurchase}`,
  );
  // El envío y los impuestos de una compra que viaja en un despacho (a Argentina o a Miami) con esos importes cargados se cuentan en el despacho, no en la compra.
  const coveredByDispatch = sql`(exists (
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
  ))`;

  const [orderDispatches, expenses, wholesaleCosts, purchaseItems, purchaseExtras] = await Promise.all([
    db.select({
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
      .where(and(ne(accountingExpenses.paymentMethod, "pendiente"), accountingDateFilter(expenseDay, period))),
    db.select({
      day: sql<string>`${wholesaleDay}::text`, kind: wholesaleOrderCosts.category, amount: wholesaleOrderCosts.amountMinor,
      currency: wholesaleOrderCosts.currency, ars: wholesaleOrderCosts.arsMinor, orderRate: inquiries.fxRate10k,
    }).from(wholesaleOrderCosts)
      .innerJoin(inquiries, eq(inquiries.id, wholesaleOrderCosts.inquiryId))
      .where(and(isNull(wholesaleOrderCosts.voidedAt), accountingDateFilter(wholesaleDay, period))),
    db.select({
      currency: costPurchases.currency, rateToArs10k: costPurchases.rateToArs10k,
      quantity: costPurchaseItems.quantity, unitPrice: costPurchaseItems.unitPriceOriginalMinor,
    }).from(costPurchaseItems).innerJoin(costPurchases, eq(costPurchaseItems.purchaseId, costPurchases.id))
      .where(purchasesInPeriod),
    db.select({ kind: costExpenses.kind, amount: costExpenses.amountMinor, certainty: costExpenses.certainty })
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
  for (const item of purchaseItems) add(purchase, "products", itemBaseCostMinor(item, item.unitPrice, item.quantity));
  for (const extra of purchaseExtras) {
    const category = categoryByKind[extra.kind] ?? "other";
    if (extra.amount === null) pendingPurchaseCosts++;
    else add(extra.certainty === "estimado" ? estimated : purchase, category, extra.amount);
  }

  for (const dispatch of orderDispatches) {
    if (dispatch.freight !== null) add(purchase, "shipping", dispatch.freight);
    if (dispatch.customs !== null) add(purchase, "customs", dispatch.customs);
  }
  for (const [category, amount] of purchase) add(recordedCosts, category, amount);

  return {
    paid: breakdown(paid), paidTotal: [...paid.values()].reduce((sum, value) => sum + value, 0),
    daily: [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([day, total]) => ({ day, total })),
    unconverted: breakdown(unconverted),
    purchase: breakdown(purchase), estimated: breakdown(estimated), pendingPurchaseCosts,
    recordedCosts: breakdown(recordedCosts),
  };
}

export type SpendingReport = Awaited<ReturnType<typeof spendingReport>>;
