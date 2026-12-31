/**
 * Compras a Samurai (31/12/2026, regla del dueño): lo pagado a Samurai ya incluye producto, comisión, envío e impuestos hasta Estados Unidos. Lo único que se
 * paga después es el envío de Estados Unidos a Argentina, a una tarifa única por kilo y sin impuestos aparte. «SAMURASWORDSHOP» es la misma tienda, cargada
 * a mano con el precio final en dólares.
 */
export const SAMURAI_PATTERN = "samurai|samura\\s*sword";
export const isSamurai = (supplier: string) => new RegExp(SAMURAI_PATTERN, "i").test(supplier);
/** El tramo a Miami trae otra vez el envío de la factura (totales, hasta 5 % de diferencia): no se suma dos veces. Si no, es el envío por kilo a Argentina. */
export const repeatsInvoice = (loaded: number, invoiced: number) => invoiced > 0 && Math.abs(loaded - invoiced) <= invoiced * 0.05;
export type CostOrigin = "samurai" | "resto";

/**
 * Peso aproximado por carta que ocupa el producto, con su caja y su parte del embalaje. Sale del único envío real cargado (15 cajas, USD 210, que a USD 38
 * son unos 5,5 kg): una caja de 30 sobres pesa unos 0,38 kg. Es solo para estimar.
 */
const GRAMS_PER_CARD = 2.5;
export const estimatedGrams = (cards: number) => cards * GRAMS_PER_CARD;
