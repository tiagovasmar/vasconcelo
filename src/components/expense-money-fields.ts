import type { FormField } from "@/components/admin-form";

/**
 * Campos de importe para cualquier gasto del panel: moneda (pesos o dólares), importe en esa moneda y cotización opcional. En dólares, si la cotización
 * queda vacía se usa la vigente de la tienda; el gasto se guarda en su moneda y suma en pesos en los resultados.
 */
export function expenseMoneyFields(opts: { amountLabel?: string; optionalAmount?: boolean; defaultAmount?: string; defaultCurrency?: string } = {}): FormField[] {
  return [
    { name: "currency", label: "Moneda del gasto", type: "select", required: true, defaultValue: opts.defaultCurrency ?? "ARS", options: [{ value: "ARS", label: "Pesos (ARS)" }, { value: "USD", label: "Dólares (USD)" }] },
    { name: "amountMinor", label: opts.amountLabel ?? "Importe (en la moneda elegida)", type: "pesos", currencyFrom: "currency", ...(opts.optionalAmount ? { optional: true } : { required: true }), ...(opts.defaultAmount ? { defaultValue: opts.defaultAmount } : {}) },
    { name: "rateText", label: "Cotización en pesos por dólar (solo si es en USD)", currency: "ARS", optional: true, maxLength: 30, help: "Vacía = cotización vigente de la tienda. En pesos no hace falta." },
  ];
}
