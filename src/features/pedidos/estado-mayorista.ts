/**
 * Estado interno de un pedido mayorista en el panel, en dos ejes independientes:
 * - Saldo del cliente (pestañas «Pendientes» / «Finalizados»): solo cuentan los pagos CONFIRMADOS; un comprobante en revisión no es un pago.
 * - Logística (etiqueta): se deriva de los registros de costos del pedido y de los despachos que lo incluyen.
 * Nada se guarda aparte: se recalcula al leer, así cambia en cuanto se guarda un pago, el envío o el pago de impuestos.
 * Las etiquetas de logística son internas del panel; el cliente no las ve.
 */

export type BalanceTab = "pendientes" | "finalizados";

export const BALANCE_TAB_LABEL: Record<BalanceTab, string> = { pendientes: "Pendientes", finalizados: "Finalizados" };

/**
 * Total del pedido = importe acordado + costo de envío al cliente cuando el pedido lleva envío a domicilio.
 * null = falta definir algún importe del total (importe sin acordar o envío a domicilio sin cotizar).
 */
export function wholesaleOrderTotal(o: { agreedMinor: number | null; shippingRequired: boolean; shippingCostMinor: number | null }): number | null {
  if (o.agreedMinor === null) return null;
  if (o.shippingRequired && o.shippingCostMinor === null) return null;
  return o.agreedMinor + (o.shippingRequired ? o.shippingCostMinor ?? 0 : 0);
}

/** Finalizado solo si los pagos confirmados cubren un total definido (saldo en cero). Todo lo demás queda pendiente. */
export function balanceTab(o: { agreedMinor: number | null; shippingRequired: boolean; shippingCostMinor: number | null; confirmedMinor: number }): BalanceTab {
  const total = wholesaleOrderTotal(o);
  return total !== null && o.confirmedMinor >= total ? "finalizados" : "pendientes";
}

export type LogisticsFacts = {
  /** Hay un pago de producto al proveedor registrado (costo «Producto» vigente o artículo asignado a una compra). */
  productPaid: boolean;
  /** Hay un precio de envío del proveedor cargado (costo «Envío» vigente o costo de envío en un despacho del pedido). */
  freightLoaded: boolean;
  /** Hay un pago de impuestos de importación registrado (costo «Aduana» vigente o fecha de pago de aduana en un despacho). El importe estimado no cuenta. */
  taxesPaid: boolean;
};

export type LogisticsLabel = "proxima_entrega" | "en_camino" | "sin_despachar" | "sin_pedir";

export const LOGISTICS_LABEL: Record<LogisticsLabel, string> = {
  proxima_entrega: "Próxima entrega",
  en_camino: "En camino",
  sin_despachar: "Sin despachar",
  sin_pedir: "Sin pedir al proveedor",
};

/** Reglas en orden: la primera que se cumple define la etiqueta. */
export function logisticsLabel(f: LogisticsFacts): LogisticsLabel {
  if (f.taxesPaid) return "proxima_entrega";
  if (f.freightLoaded) return "en_camino";
  if (f.productPaid) return "sin_despachar";
  return "sin_pedir";
}

export const NO_LOGISTICS: LogisticsFacts = { productPaid: false, freightLoaded: false, taxesPaid: false };
