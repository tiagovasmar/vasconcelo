# Meta: eventos del pedido mayorista

Dos eventos **personalizados** del píxel (se envían con `trackSingleCustom`) para medir quién intenta enviar un pedido mayorista y quién lo envía de verdad. Usan el mismo píxel configurado en `/admin/meta` y el mismo consentimiento de publicidad del sitio: si el visitante rechazó (o tiene GPC/DNT), no se carga el píxel ni se manda nada.

| Evento | Cuándo | `eventID` |
| --- | --- | --- |
| `WholesaleOrderSubmitClick` | Toque en el botón final (con cuenta: «Enviar pedido mayorista»; landing: «Confirmar pedido»), con el formulario ya validado, **antes** de la solicitud. Queda registrado aunque la solicitud falle. | `wholesale-click:<clave de idempotencia del pedido armado>` |
| `WholesaleOrderSubmitted` | Solo cuando el servidor confirma el pedido y devuelve su referencia. | `wholesale-submitted:<referencia>` (recordado en el navegador: una recarga o una respuesta repetida no lo duplican) |

Parámetros (y nada más): `channel` (`cuenta` o `directo`), `num_items` (unidades totales) y `content_ids` (IDs de producto). Nunca nombre, teléfono, entrega, nota, referencia ni comprobante. El evento `Lead` existente se mantiene igual.

- Un doble toque mientras se envía no repite ni el evento ni la solicitud. Si la solicitud falla y la persona vuelve a tocar, el pedido armado es el mismo (misma clave): no se cuenta un segundo clic. Un pedido nuevo sí.
- La vista previa del administrador (`/admin/mayorista-directo`) no carga el píxel ni registra eventos.
- Un error del píxel (bloqueador, script caído) nunca interrumpe el pedido: la medición está envuelta y no lanza.
- Son eventos del navegador: no se reenvían por la API de conversiones. Los bloqueadores de anuncios y quienes rechazan cookies no se cuentan.

## Verificar en «Probar eventos»

1. Administrador de eventos → el conjunto de datos de la tienda → pestaña **Probar eventos**.
2. En «Confirmar los eventos del sitio web», pegar la URL de la tienda publicada (`/mayorista-directo` o `/mayoristas/catalogo`) y tocar **Abrir sitio web**. Se abre una pestaña marcada para pruebas.
3. En esa pestaña, **Aceptar publicidad** en el aviso de cookies.
4. Armar un pedido que cumpla el mínimo y tocar el botón final. En «Probar eventos» tiene que aparecer `WholesaleOrderSubmitClick`; al ver la pantalla «Pedido enviado», `WholesaleOrderSubmitted` y `Lead`. Abrir cada evento para ver `channel`, `num_items` y `content_ids`.
5. Los pedidos de prueba quedan como pedidos reales en el panel: anularlos o marcarlos como prueba después.

Un clic sin envío (por ejemplo, si el servidor rechaza el pedido porque cambió el total) muestra solo `WholesaleOrderSubmitClick`. Ese caso se probó localmente con el píxel simulado.

## Público de personas que intentaron enviar el pedido

Administrador de anuncios → **Públicos** → Crear público → **Público personalizado** → **Sitio web**:

1. Origen: el píxel/conjunto de datos de la tienda.
2. Eventos: elegir `WholesaleOrderSubmitClick` (aparece en la lista una vez que Meta recibió al menos uno). Opcional: «Refinar por» → parámetro `channel` igual a `directo` o `cuenta`.
3. Retención: por ejemplo 30 días (máximo 180).
4. Nombre sugerido: «Mayorista · tocó enviar · 30 d».

### Excluir a quienes ya enviaron (remarketing de pedidos incompletos)

En el mismo público, **Excluir personas** → mismo origen → evento `WholesaleOrderSubmitted`, con una retención **igual o mayor** que la de inclusión (por ejemplo 30 o 60 días). El resultado son las personas que tocaron el botón pero cuyo pedido no se confirmó (falló la solicitud, cambió el total o se fueron).

Alternativa: crear un segundo público solo con `WholesaleOrderSubmitted` y excluirlo a nivel de conjunto de anuncios. Sirve también para excluir a compradores de otras campañas.

Límites: Meta necesita un tamaño mínimo de público para entregar anuncios, y este público será chico al principio. La exclusión funciona por navegador/persona que Meta puede identificar: alguien que tocó en un dispositivo y envió en otro puede quedar incluido.

**La configuración de campañas y públicos queda a revisión del dueño; no se creó ninguna en Meta.**
