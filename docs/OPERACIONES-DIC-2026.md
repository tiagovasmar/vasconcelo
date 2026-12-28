# Despachos por línea, configuración de la tienda, facturación, contabilidad y conciliación de tarjeta (05/12/2026)

Rama `codex/compras-importaciones`. Todo local: sin publicar, sin push, sin servicios fiscales y probado solo con datos ficticios. Migración nueva: `drizzle/0030_operaciones_despachos_facturacion.sql`, que **no se aplicó a Supabase**.

## 1. Despachos por línea
- El despacho se arma eligiendo **productos y cantidades** de cada compra, no la compra entera. Muestra comprado / ya en despachos / pendiente / en este despacho, con «Todo», «Seleccionar todo lo pendiente», «Limpiar» y un resumen antes de guardar.
- Las unidades apartadas para clientes viajan primero y conservan su vínculo.
- La ficha de la compra muestra el **reparto por despacho**, y en preparación se puede corregir la cantidad.
- **Compatibilidad:** los despachos anteriores (compra entera) se leen como líneas con la cantidad total de cada producto. No se reescribe ninguna compra, despacho ni movimiento.

## 2. Configuración de la tienda (`/admin/tienda` → «Contenido de la tienda»)
- Se editan desde el panel:
  - aviso superior;
  - textos, botón e imagen de cada banner (solo imágenes que ya están en el proyecto);
  - productos y colecciones destacados;
  - WhatsApp, horario, nota de retiro, texto de envíos, pago contra entrega, medios de pago y redes;
  - preguntas frecuentes.
- **Vista previa** en celular (390 px) y escritorio (1280 px) antes de publicar. La vista previa es un borrador que solo ve el administrador (cookie `vista_previa_tienda`). También hay «Descartar cambios sin publicar» y «Restaurar valores iniciales».
- Un campo vacío usa el texto actual del sitio, así que publicar sin cambios deja la tienda igual.
- La **dirección de retiro no se edita desde el panel** (sigue saliendo de `PICKUP_ADDRESS`).
- WhatsApp: el número del panel tiene prioridad sobre la variable de entorno y esta sobre el valor fijo del código.
- Validaciones en el servidor: enlaces internos (`/…`) o `https://`, imágenes del manifiesto, productos y colecciones existentes, versión esperada (dos pestañas no se pisan).

## 3. Facturación: cobros y comprobantes
- **Cobros en partes** en cada venta (seña, saldo o pago), con medio, cuenta y fecha.
  - Son idempotentes y nunca superan el total.
  - Se pueden anular dejando el motivo.
  - En USD guardan el importe en dólares y la cotización usada.
- Una venta que viene de un pedido **no** acepta cobros acá: se registran en el pedido, para no contarlos dos veces.
- **Comprobante:**
  - puede ser uno emitido por otro medio (tipo y número tal como figuran) o un **documento interno numerado DI-000001…**, marcado «sin validez fiscal», sin CAE ni numeración fiscal;
  - hay un solo comprobante vigente por venta; para cambiarlo se reemplaza indicando el motivo y queda el historial.
- **Registrar un comprobante nunca crea cobros ni vuelve a sumar el ingreso.**
- No hay integración fiscal (AFIP/ARCA): no se simula ninguna factura válida.
- La **bandeja de comprobantes** (`/admin/facturacion#comprobantes`) filtra por comprobante (sin / externo / interno / anulado) y por cobro (cobrada / parcial / pendiente).

## 4. Contabilidad: cuentas, movimientos, CSV y margen
- Cuentas por defecto:
  - Banco ARS, Efectivo ARS, Cobros con tarjeta ARS y Otros ARS;
  - Efectivo USD y Banco USD;
  - **Tarjeta de crédito (gastos, ARS)**.
- Saldo inicial opcional por cuenta.
- El **libro de movimientos** (`/admin/contabilidad/movimientos`) se arma con los registros que ya existen: ventas, cobros, pagos de pedidos, reintegros, gastos, costos mayoristas pagados y transferencias.
  - Filtros por período, cuenta, moneda, categoría, origen y texto.
  - **Exportar CSV** con los mismos filtros y totales (separador `;`, coma decimal).
- Gasto manual con cuenta y transferencias entre cuentas propias (que no cuentan como ingreso ni egreso). Las transferencias entre monedas piden el importe recibido.
- El resumen muestra:
  - saldos por cuenta y moneda;
  - ingresos y egresos del período (ARS y USD por separado, más un total convertido que dice qué cotización usa y de qué fecha);
  - lo que hay por cobrar y por pagar;
  - el **margen** solo de las ventas con costo completo, con el aviso «Costo pendiente» para las demás (nunca se usa cero).
- **Compatibilidad con los registros anteriores:**
  - las ventas viejas sin plan de cobros siguen contando como cobradas el día de la venta;
  - la cuenta de los gastos viejos se deduce del medio de pago y la moneda (tarjeta → Tarjeta de crédito);
  - los costos e informes existentes no cambian.

## 5. Conciliación de tarjeta por ciclo (`/admin/contabilidad/tarjetas`)
- Cada tarjeta tiene un alias y **solo los últimos 4 dígitos**. Se rechaza un alias con números largos y se ocultan las secuencias de 12 o más dígitos en los conceptos. No se guardan números completos ni códigos de seguridad.
- Por cada ciclo se pueden cargar:
  - capturas o PDF, que van al almacén privado y se avisan si se repiten;
  - un Excel del banco, `.xls` o `.xlsx` (28/12/2026), desde el botón principal o desde «Importar»;
  - filas pegadas o un CSV (hay plantilla).
- **Excel:** se lee en el navegador, sin IA; el archivo no se envía ni queda guardado, solo pasan sus filas al borrador. Busca solo la fila de títulos (fecha, concepto o comercio, importe en pesos y/o dólares, cuota), saltea los totales y avisa cuántos renglones quedaron afuera. También lee los «.xls» que en realidad son una página web. Tope: 5 MB y 500 filas por vez. Código: `src/features/contabilidad/card-excel.ts`; pruebas: `tests/tarjeta-excel.test.ts`.
- La librería es SheetJS 0.20.3, instalada desde su sitio oficial (`cdn.sheetjs.com`): ExcelJS no lee `.xls` y la versión de SheetJS publicada en npm quedó vieja, con fallas de seguridad conocidas.
- Todo pasa por un **borrador editable**. Los importes dudosos (por ejemplo «12.45») quedan vacíos y en rojo: **nunca se completan por aproximación**.
- Antes de duplicar se avisa si hay capturas superpuestas (filas repetidas) o si se reimporta el mismo archivo.
- La comparación «Mis gastos registrados | Cargos de la tarjeta | Estado» sugiere vínculos por moneda, importe (exacto, cuota × N o ±10%), fecha y concepto, siempre con el motivo. Lo ambiguo queda pendiente.
- Importar, confirmar, rechazar, deshacer, marcar como personal o descartar **solo cambian la conciliación**.
- La única acción que crea un gasto es **«Registrar este gasto»**: es idempotente por cargo y lo carga en la cuenta Tarjeta de crédito.
- ~~No hay OCR ni IA~~ — **reemplazado el 10/12/2026:** el dueño eligió la lectura con IA (Claude Haiku 5.5, de Anthropic) y aceptó que los archivos que manda a leer salgan hacia ese proveedor. Ver la sección 5 bis. La carga a mano y el CSV siguen igual.

## 5 bis. Lectura con IA del resumen (10/12/2026, publicada en `bfd3af7`)
- **Pedido del dueño:** subir capturas, PDF o cualquier comprobante del resumen y que la IA arme los asientos con lo que pagó; después él tilda cuáles son gastos del negocio y cuáles figuran en los costos.
- **Proveedor:** Claude Haiku 5.5 (`claude-haiku-5-5`), de Anthropic. Lo eligió el dueño el 10/12/2026 frente a Opus 5.5 por costo (USD 0,10 / 0,50 por millón de tokens de entrada / salida con avisos de hasta 100 mil tokens). Lee imágenes PNG/JPG/WEBP, PDF y CSV/texto con el SDK oficial (`@anthropic-ai/sdk`) y salida estructurada.
- **Clave:** solo como variable de entorno `ANTHROPIC_API_KEY` en Netlify. El código no la guarda ni la muestra. Sin clave, el botón «Leer con IA» queda desactivado con el aviso y todo lo demás funciona como antes.
- **Qué sale de la tienda:** solo el archivo sobre el que el dueño aprieta «Leer con IA» (o «Volver a leer», que pide confirmación). Nada se envía solo. Un archivo ya leído no se reenvía.
- **Lectura = propuestas.** Cada lectura (`card_ai_readings`) guarda modelo, tokens, notas y los totales impresos que vio. Sus filas (`card_ai_proposals`) son propuestas: no son cargos ni gastos y no tocan la conciliación, la caja, los costos ni los saldos.
  - Lo ilegible queda vacío y con «Dudosa: completá vos». Los importes se reciben como texto decimal y cualquier forma rara se rechaza: **nunca se aproxima**.
  - Las secuencias de 12 o más dígitos se tapan («[número omitido]»): no se guardan números de tarjeta.
  - Si el total impreso que leyó la IA no coincide con la suma de sus propuestas, se avisa (puede faltar una página).
  - Si ya hay un cargo igual en el ciclo, la propuesta se marca y no se confirma sin tildar «es otro cargo real» (o se descarta).
  - Si ya hay un gasto registrado con el mismo importe y fecha cercana (±3 días), se avisa para no cargarlo dos veces.
- **Lo que tilda el dueño en cada propuesta** (puede corregir fecha, concepto, comercio, cuota, importe, moneda y tipo antes):
  - **«¿Gasto del negocio?» No** → el cargo queda en el ciclo como personal. No es gasto ni costo.
  - **Sí, sin «Figura en los costos»** → el cargo queda como del negocio sin crear un gasto. Sirve, por ejemplo, para algo ya cargado en Compras o en otro gasto: se vincula en la comparación.
  - **Sí + «Figura en los costos»** (con categoría; en dólares, además los pesos que representa) → se crea el gasto con el **mismo circuito idempotente de «Registrar este gasto»**. Confirmar dos veces no crea otro gasto.
  - **Descartar** → la propuesta queda como historia y no se registra nada.
- **Corregir algo ya confirmado:** se hace con las herramientas de siempre de la comparación (marcar personal, descartar la fila, deshacer el vínculo). Como antes, el gasto creado queda en Contabilidad hasta que se anule allí.
- **Límites reales:**
  - Una lectura tiene un tope de 24 s, por el límite de las funciones de Netlify. Un PDF largo conviene subirlo en partes (una captura por página).
  - La IA puede equivocarse: por eso todo pasa por la bandeja.
  - **No se probó contra el proveedor real:** no hay clave en el entorno de desarrollo. Las pruebas y la vista local usan un lector simulado.
- **Vista local:** `PREVIEW_TARJETAS_IA=1` agrega una tarjeta ficticia con una captura ya leída por el lector SIMULADO (`LECTOR_IA_SIMULADO=1`, que no funciona en Netlify ni en producción). La vista previa anula `ANTHROPIC_API_KEY`, así que nunca llama al proveedor.
- **Migración `0036_conciliacion_ia`:** aditiva (dos tablas nuevas con RLS y sin permisos para `anon`/`authenticated`). **Aplicada en Supabase el 10/12/2026.**
- **Pruebas:** `tests/conciliacion-ia.test.ts` (14), con el proveedor simulado. Capturas en `docs/capturas/conciliacion-ia/`.

## 5 ter. Subida de capturas y PDF de la conciliación (21/12/2026, corrección)

- **Qué pasaba («no se pudo subir» en todos los archivos):** el id de cada archivo era solo la huella del contenido (`AR-<sha>`), igual para todos los ciclos. Al subir a un ciclo nuevo capturas que ya estaban en otro ciclo:
  1. el archivo se guardaba en el almacén (la clave sí incluye el ciclo), pero la fila chocaba con el id del otro ciclo y `onConflictDoNothing` la descartaba en silencio: la carga decía «guardada» y el archivo no aparecía;
  2. en cada reintento, Supabase respondía 400 «Duplicate» porque el objeto ya existía (`x-upsert: false`); ese error del almacenamiento no se atrapaba, el servidor devolvía una página de error sin JSON y el panel mostraba el genérico «no se pudo subir».
  Confirmado en los registros de Storage del 21/12/2026 (10:16 objetos creados; desde 10:21 todos los reintentos con 400) y en la base: el ciclo `CI-4610B8C725` tenía 8 objetos en el almacén y 1 sola fila.
- **Corrección (sin migración):** el id incluye el ciclo; un objeto ya existente con la misma clave (derivada del contenido) se reutiliza; si la fila no se insertó, se busca la existente y se devuelve la misma (`duplicate: true`), así reintentar nunca duplica archivo ni fila. La ruta atrapa los errores del almacenamiento y cualquier error inesperado y siempre responde JSON con la causa (y la registra en el log de la función).
- **Formatos:** el servidor reconoce el tipo real por los primeros bytes (JPG/JPEG, PNG, WEBP, PDF; CSV/texto como antes), así acepta archivos de WhatsApp con `image/jpg`, `application/octet-stream` o sin extensión. HEIC/AVIF y GIF se rechazan explicando qué hacer. Límites: 5 MB por imagen (límite de lectura de Claude) y 5,5 MB por PDF (Netlify corta los pedidos de 6 MB). En el navegador, las imágenes de más de 4,5 MB se achican solas a JPEG antes de subir.
- **Pantalla:** zona para elegir varias, arrastrar o pegar con Ctrl+V; 3 subidas en paralelo; barra de progreso total y por archivo; vista previa de cada imagen; mensaje con la causa real (también para cortes de conexión, sesión vencida, tamaño o demora del servidor); «Reintentar» por archivo y «Reintentar las fallidas».
- **Los archivos del ciclo `CI-4610B8C725` que quedaron sin fila** se recuperan solos al volver a subirlos: se reutiliza el objeto que ya está en el almacén.
- **Pruebas:** `tests/tarjeta-subida.test.ts` (7): misma captura en dos ciclos, reintentos y cargas simultáneas sin duplicar, respuesta «Duplicate» de Supabase, formatos de WhatsApp, mensajes de rechazo y llegada de los mismos bytes al lector de IA. Vista local con IA real (`vista-tarjetas-ia-real-3320`, archivos ficticios): carga individual, siete archivos seguidos, reintento tras un corte simulado y «Leer todos con IA» con Claude Haiku 5.5 (6 de 6 leídos; los movimientos repetidos entre capturas quedaron como «Duplicado a confirmar»).

## 5 quater. Eliminar un ciclo de tarjeta (21/12/2026)

- Botón «Eliminar ciclo» en la lista de tarjetas y al pie de cada ciclo. Primero muestra qué se borra y qué queda; recién después pide «Sí, eliminar ciclo».
- **Se borra:** el ciclo, sus archivos (también del almacén privado), las lecturas y propuestas de IA, las filas importadas y sus vínculos. La tarjeta y los otros ciclos no se tocan.
- **Gastos de Contabilidad creados desde el ciclo:**
  - los que siguen en el balance **quedan** en Contabilidad, sin anularse (se avisa cuáles);
  - los que ya se habían **quitado del balance** desde el ciclo se borran con él. La marca que los excluía vive en el ciclo y sin ella volverían a sumar. El balance no cambia.
- Si un gasto quitado está usado en una compra o vinculado en otro ciclo, no se borra nada y se explica qué revisar.
- Es una sola transacción; reintentar sobre un ciclo ya borrado no da error. Los archivos se borran del almacén después de confirmar en la base.
- **Pruebas:** `tests/tarjeta-eliminar-ciclo.test.ts` (3), que comprueban el balance y los resultados idénticos antes y después. Vista local (`vista-tarjetas-3321`): ciclo ficticio con 3 propuestas confirmadas, eliminado, y los 3 gastos siguen en Movimientos.

## Migración 0030
- Es solo aditiva: tablas de líneas de despacho, contenido de tienda (`admin_settings`), cobros, comprobantes, planes de cobro, cuentas, detalles de gastos, transferencias, tarjetas, ciclos, archivos, importaciones, cargos y vínculos.
- Al final crea las cuentas por defecto con `ON CONFLICT DO NOTHING`, habilita RLS y quita permisos a `anon`/`authenticated`.
- No modifica ni borra filas existentes.

## Pruebas
- `tests/operaciones-facturacion-tarjetas.test.ts` (6) cubre:
  - seña + saldo, sobrecobro, comprobante sin efecto en ingresos y reemplazo con motivo;
  - venta vieja cobrada;
  - transferencia sin efecto en ingresos/egresos y CSV;
  - conciliación sin efecto contable y «Registrar este gasto» idempotente;
  - importes dudosos y enlaces inseguros.
- Despachos por línea: en `tests/importaciones.test.ts`.
- Recorrido completo contra la vista ficticia compilada (3161): 33/33.
- Capturas antes/después en `docs/capturas/tanda-admin-dic/comparaciones/`.

## Marcar varios gastos de la tarjeta a la vez (28/12/2026)

En «Comparar con gastos registrados», al tildar líneas la barra de abajo ofrece **Marcar como: Mercadería, Impuestos o Envío**.

- Las líneas sin registrar se registran como gastos del negocio pagados con tarjeta, con el importe y la fecha del cargo. Los dólares se pasan a pesos con la cotización de la tienda. Repetirlo no duplica.
- Las ya registradas desde el cargo se pueden tildar de nuevo para cambiarles la categoría: cambia el mismo gasto.
- Es todo o nada. No se aplica a pagos, devoluciones, líneas personales o descartadas, ni a un gasto asignado a una compra.
- Si una línea tiene un gasto parecido ya registrado, primero hay que confirmarlo o rechazarlo.
- La suma se muestra separada por moneda, y «Vincular» aparece solo con líneas sueltas de una misma moneda.
- Código: `classifyCharges` en `src/features/contabilidad/tarjetas.ts`. Pruebas: `tests/tarjeta-clasificar.test.ts`.
