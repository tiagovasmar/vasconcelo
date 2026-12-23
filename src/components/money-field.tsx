/** Signo que se ve al lado del número, igual que en los importes ya escritos del panel («$ 1.500», «USD 10,00»). */
export const CURRENCY_SIGN: Record<string, string> = { ARS: "$", USD: "USD", JPY: "JPY ¥", RMB: "RMB ¥" };

/** Envuelve un campo de importe y muestra su moneda pegada al número. El signo es visual: no cambia lo que se escribe ni lo que se guarda. */
export function MoneyField({ currency, children }: { currency: string; children: React.ReactNode }) {
  const sign = CURRENCY_SIGN[currency] ?? currency;
  return <span className="money-field" data-sign={sign} data-size={sign.length > 3 ? "l" : sign.length > 1 ? "m" : "s"}>{children}</span>;
}
