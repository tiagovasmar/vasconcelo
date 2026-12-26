/** Marca de una línea del pedido que pasó de «por encargo» a salir del stock propio. No es un producto agregado: el cliente ya lo había pedido. */
export const stockCoverId = (inquiryId: string, key: string) => `${inquiryId}:cubre:${key}`;
export const isStockCover = (additionId: string | null | undefined) => Boolean(additionId?.includes(":cubre:"));
