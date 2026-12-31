import type { ProfitRow } from "./profit";
import type { ProfitRow as Sale } from "./service";

export function limits(cost: number | null, price: number | null, goal: number) {
  if (cost === null || cost < 0 || !(goal > 0 && goal < 100)) return null;
  const floor = Math.ceil(cost);
  const target = Math.ceil(cost * 100 / (100 - goal) - 1e-8);
  const discount = price && price >= target ? Math.floor((price - target) * 10000 / price) / 100 : null;
  return { floor, target, discount };
}

export function confirmedCost(r: ProfitRow) {
  return r.basis === "promedio" && r.bought?.complete === true && !r.missing.length
    && (r.single || !r.average || r.average.completeUnits === r.average.units);
}

export function daysIdle(today: string, start?: string, sale?: string) {
  const last = [start, sale].filter(Boolean).sort().at(-1);
  return last ? Math.max(0, (Date.parse(today) - Date.parse(last)) / 86400000) : null;
}

export function inventory(rows: ProfitRow[], discount = 0) {
  let unpriced = 0, uncosted = 0, matchedSales = 0, matchedCost = 0;
  let units = 0, cost = 0, sales = 0, partial = 0, missing = 0, losses = 0;
  for (const r of rows) {
    const n = r.stock ?? 0;
    if (n <= 0 || r.incoming) continue;
    units += n;
    const c = r.cost?.usd, p = r.price?.usd;
    if (c != null) cost += c * n;
    else uncosted += n;
    const unit = p == null ? null : Math.round(p * (100 - discount) / 100);
    if (unit == null) unpriced += n;
    else sales += unit * n;
    if (c == null || unit == null) { missing += n; continue; }
    if (!confirmedCost(r)) partial += n;
    matchedSales += unit * n;
    matchedCost += c * n;
    if (unit < c) losses += n;
  }
  return {units, cost, sales, partial, missing, losses, unpriced, uncosted,
    knownMargin: matchedSales ? (matchedSales - matchedCost) / matchedSales * 100 : null,
    profit: missing ? null : sales - cost,
    margin: missing || !sales ? null : (sales - cost) / sales * 100};
}

export function groupInventory(rows: ProfitRow[], by: "group" | "collection") {
  const groups = new Map<string, ProfitRow[]>();
  for (const r of rows) {
    if (!r.stock || r.stock < 0 || r.incoming) continue;
    const key = r[by] || "Sin identificar";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  return Array.from(groups, ([label, list]) => ({label,...inventory(list)})).sort((a,b)=>b.cost-a.cost);
}

export function realized(rows: Sale[]) {
  const groups = new Map<string, {month:string; channel:string; count:number; sales:number; profit:number; discounts:number; pending:number}>();
  for (const r of rows) {
    if (r.kind === "perdida") continue;
    const month = r.day.slice(0,7), key = month + r.channel;
    const g = groups.get(key) ?? { month, channel:r.channel, count:0, sales:0, profit:0, discounts:0, pending:0 };
    groups.set(key,g);
    if (r.costPending || r.profitMinor === null || r.costMinor === null || r.outstandingMinor > 0 || r.collectedMinor === null) {
      g.pending++;
      continue;
    }
    // El resultado ya descuenta las comisiones. En mayorista integran el costo.
    g.sales += r.profitMinor + r.costMinor + r.commissionMinor;
    g.profit += r.profitMinor;
    g.discounts += r.discountMinor;
    g.count++;
  }
  return [...groups.values()].sort((a,b)=>b.month.localeCompare(a.month));
}