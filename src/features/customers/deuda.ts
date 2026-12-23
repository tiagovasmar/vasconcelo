import { inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { customers } from "@/db/schema";
import { salesListing, type SaleListRow } from "@/features/ventas/listado";

/**
 * Lo que cada cliente tiene pendiente de cobro. No calcula nada nuevo: agrupa por cliente las filas de «A cobrar» de Todas las ventas
 * (ventas con saldo, pedidos con importe acordado y saldo, entregas agendadas y compras web esperando la transferencia), que a su vez salen de
 * `profitReport`. Los pesos y los dólares se suman por separado. El saldo a favor del cliente es otra cosa y no se descuenta acá.
 */
export type CustomerDebt = {
  customerId: string;
  name: string;
  phone: string | null;
  rows: SaleListRow[];
  /** Pendiente en pesos de las operaciones en pesos y en USD de las operaciones en dólares (centavos). */
  ars: number;
  usd: number;
  /** Todo expresado en pesos (las operaciones en USD, por su equivalente registrado). */
  arsEquivalent: number;
  oldestDay: string;
};

function group(rows: SaleListRow[]) {
  const by = new Map<string, SaleListRow[]>();
  for (const r of rows) if (r.customerId) by.set(r.customerId, [...(by.get(r.customerId) ?? []), r]);
  return by;
}
const sumOf = (rows: SaleListRow[], cur: "ARS" | "USD") => rows.filter((r) => r.currency === cur).reduce((n, r) => n + r.outstanding, 0);

/** Lo que compró cada cliente (ventas y pedidos con importe, sin las entregas agendadas). Pesos y dólares por separado. */
export type CustomerPurchases = { count: number; ars: number; usd: number; lastDay: string };

export async function customerDebts(db: Db) {
  const { toCollect, rows: all } = await salesListing(db, {});
  const purchases = new Map<string, CustomerPurchases>([...group(all.filter((r) => r.source !== "agendada"))].map(([id, rows]) => [id, {
    count: rows.length, ars: rows.filter((r) => r.currency === "ARS").reduce((n, r) => n + r.subtotal, 0), usd: rows.filter((r) => r.currency === "USD").reduce((n, r) => n + r.subtotal, 0),
    lastDay: rows.reduce((d, r) => (r.day > d ? r.day : d), rows[0].day) }]));
  const by = group(toCollect);
  const ids = [...by.keys()];
  const people = ids.length ? await db.select({ id: customers.id, name: customers.name, phone: customers.phone }).from(customers).where(inArray(customers.id, ids)) : [];
  const person = new Map(people.map((p) => [p.id, p]));
  const debts: CustomerDebt[] = ids.map((id) => {
    const rows = by.get(id)!;
    return { customerId: id, name: person.get(id)?.name ?? rows[0].customer ?? id, phone: person.get(id)?.phone ?? null, rows, ars: sumOf(rows, "ARS"), usd: sumOf(rows, "USD"),
      arsEquivalent: rows.reduce((n, r) => n + r.outstandingArs, 0), oldestDay: rows.reduce((d, r) => (r.day < d ? r.day : d), rows[0].day) };
  }).sort((a, b) => b.arsEquivalent - a.arsEquivalent || a.oldestDay.localeCompare(b.oldestDay));
  const unassigned = toCollect.filter((r) => !r.customerId);
  return {
    debts,
    purchases,
    totals: { customers: debts.length, ars: debts.reduce((n, d) => n + d.ars, 0), usd: debts.reduce((n, d) => n + d.usd, 0) },
    /** Operaciones por cobrar sin perfil de cliente: no se atribuyen a nadie. */
    unassigned: { count: unassigned.length, ars: sumOf(unassigned, "ARS"), usd: sumOf(unassigned, "USD") },
  };
}

export async function customerDebt(db: Db, customerId: string) {
  const { toCollect } = await salesListing(db, {});
  const rows = toCollect.filter((r) => r.customerId === customerId);
  return { rows, ars: sumOf(rows, "ARS"), usd: sumOf(rows, "USD"), arsEquivalent: rows.reduce((n, r) => n + r.outstandingArs, 0) };
}
