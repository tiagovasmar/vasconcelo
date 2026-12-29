# Landing mayorista directa (`/mayorista-directo`)

Pedido del dueño del 02/12/2026. Landing para quien llega desde reels y anuncios de Instagram: ve precios, arma un surtido, manda una consulta o un pedido y, cuando el dueño confirma la cotización, reserva con una transferencia. Funciona desde el celular y **sin crear cuenta**. Estado: **solo local, sin publicar**.

## Pedido del dueño (29/12/2026): catálogo en PDF

- «Llevate el catálogo en PDF», arriba de los filtros: compartir o descargar todos los productos publicados. Ver `docs/EXPORTAR-MAYORISTA.md`.

## Corrección del dueño (06/12/2026): contacto solo por WhatsApp

- Se quitó «Hacer una consulta» (botón del carrito, de preguntas frecuentes y formulario de la landing cerrada). La ruta `/api/mayorista-directo/consulta` sigue existiendo pero la página ya no la usa.
- Globo de WhatsApp fijo en la esquina derecha (número de pedidos mayoristas del panel; arriba de la barra del carrito en celular). «Volver al inicio» pasó a la izquierda.
- El pedido se cierra por WhatsApp con **un solo botón** («Enviar pedido por WhatsApp»): guarda el pedido y abre el chat con el resumen en la misma pestaña (anda dentro del navegador de Instagram). Al volver se ve el pedido guardado con el botón para reintentar y el seguimiento.
- Sin cambios en precios, mínimo, seña ni circuito de pago.
- Panel: el menú «Mayorista» y la pestaña «Solicitudes» muestran cuántas solicitudes hay por aprobar o esperando WhatsApp.
- Panel: «Solicitud de pedido» muestra el total de cada solicitud en USD (con ≈ pesos de la cotización guardada en el pedido). En la ficha, subtotal y total acordado van en USD y pesos; una solicitud cotizada en USD se aprueba en USD por defecto (la aprobación en pesos queda en un desplegable).

## Corrección del dueño (02/12/2026, cuarta vuelta)

- **Precio negociable:** los precios publicados valen para pedidos de **menos de 10 cajas**; desde 10 cajas el precio se negocia según la cantidad (aviso en el catálogo, en el banner, en las preguntas frecuentes y en el resumen cuando el surtido llega a 10 cajas). El pedido se puede enviar igual: el sistema guarda los precios publicados como estimado y el dueño acuerda el importe en el panel, como siempre. No se fijó ningún descuento por volumen.
- **Zona y entrega:** el formulario pide primero **de dónde es** (CABA, alrededores de CABA, fuera de Buenos Aires). En CABA y alrededores: retiro, **«Te lo llevamos (según la cantidad)»** (entrega en mano, se confirma por WhatsApp; si no corresponde se coordina retiro o envío) o envío. Fuera de Buenos Aires: envío (o retiro). El servidor rechaza la entrega en mano fuera de CABA y alrededores. La entrega se describe con un solo texto (`describeDirectDelivery`) en el pedido, el seguimiento, el panel y el WhatsApp; los pedidos viejos sin zona se siguen leyendo.
- **Fotos en el resumen:** cada producto elegido muestra su foto en «Tu pedido».
- **Aviso al dueño:** al guardarse un pedido se encola un **correo a `ADMIN_EMAIL`** (cola de avisos existente, una sola vez por pedido, con enlace a la ficha del panel). Si falla el envío, el pedido queda igual y el aviso, pendiente. Sin `ADMIN_EMAIL` no se encola nada.
- **WhatsApp con el resumen:** al terminar, el botón **«Mandanos el resumen por WhatsApp»** abre WhatsApp al número de la tienda con el pedido escrito por el servidor (referencia, nombre, productos con precio unitario en USD, total y seña en negrita/USD, entrega). **No se envía solo:** la persona tiene que tocar «Enviar», y abrirlo no prueba que se haya mandado. Sin `WHATSAPP_NUMBER` el botón no aparece. No hay WhatsApp automático (requeriría la API de WhatsApp Business y una autorización aparte).

## Corrección del dueño (02/12/2026, segunda vuelta)

- Rediseño completo: banner editorial con fotos de cajas recortadas (sin marcas de agua del proveedor) y cuatro datos numerados (mínimo, precios en USD, seña, entrega); sección «Cómo es el pedido» en 4 pasos con «La seña, en simple» (10% del total confirmado, se descuenta, se transfiere en pesos con la cotización del día de la confirmación, ejemplo USD 1.000 → USD 100 + USD 900); preguntas frecuentes al final.
- **Precios en USD** en fichas, resumen, barra móvil y seguimiento estimado; los pesos quedan como referencia chica («≈ $ … hoy»). La seña se sigue transfiriendo en pesos.
- Catálogo dividido por **juego** (Pokémon japonés / chino, One Piece, Dragon Ball), **categoría** (cajas de sobres, cajas Slim, especiales y sets, sobres sueltos), **colección** (selector agrupado por serie) y búsqueda; los productos se muestran en secciones por **juego e idioma** (Pokémon · Japonés, Pokémon · Chino simplificado, One Piece · Japonés, One Piece · Chino simplificado, Dragon Ball · Japonés; corrección del dueño: no dividir por serie o era). Dentro de cada sección, ordenados sin subtítulos por tipo (cajas, cajas Slim, especiales y bundles, sobres) y, en cada tipo, de la colección más nueva a la más vieja. Grilla de 2 columnas en celular, 3 en tableta y 4 en escritorio.
- Ficha nueva: número y categoría, código, foto grande, colección, formato, idioma, «no suma al mínimo» cuando corresponde, precio por unidad en USD, tramos y botón «Agregar».
- El pedido compara el **total en USD** (`expectedTotalUsdMinor`): si solo cambió el dólar no es un cambio de precio; si cambió un precio en USD responde `stale`.
- «Catálogo vacío»: la vista previa ficticia solo tenía tramos de prueba de Pokémon. Ahora `scripts/dev-pedidos.ts` replica los precios mayoristas YA aprobados y publicados con sus scripts (27 cajas Bandai de `bandai-mayorista-noviembre.json`, VSTAR Universe USD 150 y Chasing Glory Together Slim USD 42). En la tienda real se ve lo que esté publicado en `/admin/mayoristas`.

## Qué es y qué no es

- Pública por enlace, pero **fuera del menú, del pie y de buscadores** (`noindex, nofollow`; el sitio no tiene sitemap). No muestra el encabezado, el pie ni el carrito minorista: tiene su propia cabecera Vasconcelo.
- Usa **solo productos habilitados con tramos mayoristas PUBLICADOS** y respeta el mismo interruptor de apertura de `/admin/mayoristas` (condiciones definidas + al menos un tramo publicado). Con el catálogo cerrado no muestra ni un precio: solo deja hacer una consulta.
- El catálogo de cuentas aprobadas (`/mayoristas/catalogo`) **no cambió**: sigue exigiendo cuenta aprobada. La landing aplica el acceso de invitado.
- Un pedido es una **consulta** del sistema existente (`orderKind = mayorista`, `source = web`, sin cuenta) con seguimiento abierto en «Solicitud recibida». **No reserva ni descuenta stock**, no es una venta y abrir WhatsApp no prueba nada.

## Reglas

| Tema | Regla |
| --- | --- |
| Moneda | Los precios mayoristas se muestran en **USD**; el equivalente en pesos (cotización del sitio) es referencia. Se transfiere en pesos. |
| Precios | Mismo cálculo que el catálogo mayorista (`priceWholesale` en `src/features/mayorista/precios.ts`): tramos por cantidad, regla de combinación, cotización única del sitio (múltiplos de $100) y promociones del canal mayorista. Lo calcula el servidor. |
| Mínimo | El de `/admin/mayoristas` (`minBoxes`; en la base ficticia, 3 cajas). Cuentan solo las fichas `kind: "box"`, como en el catálogo existente. Se pueden combinar colecciones, idiomas y juegos. |
| Seña | 10% (`mayorista.senaPercent`), calculada con `senaFor` sobre el total (en USD si hay referencia USD, convertida a pesos). Saldo = total − seña, al recibir. |
| Envío | «A confirmar»: no entra en el total estimado. Retiro en Av. Rivadavia 14600, horario por WhatsApp. |
| Precio que cambió | Si el total que vio la persona no coincide con el del servidor, responde `stale` con la cotización nueva; la landing la muestra y pide revisar. Nada se guarda con un total distinto del mostrado. |
| Doble toque / reintento | Clave de idempotencia del navegador + cookie de sesión: devuelve el **mismo** pedido y el mismo enlace. Con otra sesión, la misma clave no revela nada (422). |
| Privacidad | El seguimiento se abre con la cookie httpOnly de la sesión que hizo el pedido o con el enlace privado firmado `?k=` (HMAC con `BETTER_AUTH_SECRET`). La referencia sola responde 404. Los comprobantes se descargan con el mismo control. |
| Atribución | Se guardan solo `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` (sin correos ni números largos) en `inquiry_attributions`. Nunca nombre, teléfono, dirección ni comprobantes. |
| Meta | Si el píxel está configurado y hay consentimiento: `AddToCart` al sumar un producto, `Lead` al enviar el pedido y `Contact` al enviar una consulta, solo con IDs de producto y valor. La compra se informa por el circuito servidor existente (`queueMetaPurchase`) cuando corresponde. El seguimiento privado no carga el píxel. |

## Estados de pago que ve el cliente (`/seguimiento/REF?k=…`)

1. **Pedido recibido**: total y seña **estimados** y el aviso «Te confirmamos disponibilidad y monto antes de transferir». Todavía no se muestra el formulario del comprobante.
2. **Seña pendiente**: con el total acordado y la etapa «Producto, disponibilidad e importe confirmados», aparece el importe exacto en pesos, el alias y el titular de `src/content/transferencia.ts`, botones **Copiar alias** y **Copiar importe**, el saldo para la entrega y el formulario del comprobante.
3. **Comprobante en revisión**: estado, fecha y monto informado. No se vuelven a mostrar instrucciones para pagar el mismo importe.
4. **Seña confirmada**: el pago confirmado y lo que queda por pagar.

## Cómo revisar un pedido y confirmar la seña (panel)

1. **Admin → Pedidos → Mayoristas** (`/admin/pedidos?tipo=mayorista`): el pedido figura como invitado. En la ficha, el recuadro **«Origen: landing mayorista directa»** muestra la campaña UTM, la entrega (dirección y «costo de envío a confirmar») y un botón para **copiar el enlace privado** del seguimiento.
2. Revisá disponibilidad y precio. En **Pagos**, guardá el **total acordado** (en USD con la cotización guardada, o en pesos). Si hay envío, sumalo al total acordado o acordalo aparte.
3. En **Etapa del pedido**, pasá a «Producto, disponibilidad e importe confirmados» con la fecha real. Desde ese momento el cliente ve la seña exacta, el alias y el formulario.
4. Cuando el cliente sube el comprobante aparece en **Comprobantes subidos** como «Pendiente de revisión». Verificá la acreditación en el banco.
5. En **Registrar seña**, cargá el importe recibido, elegí el comprobante y confirmá. El seguimiento pasa a «Seña confirmada» con el saldo restante.

Las consultas sin pedido quedan en **Admin → Consultas** (con el surtido adjunto si lo había). Las métricas por campaña (consultas, pedidos enviados y señas confirmadas, separados) están en **Admin → Mayoristas → Landing mayorista directa**.

## Archivos

- Página: `src/app/mayorista-directo/page.tsx` · interfaz: `src/components/direct-wholesale.tsx` · `src/components/copy-button.tsx`.
- Servicio: `src/features/mayorista/directo.ts` (catálogo, cotización, consulta, pedido, enlace, métricas). Núcleo compartido: `priceWholesale` y `guestWholesaleAccess` en `precios.ts`.
- API: `src/app/api/mayorista-directo/{cotizar,consulta,pedido}/route.ts` · sesión de invitado: `src/server/guest-session.ts` · la cookie la entrega `cotizar`, antes de habilitar el botón de pedir; la página en sí es igual para todos.
- Seguimiento: `src/app/seguimiento/[ref]/page.tsx` + `src/components/order-tracking.tsx` (prop `direct`). Acceso: `canView` en `src/features/pedidos/service.ts` (el enlace completo vale para mayoristas invitados creados desde la web; los cargados a mano siguen con el enlace de solo etapas).
- Panel: `src/app/admin/pedidos/[id]/page.tsx` (origen) y `src/app/admin/mayoristas/page.tsx` (métricas).
- Base: migración `drizzle/0026_landing_mayorista_directa.sql` (tabla `inquiry_attributions`, con RLS y sin permisos para `anon`/`authenticated`).
- Pruebas: `tests/mayorista-directo.test.ts`.

## Para publicar (requiere instrucción aparte)

1. Aplicar en la base real las migraciones pendientes **en orden**: `0025_gastos_publicidad` (trabajo local previo de otra tanda, todavía sin commit) y `0026_landing_mayorista_directa`. `npm run db:migrate` con `DIRECT_URL` de producción. Hacer backup antes.
2. Variables: ninguna nueva. Requiere `BETTER_AUTH_SECRET` (ya existe): firma los enlaces privados; si se cambia, los enlaces enviados dejan de funcionar (la cookie del navegador sigue sirviendo).
3. Revisar en `/admin/mayoristas` que el catálogo esté **abierto** y que los tramos que se quieren mostrar estén **publicados**; el mínimo de cajas que se muestra sale de ahí.
4. Configurar `WHATSAPP_NUMBER` para el botón de WhatsApp tras el pedido, la consulta y en el seguimiento, y `ADMIN_EMAIL` + correo transaccional (`MAIL_PROVIDER`, `MAIL_API_KEY`, `MAIL_FROM`) para recibir el aviso de cada pedido.
5. Plazo (dueño, 23/12/2026): «8 a 12 días hábiles desde el día que se paga la seña». Reemplaza los «10–14 días» de la landing y la demora que se cargaba en el panel. Vive en `mayorista.delay` (`src/content/politicas.ts`).


## Quinta vuelta (02/12/2026) — catálogo nuevo, carrito y entrega

- Catálogo: productos visibles con tramo **publicado**; los borradores y los «sin cotizar» se ven solo en la vista previa del administrador (`/admin/mayorista-directo`).
- Ficha: «Agregar al carrito» y luego cantidad −/+ en la misma ficha. **No hay «Comprar ya»** (decisión del dueño).
- Checkout: nombre y apellido, teléfono y una de tres entregas, solo por selección: envío a domicilio (localidad opcional; costo que cotiza el admin), retiro (Av. Rivadavia 14600, horario a coordinar), punto de encuentro en CABA (zona opcional). La dirección y el horario se coordinan por WhatsApp. Reemplaza la zona/entrega en mano de la cuarta vuelta.
- Pago: **circuito mayorista de siempre**. Crear el pedido no fija importe ni pide transferencia; la tienda confirma disponibilidad e importe y recién ahí el seguimiento muestra la seña del 10% en pesos, el alias y la carga del comprobante (queda en revisión hasta que el admin confirma). No se implementó pago inmediato para mayoristas.
- Pantalla final: «Enviar pedido por WhatsApp» (si hay número configurado) y enlace al seguimiento.

## Sexta vuelta (02/12/2026)

- «Hacer pedido» (antes «Finalizar compra») queda **deshabilitado** hasta llegar al mínimo de cajas; el texto debajo dice cuántas faltan y ofrece la consulta.
- Celular: **3 fichas por fila** (ficha compacta: sin la referencia en inglés ni el número de ficha; botón «Agregar»).
- Barra inferior del carrito rediseñada: ícono con cantidad, «N de M cajas» con barra de progreso, total en USD y «Ver carrito».
- Botón flotante «Volver al inicio» al bajar por el catálogo (sobre la barra del carrito en celular).
- El pago mayorista no cambió: sin seña ni comprobante al crear el pedido.


## Pestañas viejas sin «¿Ya compraste?» (urgencia del dueño, 12/12/2026)

- **Problema:** una pestaña abierta antes del 06/12 (por ejemplo, en el navegador de Instagram) muestra el formulario viejo. Ese formulario tiene «1. Tus datos», «2. Entrega» y «Confirmar pedido», y no tiene la pregunta «¿Ya compraste?».
- Desde el 06/12 el servidor exigía esa respuesta. Al enviar desde una pestaña vieja respondía «Elegí si es tu primer pedido o si ya pediste anteriormente», y el mayorista no podía pedir.
- **Corrección:** la respuesta es opcional en el servidor (`src/app/api/mayorista-directo/pedido/route.ts`).
  - Sin respuesta, el pedido sigue el circuito anterior: se guarda, avisa al dueño por correo y devuelve el enlace de WhatsApp.
  - Un valor inventado se sigue rechazando.
  - El formulario actual no cambia.
- Prueba: `tests/mayorista-directo-formulario-viejo.test.ts`.
