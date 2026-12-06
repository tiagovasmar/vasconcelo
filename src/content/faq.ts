import { encargo } from "@/content/politicas";

/** Preguntas frecuentes actuales de «Cómo comprar». Si el panel no tiene preguntas propias, se muestran estas. */
export function defaultFaq(payOnDelivery: string): Array<{ q: string; a: string }> {
  return ([
  ["¿Qué formas de pago aceptan?", `Transferencia o efectivo. Con transferencia y productos en stock finalizás la compra en la web; en efectivo se coordina por WhatsApp. ${payOnDelivery}`],
  ["¿Pago en la web?", "No se cobra nada en el sitio ni te pedimos datos de tarjeta o banco. Transferís desde tu banco al alias que te mostramos al finalizar."],
  ["¿Cuándo queda confirmada mi compra?", "Cuando subís el comprobante apartamos tus productos, y el pago queda confirmado cuando la tienda verifica el ingreso. Subir el comprobante no confirma el pago por sí solo."],
  ["¿Por qué el envío figura aparte?", "Porque el costo y el plazo dependen de la localidad y del medio elegido. El total que ves corresponde a los productos; el envío se cotiza y se paga aparte, y lo coordinamos por WhatsApp. Con retiro no hay costo de envío."],
  ["¿Qué es un encargo?", `Es una consulta por un producto sin precio o stock confirmado (o agotado). Consultar no reserva mercadería: la disponibilidad, la cotización y la fecha se confirman antes. Una vez cotizado, podés encargar abonando una seña del ${encargo.senaPercent}%; el saldo (${100 - encargo.senaPercent}%) y la entrega se coordinan con la tienda. Los plazos, la devolución de la seña y la vigencia de la cotización se informan cuando estén definidos.`],
  ["¿Abrir WhatsApp confirma mi compra?", "No. En pedidos en efectivo o por encargo, abrir el chat no confirma pago, reserva ni venta: hasta que la tienda te confirme, el pedido es una consulta."],
  ["¿Qué significan En stock, Próximamente y Por encargo?", "En stock: unidades propias confirmadas, para entrega inmediata. Próximamente: hay un ingreso anunciado, todavía no disponible. Por encargo: sin stock propio, se consulta y se cotiza. Si falta confirmar la disponibilidad, lo indicamos."],
  ["¿Qué contiene un sobre o una caja?", "El contenido es aleatorio. En cada ficha mostramos idioma, sobres, cartas por sobre y estado del sellado cuando están informados, y separamos las cantidades físicas de las garantías documentadas. Si un dato falta, figura «A confirmar»."],
  ["¿Las probabilidades son oficiales?", "Solo las marcamos como oficiales cuando una fuente las publica para ese producto, idioma y región. Si no hay evidencia, figura «Dato no disponible» (no significa 0 %)."],
  ["¿Necesito una cuenta?", "No. Con cuenta podés guardar favoritos y ver tus pedidos en Mi cuenta."],
] as Array<[string, string]>).map(([q, a]) => ({ q, a }));
}
