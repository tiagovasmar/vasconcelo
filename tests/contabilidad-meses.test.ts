import { describe, expect, it } from "vitest";
import { currentAccountingMonth, monthPeriod, monthsSince } from "@/features/contabilidad/period";

describe("Meses de facturación", () => {
  it("lista del mes actual al de la primera operación, cruzando el año", () => {
    expect(monthsSince("2026-11-15", "2027-02")).toEqual(["2027-02", "2027-01", "2026-12", "2026-11"]);
    expect(monthsSince(undefined, "2026-12")).toEqual(["2026-12"]);
    expect(monthsSince("2027-01-03", "2026-12")).toEqual(["2026-12"]); // una fecha futura no agrega meses
  });
  it("arma el período completo, también en febrero, y usa la hora argentina", () => {
    expect(monthPeriod("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(currentAccountingMonth(new Date("2027-01-01T02:00:00Z"))).toEqual({ month: "2026-12", period: { from: "2026-12-01", to: "2026-12-31" } });
  });
});
