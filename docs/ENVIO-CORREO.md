# Envío por correo a mitad de costo

Decisión del dueño (22/12/2026): los envíos van por correo, con un costo aproximado por lugar; el cliente paga la mitad y la tienda la otra mitad.

## Tarifas de partida

Correo Argentino, MiCorreo, Clásico a domicilio, hasta 1 kg, vigentes desde el 1/12/2026:

| Zona | Provincias | Costo | Paga el cliente |
| --- | --- | --- | --- |
| 1 | CABA, Buenos Aires, Córdoba, Entre Ríos, La Pampa, Santa Fe | $10.841 | $5.400 |
| 2 | Resto del país | $11.808 | $5.900 |
| 3 | Salta, Jujuy, Chubut, Santa Cruz, Tierra del Fuego | $11.894 | $5.900 |

Fuente: tabla de zendaenvios.com, que mide la API de MiCorreo (consultada el 22/12/2026). No es una publicación oficial: la encomienda de mostrador que publica Correo Argentino es más cara ($20.700 regional y $28.000 nacional hasta 1 kg).

Se cambian en **Configuración de la tienda → Costo del correo**. Se guardan en `admin_settings` (`shipping_rates`), sin migración. Correo subió las tarifas tres veces entre septiembre y diciembre de 2026.

## Reglas

- La mitad se redondea a $100, la calcula el servidor y queda fija en el pedido. Entra en el total que se transfiere o se paga con Mercado Pago.
- El importe **no depende del peso**: un pedido de más de 1 kg cuesta más y la diferencia la paga la tienda (5 kg: de $17.929 a $22.161).
- En `order_tracks.shipping_cost_minor` de una compra de stock queda la parte del cliente, ya incluida en `agreed_minor`. Se cuenta como ingreso; el pago al correo se carga como gasto.
- Moto: costo y cobertura a confirmar por WhatsApp. Retiro: sin costo.

## Datos personales

Correo y moto piden DNI, teléfono y domicilio. Se guardan con el pedido y se ven en el panel. El DNI y la calle no van en el mensaje de WhatsApp, y el DNI no se guarda en el navegador.
