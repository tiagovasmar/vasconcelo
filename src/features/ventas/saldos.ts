import type { SaleListRow } from "@/features/ventas/listado";

export type PendingGroup = { key: string; customerId: string | null; name: string | null; rows: SaleListRow[]; ars: number; usd: number; arsEquivalent: number };

/** Agrupa los saldos por perfil de cliente, del que más debe al que menos. Sin perfil no se junta por nombre: dos personas pueden llamarse igual. */
export function groupPending(rows: SaleListRow[]): PendingGroup[] {
  const groups = new Map<string, PendingGroup>();
  for (const r of rows) {
    const key = r.customerId ?? `ref:${r.ref}`;
    const g = groups.get(key) ?? { key, customerId: r.customerId, name: r.customer, rows: [], ars: 0, usd: 0, arsEquivalent: 0 };
    g.rows.push(r);
    g.name ??= r.customer;
    if (r.currency === "USD") g.usd += r.outstanding; else g.ars += r.outstanding;
    g.arsEquivalent += r.outstandingArs;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.arsEquivalent - a.arsEquivalent);
}
