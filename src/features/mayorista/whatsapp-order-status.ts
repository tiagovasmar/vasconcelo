export const WHATSAPP_ORDER_STATUS = {
  primero: "mayorista_whatsapp_primero",
  habitual: "mayorista_whatsapp_habitual",
} as const;

export function awaitingWholesaleWhatsapp(status: string) {
  return status === WHATSAPP_ORDER_STATUS.primero || status === WHATSAPP_ORDER_STATUS.habitual;
}
