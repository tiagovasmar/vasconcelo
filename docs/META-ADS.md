# Meta Ads: píxel y compras confirmadas

Implementado en local. Sin ID real, sin token y desactivado por defecto. No se publicó ni se conectó una cuenta de Meta.

## Conectar el píxel

1. En el Administrador de eventos de Meta crear o elegir el conjunto de datos de la tienda y su conexión web/píxel.
2. Abrir `/admin/meta` (Configuración → Meta Ads), pegar el ID numérico, activar y guardar.
3. Abrir una pestaña nueva de la tienda. El píxel se descarga únicamente en páginas públicas admitidas y después de aceptar publicidad. La elección se puede cambiar desde «Cookies».
4. En «Probar eventos» de Meta verificar visitas, producto, carrito y generación de consultas. La instalación no supone que Meta haya validado el dataset: eso se comprueba allí con un ID real.

El ID es público; el token jamás se pega en ese campo. No instalar también el mismo píxel con otra etiqueta o herramienta de eventos, para evitar conteos duplicados.

## Eventos

| Evento | Momento | Importe |
| --- | --- | --- |
| PageView | Navegación por páginas públicas admitidas | Ninguno |
| ViewContent | Abrir una ficha de producto | Precio mostrado ARS si existe |
| Search | Buscar productos | Término saneado, sin contacto ni tokens |
| AddToCart | Sumar unidades efectivas de compra; no al alcanzar el máximo | Unidades agregadas × precio unitario ARS |
| InitiateCheckout | Abrir el carrito con productos para comprar | Subtotal del carrito, previo a descuentos |
| Lead | Consulta minorista o pedido mayorista guardado; solicitud de cuenta mayorista guardada | Total validado de la consulta cuando está disponible; no equivale a cobro |
| Contact | Clic en un enlace público a WhatsApp | Ninguno |
| WholesaleOrderSubmitClick (personalizado) | Botón final de pedido mayorista («Enviar pedido mayorista» con cuenta, «Confirmar pedido» en `/mayorista-directo`) una vez que el formulario pasó la validación local, justo antes de la solicitud; se registra aunque la solicitud falle | Ninguno. Solo `channel` (`cuenta`/`directo`), `num_items` y `content_ids` |
| WholesaleOrderSubmitted (personalizado) | El servidor respondió con la referencia del pedido mayorista creado (también en una respuesta repetida por idempotencia) | Ninguno. Mismos tres parámetros; `Lead` se sigue enviando aparte |
| Purchase | Servidor: cobro completo del pedido, venta registrada vinculada a una consulta web o cierre de una venta agendada vinculada | Total acordado/vendido y moneda real; sin sumar señas ni excedentes |

Identificadores de catálogo: `product.id`. El servidor usa un `event_id` estable por pedido y no vuelve a enviar una compra ya recibida. Las consultas y reservas no se envían como Purchase. Los eventos del navegador tienen identificadores por acción; Lead además se recuerda entre recargas del mismo pedido. Los eventos mayoristas: el clic usa el ID `wholesale-click:<clave de idempotencia>` (un doble toque o un reintento del mismo pedido armado no lo duplica; un pedido nuevo, sí) y el enviado usa `wholesale-submitted:<referencia>`, recordado entre recargas. Ver [META-EVENTOS-MAYORISTAS.md](META-EVENTOS-MAYORISTAS.md).

## API de conversiones

Para medir compras que se confirman después por WhatsApp sin esperar una nueva visita del cliente:

- Configurar `META_CONVERSIONS_ACCESS_TOKEN` como variable privada del servidor. Nunca usar un nombre `NEXT_PUBLIC_*` ni guardar el token en el navegador o en la base de configuración.
- Para pruebas se puede configurar `META_TEST_EVENT_CODE`. Retirarlo al pasar a medición real.
- El envío se intenta después de registrar cobros y ventas. Si Meta falla, el registro financiero no se revierte: queda una conversión pendiente con reintento y diagnóstico en `/admin/meta`. Se puede reintentar desde ese panel; nuevas confirmaciones también procesan pendientes. No hay un trabajo periódico habilitado.
- Se usa Graph API v25.0. Las compras confirmadas por el dueño se informan con `action_source: system_generated`; no se hacen pasar por un pago online.
- Las operaciones necesitan una atribución consentida capturada al generar su consulta web. No se atribuyen ventas manuales sin consulta, operaciones históricas previas a la conexión ni visitantes que rechazaron publicidad.
- No se mandan eventos con más de siete días de antigüedad. El panel muestra cuándo fueron omitidos. La fecha financiera original no se sustituye por una fecha nueva para forzar atribuciones.

El servidor envía identificadores `_fbp`/`_fbc` cuando existen, un identificador aleatorio de navegador hasheado, agente de usuario, IDs de productos e importe/moneda. No envía nombre, teléfono, correo, mensajes ni datos bancarios. El token viaja en Authorization y los diagnósticos no guardan respuestas completas ni credenciales.

## Consentimiento, exclusiones y límites

- SDK bloqueado antes de aceptar; también se respeta Global Privacy Control y DNT.
- Excluidos `/admin`, cuentas, pedidos privados y consultas con referencias. URLs públicas con datos de contacto o tokens también se excluyen porque el SDK puede leer la URL.
- Retirar permiso pausa el navegador y revoca atribuciones pendientes de ese navegador, vaciando los identificadores publicitarios guardados. No elimina eventos que Meta ya recibió.
- El SDK de Meta puede procesar datos técnicos del navegador, incluida la IP. El servidor no envía IP, nombres ni datos de contacto.
- El bloqueo de publicidad y la elección de cada visitante limitan la medición; no se promete rastrear a todos.
- Anular o devolver una venta no borra retroactivamente una conversión que Meta ya recibió. Antes de enviarse, se vuelve a verificar que no haya cancelación ni pérdida del cobro completo.

## Publicación y verificación

Aplicar `0021_meta_ads_conversiones` antes de desplegar el código. Incluye `meta_order_attributions` y `meta_conversion_events`, también contempladas en respaldo/restauración; los respaldos viejos siguen siendo válidos. Las migraciones anteriores pendientes deben aplicarse en orden. El ID y los tokens reales siguen pendientes; no están en los archivos versionados.

Verificaciones locales: pruebas PostgreSQL de configuración, atribución, señas/saldos/excedentes, deduplicación, rechazo de consentimiento, GPC/DNT, revocación, errores y reintentos de red, fechas y anulaciones; regresiones de cobros y backups. Prueba en navegador con SDK simulado (sin enviar a Meta): configuración, rechazo/aceptación, PageView, Search, ViewContent, AddToCart, InitiateCheckout, Lead y exclusión de páginas privadas. La aceptación final de eventos por Meta se verificará al conectar credenciales reales.

Referencias oficiales: [eventos del píxel](https://developers.facebook.com/documentation/meta-pixel/implementation/conversion-tracking), [parámetros de la API de conversiones](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/v25.0/).
