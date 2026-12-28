# Mercado Pago en el checkout minorista

Decisiones del dueño: un botón directo para pagar que acepte **solo dinero en cuenta**, con **confirmación automática** (22/12/2026). No aplica a mayoristas ni a encargos.

## Cómo funciona

1. En el carrito, con productos en stock, aparece «Mercado Pago» primero y ya elegido. El total lo calcula el servidor e incluye la mitad del envío por correo (`docs/ENVIO-CORREO.md`); la moto se cobra aparte. El logo es el oficial (`public/images/pagos/mercado-pago.svg`, de mercadopago.com.ar/mp/logo-oficial): no modificarlo y usarlo solo sobre blanco o el amarillo de la marca.
2. Se guarda el pedido y se crea un enlace que vence a los 30 minutos, con la referencia del pedido. Si Mercado Pago no confirma que excluyó tarjetas y los demás medios, no se redirige.
3. Cuando el pago se acredita, Mercado Pago avisa a `/api/mercadopago/aviso`. Se valida la firma y **se lee el pago en la API de Mercado Pago**: ni el aviso ni la vuelta del navegador prueban nada. Al volver al pedido se hace la misma comprobación, sin esperar el aviso.
4. Si está acreditado, en pesos, con dinero en cuenta, sin devoluciones y por el importe exacto, se registra el pago, se descuenta el stock y se le avisa al cliente. Se hace una sola vez por order.
5. Si el cliente vuelve a tocar «Pagar» por el mismo pedido, se cancela el enlace anterior sin pagar y se da otro. Si hay un pago acreditado o en curso, o no se puede comprobar, no se ofrece otro.

## Qué no se confirma solo

Importe distinto, otro medio o moneda, pedido cancelado, pago repetido, devolución o contracargo. En esos casos no se modifica nada: el pedido muestra «Mercado Pago, para revisar» y sale un correo a `ADMIN_EMAIL`. Si entró el pago pero faltó stock, el pago queda confirmado y llega el mismo aviso. No hay reintegros automáticos.

El cobro se registra por el importe bruto en la cuenta bancaria en pesos, igual que las transferencias. La comisión de Mercado Pago no se carga sola como gasto.

## Activarlo

1. En Mercado Pago Developers → Tus integraciones → la aplicación «Vasconcelo TCG» (Checkout Pro, **API de Orders**; Mercado Pago considera heredada la de Preferences): copiar el **Access Token** de producción.
2. En la misma aplicación, Webhooks → modo productivo: URL `https://vasconcelo.shop/api/mercadopago/aviso`, evento **Order (Mercado Pago)**. Guardar y copiar la **clave secreta**.
3. En Cloudflare, cargar como secretos `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET` (cargados por el dueño el 28/12/2026). `MP_SITE_URL` y `MP_WALLET_ENABLED` no son secretos y van en `vars` de `wrangler.jsonc`. Si falta alguna, el botón no aparece.

Las claves las carga el dueño; nunca van al repositorio ni a un chat. Para apagarlo: poner `MP_WALLET_ENABLED` en `"false"` y publicar. Hacerlo sin pagos en curso, porque también se dejan de procesar los avisos.

## Sin comprobar

No se probó con una cuenta real. Antes de difundirlo, hacer una compra chica y verificar que solo ofrezca dinero en cuenta y que el pedido quede pagado solo.
