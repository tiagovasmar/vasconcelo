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
 * Costos de un tramo en la moneda en que se pagaron. Hacia Miami: envío (yenes o dólares); los impuestos ya vienen incluidos, así que son opcionales y van plegados. Miami → Argentina: envío en dólares e impuestos
 * solo si hubo (0 = sin impuestos; vacío = pendiente). Se guarda el importe original y la cotización; se reparten los pesos.
 */
type Suggested = { currency: string; amountMinor: number; rate10k: number | null };
export type CostSuggestion = { freight?: Suggested; customs?: Suggested; source: string };

/** Casilla que pasa la mercadería al stock al guardar los impuestos. Solo si el despacho a Argentina tiene unidades sin recibir. */
export const toStockField = (pending: number) => pending > 0 ? [{ name: "toStock", type: "checkbox" as const, defaultValue: true,
  label: `Con los impuestos pagos, pasar ${pending === 1 ? "la unidad" : `las ${pending} unidades`} a mi stock ahora (lo de clientes queda para sus pedidos)` }] : [];

export function ShipmentCostForm({ shipment: s, leg, suggest, pending = 0 }: { shipment: Shipment; leg: "argentina" | "miami"; suggest?: CostSuggestion; pending?: number }) {
  const saved = freightNow(s);
  const f = suggest?.freight && s.freightMinor === null ? { currency: suggest.freight.currency, original: suggest.freight.amountMinor, rate: suggest.freight.rate10k } : saved;
  const sc = suggest?.customs && s.customsMinor === null ? suggest.customs : null;
  const customsCurrency = sc?.currency ?? s.customsCurrency ?? "ARS";
  // Hacia Miami los impuestos quedan plegados, salvo que ya haya un importe guardado o sugerido por la factura.
  const foldCustoms = leg === "miami" && !sc && !s.customsMinor;
  return <>
  {suggest && <p className="mb-2 rounded-md bg-gold/25 p-2 text-sm" data-testid="sugerencia-factura">Completamos envío e impuestos con los de la compra <b>{suggest.source}</b> (factura), con su cotización. Revisalos y tocá guardar.</p>}
  <AdminForm key={`${s.updatedAt}`} endpoint="/api/admin/envios" fixed={{ action: "costs", shipmentId: s.id }} fields={[
    { name: "freightCurrency", label: "Moneda del envío", type: "select", required: true, options: CURRENCIES, defaultValue: f.currency },
    { name: "freightAmountMinor", label: "Costo del envío", type: "usd", currencyFrom: "freightCurrency", placeholder: "0", defaultValue: amount(f.original), help: "Vacío = pendiente." },
    { name: "freightRateText", label: "Pesos por 1 dólar o 1 yen del envío", currency: "ARS", defaultValue: rate(f.rate), help: "En dólares, vacío = cotización de la tienda. En yenes es obligatoria (ej. 9,15)." },
    { name: "customsCurrency", label: "Moneda de los impuestos", type: "select", required: true, options: CURRENCIES, defaultValue: customsCurrency },
    { name: "customsAmountMinor", label: leg === "miami" ? "Impuestos" : "Impuestos y aduana", type: "usd", currencyFrom: "customsCurrency", placeholder: "0", defaultValue: sc ? amount(sc.amountMinor) : amount(s.customsOriginalMinor ?? s.customsMinor),
      help: leg === "miami" ? "Opcional: ya están incluidos en el envío. Cargalos solo si pagaste aparte." : "Escribí 0 si no pagaste. Vacío = pendiente." },
    { name: "customsRateText", label: "Pesos por 1 dólar o 1 yen de los impuestos", currency: "ARS", defaultValue: customsCurrency === "ARS" ? "" : rate(sc ? sc.rate10k : s.customsRate10k), help: "Solo si los impuestos no se pagaron en pesos." },
    ...(leg === "argentina" ? toStockField(pending) : []),
  ]} secondary={{ names: ["freightRateText", "customsRateText", ...(foldCustoms ? ["customsCurrency", "customsAmountMinor"] : [])],
    summary: `${foldCustoms ? "impuestos, solo si pagaste aparte, y " : ""}cotizaciones (obligatoria si pagaste en yenes)` }}
    submit="Guardar costos" />
  </>;
}
