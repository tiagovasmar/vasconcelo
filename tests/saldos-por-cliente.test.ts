import { describe, expect, it } from "vitest";
import type { SaleListRow } from "@/features/ventas/listado";
import { groupPending } from "@/features/ventas/saldos";

const row = (ref: string, customerId: string | null, customer: string | null, currency: "ARS" | "USD", outstanding: number, outstandingArs: number) =>
  ({ ref, customerId, customer, currency, outstanding, outstandingArs }) as SaleListRow;

describe("saldos por cliente", () => {
  const rows = [row("A", "c1", "Ana", "USD", 100, 1_000), row("B", null, "Ana", "ARS", 50, 50), row("C", "c2", "Beto", "ARS", 5_000, 5_000), row("D", "c1", "Ana", "ARS", 300, 300)];
  const groups = groupPending(rows);
  it("junta los pedidos del mismo perfil sin mezclar monedas y ordena por deuda", () => {
    expect(groups.map((g) => g.rows.map((r) => r.ref))).toEqual([["C"], ["A", "D"], ["B"]]);
    expect(groups[1]).toMatchObject({ usd: 100, ars: 300, arsEquivalent: 1_300 });
  });
  it("no junta por nombre a quien no tiene perfil y conserva el total", () => {
    expect(groups[2]).toMatchObject({ customerId: null, name: "Ana" });
    expect(groups.reduce((n, g) => n + g.arsEquivalent, 0)).toBe(rows.reduce((n, r) => n + r.outstandingArs, 0));
  });
});
