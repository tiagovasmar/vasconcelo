/**
 * Piezas de la landing mayorista directa que usan TAMBIÉN el navegador (sin base de datos ni secretos).
 */

/** Las tres formas de recibir el pedido. */
export const DIRECT_DELIVERY_METHODS = ["envio", "retiro", "encuentro"] as const;
export type DirectDeliveryMethod = (typeof DIRECT_DELIVERY_METHODS)[number];
export const DIRECT_DELIVERY_LABEL: Record<DirectDeliveryMethod, string> = {
  envio: "Envío a domicilio",
  retiro: "Retirar pedido",
  encuentro: "Punto de encuentro en CABA",
};

/** ¿Están cargados los datos bancarios para transferir? Sin alias o titular no se pide ninguna transferencia. */
export const bankReady = (t: { alias: string; titular: string }) => t.alias.trim().length > 0 && t.titular.trim().length > 0;
