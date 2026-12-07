import { AdminForm } from "@/components/admin-form";
import type { shipments } from "@/db/schema";
import { formatARS } from "@/lib/format";
import { quoteAmount } from "@/lib/taobao-quote";

type Shipment = typeof shipments.$inferSelect;
const CURRENCIES = [{ value: "USD", label: "Dólares (USD)" }, { value: "JPY", label: "Yenes (JPY)" }, { value: "ARS", label: "Pesos (ARS)" }];
const amount = (minor: number | null) => minor === null ? "" : String(minor / 100).replace(".", ",");
const rate = (r10k: number | null) => r10k === null ? "" : String(r10k / 10_000).replace(".", ",");

/** Importe original de un gasto del tramo con su moneda y los pesos que se reparten. */
export function legCostText(currency: string | null, original: number | null, pesos: number | null) {
  if (pesos === null) return "Pendiente";
  if (!currency || currency === "ARS" || original === null) return formatARS(pesos);
  return `${quoteAmount(original, currency === "JPY" ? "JPY" : "USD")} · ${formatARS(pesos)}`;
}

/** Moneda e importe guardados (los despachos anteriores al yen guardaban el envío en USD o en pesos sin moneda). */
function freightNow(s: Shipment) {
  if (s.freightCurrency) return { currency: s.freightCurrency, original: s.freightOriginalMinor, rate: s.freightCurrency === "ARS" ? null : s.freightRate10k };
  if (s.freightUsdMinor !== null) return { currency: "USD", original: s.freightUsdMinor, rate: s.freightRate10k };
  return { currency: s.freightMinor !== null ? "ARS" : "USD", original: s.freightMinor, rate: null };
}

/**
 * Costos de un tramo en la moneda en que se pagaron. Japón → Miami: envío (yenes o dólares) e impuestos. Miami → Argentina: envío en dólares e impuestos
 * solo si hubo (0 = sin impuestos; vacío = pendiente). Se guarda el importe original y la cotización; se reparten los pesos.
 */
type Suggested = { currency: string; amountMinor: number; rate10k: number | null };
export type CostSuggestion = { freight?: Suggested; customs?: Suggested; source: string };

export function ShipmentCostForm({ shipment: s, leg, suggest }: { shipment: Shipment; leg: "argentina" | "miami"; suggest?: CostSuggestion }) {
  const saved = freightNow(s);
  const f = suggest?.freight && s.freightMinor === null ? { currency: suggest.freight.currency, original: suggest.freight.amountMinor, rate: suggest.freight.rate10k } : saved;
  const sc = suggest?.customs && s.customsMinor === null ? suggest.customs : null;
  const customsCurrency = sc?.currency ?? s.customsCurrency ?? "ARS";
  return <>
  {suggest && <p className="mb-2 rounded-md bg-gold/25 p-2 text-sm" data-testid="sugerencia-factura">Completamos envío e impuestos con los de la compra <b>{suggest.source}</b> (factura), con su cotización. Revisalos y tocá guardar.</p>}
  <AdminForm key={`${s.updatedAt}`} endpoint="/api/admin/envios" fixed={{ action: "costs", shipmentId: s.id }} fields={[
    { name: "freightCurrency", label: leg === "miami" ? "Moneda del envío Japón → Miami" : "Moneda del envío Miami → Argentina", type: "select", required: true, options: CURRENCIES, defaultValue: f.currency },
    { name: "freightAmountMinor", label: "Costo del envío (en esa moneda)", type: "usd", placeholder: "0", defaultValue: amount(f.original), help: "Vacío = pendiente." },
    { name: "freightRateText", label: "Cotización del envío (pesos por 1 unidad de esa moneda)", defaultValue: rate(f.rate), help: "Para yenes escribí los pesos por yen (ej. 9,15). En dólares, si la dejás vacía se usa la cotización vigente de la tienda. En pesos no hace falta." },
    { name: "customsCurrency", label: leg === "miami" ? "Moneda de los impuestos del tramo a Miami" : "Moneda de impuestos y aduana", type: "select", required: true, options: CURRENCIES, defaultValue: customsCurrency },
    { name: "customsAmountMinor", label: leg === "miami" ? "Impuestos del tramo Japón → Miami" : "Impuestos y aduana en Argentina", type: "usd", placeholder: "0", defaultValue: sc ? amount(sc.amountMinor) : amount(s.customsOriginalMinor ?? s.customsMinor),
      help: leg === "miami" ? "Vacío = pendiente; 0 si no pagaste impuestos." : "Si este tramo no paga impuestos (por ejemplo, Miami → Argentina), escribí 0. Vacío = pendiente." },
    { name: "customsRateText", label: "Cotización de los impuestos (pesos por 1 unidad)", defaultValue: customsCurrency === "ARS" ? "" : rate(sc ? sc.rate10k : s.customsRate10k), help: "Solo si los impuestos no se pagaron en pesos." },
  ]} submit={leg === "miami" ? "Guardar costos del tramo a Miami" : "Guardar costos del despacho"} />
  </>;
}
