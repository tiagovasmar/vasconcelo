
/** Preguntas frecuentes actuales de «Cómo comprar». Si el panel no tiene preguntas propias, se muestran estas. */
export function defaultFaq(payOnDelivery: string): Array<{ q: string; a: string }> {
  return ([
  ["¿Qué formas de pago aceptan?", `Mercado Pago, transferencia o efectivo. Con Mercado Pago o transferencia y productos en stock finalizás la compra en la web; en efectivo se coordina por WhatsApp. ${payOnDelivery}`],
  ["¿Pago en la web?", "No te pedimos datos de tarjeta o banco. Con Mercado Pago, pagás dentro de Mercado Pago. Con transferencia, transferís desde tu banco al alias que te mostramos al finalizar."],
  ["¿Cuándo queda confirmada mi compra?", "Con Mercado Pago, cuando se acredita el pago. Con transferencia, cuando subís el comprobante apartamos tus productos, y el pago queda confirmado cuando la tienda verifica el ingreso. Subir el comprobante no confirma el pago por sí solo."],
  ["¿Cuánto cuesta el envío?", "Por correo a domicilio pagás la mitad y la otra mitad la ponemos nosotros. El importe aparece en el carrito cuando elegís tu provincia y ya queda incluido en el total. La moto en CABA y AMBA se cotiza por WhatsApp, y el retiro no tiene costo."],
  ["¿Abrir WhatsApp confirma mi compra?", "No. En pedidos en efectivo, abrir el chat no confirma pago, reserva ni venta: hasta que la tienda te confirme, el pedido es una consulta."],
  ["¿Qué significan En stock, Próximamente y Sin stock?", "En stock: unidades propias confirmadas, para entrega inmediata. Próximamente: hay un ingreso anunciado, todavía no disponible. Sin stock: por ahora no hay unidades para comprar. Si falta confirmar la disponibilidad, lo indicamos."],
  ["¿Los productos son originales?", "Sí, todos los productos que vendemos son originales."],
  ["¿Qué contiene un sobre o una caja?", "El contenido es aleatorio. En cada ficha mostramos idioma, sobres, cartas por sobre y estado del sellado cuando están informados, y separamos las cantidades físicas de las garantías documentadas. Si un dato falta, figura «A confirmar»."],
  ["¿Las probabilidades son oficiales?", "Solo las marcamos como oficiales cuando una fuente las publica para ese producto, idioma y región. Si no hay evidencia, figura «Dato no disponible» (no significa 0 %)."],
  ["¿Necesito una cuenta?", "No. Con cuenta podés guardar favoritos y ver tus pedidos en Mi cuenta."],
] as Array<[string, string]>).map(([q, a]) => ({ q, a }));
}
