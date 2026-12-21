import { usdToArsExactMinor } from "../fx/convert";

type Charge = { amountMinor: number; currency: "ARS" | "USD"; kind: string; personal: boolean; state: string; expenseId: string | null };
type Cost = { id: string; amountMinor: number; amountUsdMinor: number | null };

// Solo las filas del resumen definen el ciclo. Los gastos sugeridos pueden ser de otras fechas.
export function cycleSpend(charges: Charge[], costs: Cost[], rate10k: number | null) {
  const byId = new Map(costs.map(e => [e.id,e]));
  let ars = 0, usd = 0, linked = 0, unlinked = 0, estimated = false, missingRate = false;
  for (const c of charges) {
    if (c.personal || c.state === "descartada" || c.kind === "saldo_anterior" || c.kind === "pago") continue;
    let amount = c.amountMinor;
    if (c.currency === "ARS") ars += amount;
    else {
      usd += amount;
      const cost = c.expenseId && byId.get(c.expenseId);
      // Una cuota aporta solo su parte del gasto original, con la conversión guardada.
      if (cost && cost.amountUsdMinor && cost.amountUsdMinor > 0) {
        amount = Math.sign(amount)*Math.round(cost.amountMinor*(Math.abs(amount)/cost.amountUsdMinor));
      } else if (rate10k) {
        amount = Math.sign(amount)*usdToArsExactMinor(Math.abs(amount), rate10k);
        estimated = true;
      } else { missingRate = true; continue; }
    }
    if (c.expenseId) linked += amount; else unlinked += amount;
  }
  return { ars, usd, linked, unlinked, estimated, missingRate };
}