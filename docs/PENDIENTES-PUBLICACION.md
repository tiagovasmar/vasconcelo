# Pendientes concretos para publicar

## Saldo editable con advertencia · 30/11/2026

- El dueño aclaró que el registro anterior no representaba la moneda real del cobro y pidió permitir saldo superior a la seña. La moneda de un registro histórico puede corregirse mediante operación auditada, conservando fecha, referencia y equivalente contable; no se crea un segundo pago.
- La pérdida admite saldos en ambas monedas sin bloquear entradas. Si superan lo cobrado o usan otra moneda, muestra advertencia y confirmación. Se separa crédito respaldado por pagos y crédito comercial adicional; solo el primero libera pagos del pedido original. Ninguno aumenta los ingresos de caja.
- Anular una pérdida exige saldo suficiente para la suma de todas sus entradas por moneda y revierte también el crédito adicional. Se conserva trazabilidad de cada parte y de su aplicación.
- Sin migraciones. Respaldo previo a la corrección de datos en `backups/tienda-20261130-025722`; verificación de tipos/estilo y 21 pruebas de crédito y cobros USD. Esta actualización reemplaza la restricción de moneda y máximo descrita en las entradas históricas siguientes.

## Corrección de saldos y perfiles · 30/11/2026

- Pérdidas: muestra cobros disponibles por moneda, precarga la seña completa, bloquea monedas sin fondos y admite vacío como cero. Una seña en ARS se conserva en ARS aunque el pedido esté cotizado en USD; los errores detallan la moneda y el máximo disponible. No se convierten cobros ni se crean ingresos implícitos.
- Recuperación de clientes mayoristas excluye pedidos eliminados y rechaza selecciones obsoletas en el servidor. El historial de un perfil conserva la referencia de un pedido eliminado, pero no lo cuenta como pendiente ni muestra saldo exigible.
- Unificación explícita con auditoría: reúne todas las asociaciones bajo un perfil principal sin alterar importes, conserva el anterior como alias, permite seguir reconociendo sus contactos y redirige sus enlaces. No requiere migración.
- Verificado: tipos/estilo, 42 pruebas de cuentas y vinculación de ventas, y recorrido en navegador de pérdida con seña en pesos de un pedido en USD. Respaldo previo a la corrección real en `backups/tienda-20261130-024557`; sin cambios a dinero o estado de pedidos reales.

## Lote autorizado para producción · 30/11/2026

- El dueño autorizó publicar todo el lote pendiente: promociones/cupones, ampliaciones y pagos múltiples de mayoristas, administrador con ocho secciones, ventas dentro de Contabilidad, Facturación separada, perfiles de clientes, recuperación de mayoristas antiguos, pérdidas y saldo a favor, y conexión de Meta Ads.
- Respaldo completo de Supabase creado y verificado antes de migrar: `backups/tienda-20261130-021238`, datos de 47 tablas y 34 fotos. Se conservan los 19 registros de ventas, 6 pagos y 10 pedidos existentes. No se marcó ningún pedido real como perdido ni se crearon clientes históricos automáticamente.
- Migraciones `0019` a `0024` aplicadas en producción. `0024_proteger_tablas_admin` activa protección de filas y revoca acceso público/anon/authenticated sobre las nueve tablas nuevas; verificación de producción correcta. La aplicación sigue accediendo desde el servidor.
- Meta Ads permanece desactivado hasta configurar el ID real y las promociones existentes se conservan. No se copiaron datos de prueba a producción.
- Revisión de tipos, estilo y catálogo sin errores. Pasaron 37 pruebas dirigidas de las funciones nuevas, seguridad y respaldo. La suite general contiene expectativas antiguas del catálogo chino/japonés y de la comparación con SQLite; se detectaron fallos en esas pruebas y se interrumpió esa corrida sin declararla aprobada. Los archivos de catálogo y esas pruebas no forman parte de los cambios del lote.
- Recorridos con compilación de producción verificados: cupón y consumo del cupo, pérdida completa y aplicación de seña al pedido nuevo, creación/recuperación de perfiles, ventas desde Contabilidad, navegación móvil, ampliación y pagos múltiples, consentimiento y eventos de Meta con SDK simulado. Corregido el aviso de guardado de Meta para que sobreviva a la actualización del panel.
- Las secciones fechadas debajo son el historial de implementación local; su indicación «sin publicar» describe el estado de ese momento, anterior a esta autorización y lote.

## Distribución del administrador · 30/11/2026 · Local

- Menú principal: Inicio, Productos, Mayorista, Contabilidad, Configuración, Clientes, Facturación y Promociones. Descripción y opciones de cada sección; accesos con detalle desde Inicio.
- Promociones tiene acceso principal independiente de Configuración y accesos internos a cupones/descuentos, caja + sobres y condiciones. Editor completo con canales, porcentaje/importe fijo ARS/USD, mínimos, selección de productos/combinaciones, fechas argentinas, límite global de usos, acumulación y activación. Editar/pausar/archivar conserva pedidos anteriores. La lista muestra mínimos y condiciones, además de estado, vigencia y usos. No se activó ninguna campaña real.
- Productos reúne catálogo, compras/importaciones, despachos, proveedores, reposición e historial. Mayorista reúne pedidos, alta manual, accesos y precios. Clientes tiene acceso principal propio.
- `/admin/contabilidad` ahora es una pantalla propia: filtros de mes/fechas, resumen, pérdidas, costos por producto y registro de gastos pagados o pendientes. Por corrección del dueño, Contabilidad también reúne «Registrar ventas» (`/admin/ventas`): formulario ARS/USD, selección de cliente, listado y entregas agendadas. Facturación tiene ruta propia (`/admin/facturacion`) con resumen, cobros, señas y pendientes, sin formulario de venta. Los cálculos y registros existentes se conservan.
- Navegación reconoce rutas anidadas, consultas por tipo y movimientos de stock. Pendiente de publicación junto con el resto del lote; sin migraciones ni cambios en Supabase.

## Clientes, paquetes perdidos y saldo a favor · 29/11/2026 · Local

- Perfiles en `/admin/clientes`: datos de contacto editables, compras, ventas, pedidos pendientes, pagos históricos y saldos separados en USD y ARS. Búsqueda y selección desde ventas, pedidos mayoristas y ventas destinadas a clientes en importaciones. Las coincidencias usan teléfono o correo; nunca se fusionan personas solo por su nombre.
- Selector explícito «Seleccionar perfil existente / Crear perfil nuevo». Recuperación de pedidos mayoristas antiguos sin cliente desde `/admin/clientes`: revisión y selección de hasta 50 pedidos por lote, asociación por teléfono o perfil de su venta vinculada, errores individuales y reintentos sin duplicados. Sin datos suficientes, acceso al pedido para completar o elegir el cliente. Conserva cobros y acuerdos; no requiere otra migración.
- Registrar pérdidas totales o parciales en el detalle mayorista, con fecha, unidades, motivo, referencia y costo real irrecuperable. Se conserva el pedido, sus pagos, costos e historial; las unidades perdidas no vuelven al stock ni quedan disponibles para entrega.
- La seña puede convertirse en saldo del cliente en su moneda original y aplicarse a otro pedido con seguimiento. Esa aplicación cancela parte del saldo pendiente, sin generar un segundo ingreso. No se procesó automáticamente ningún pedido real.
- Facturación distingue cobros reales, importes pendientes y pérdidas. El costo perdido afecta el resultado del mes de la pérdida; los acuerdos perdidos dejan de contar como venta esperada. Una seña recibida sigue en el historial de caja aunque se convierta en crédito.
- Correcciones con historial: anular una aplicación devuelve el crédito; anular la pérdida revierte el crédito emitido y restaura el acuerdo. Se bloquea la reversión si no queda saldo suficiente, evitando un saldo negativo.
- Migraciones `0022_clientes_perdidas_saldos` y `0023_asociacion_clientes_ventas` aplicadas únicamente en la base local y bases descartables. La segunda permite asociar perfiles a ventas existentes y conserva la protección de importes e historial. Sin cambios en Supabase ni publicación. Guía: [CLIENTES-PERDIDAS-SALDOS.md](CLIENTES-PERDIDAS-SALDOS.md).
- Verificado: pérdidas completas y parciales, cambio de mes, distintas cotizaciones, reintentos y concurrencia, anulación, respaldo/restauración y caja sin duplicados. Recorrido en navegador de pérdida, aplicación al pedido nuevo, perfil, venta minorista asociada y edición de datos.

## Meta Ads · 29/11/2026 · Implementado en local, desactivado

- Configuración en `/admin/meta`: ID numérico y activación, estado de API y últimas conversiones. Usuario todavía no tiene ID; sin valores ficticios en la base local ni tokens públicos.
- Píxel condicionado a consentimiento, excluyendo panel, cuentas y referencias privadas. Eventos de visitas, búsquedas, fichas, agregados efectivos al carrito, inicio del pedido, consultas y contacto público por WhatsApp.
- Purchase desde el servidor para cobro completo o venta vinculada a una consulta atribuida, sin contar señas/reservas como compras. Cola durable con moneda/importe reales, deduplicación, reintento manual y revisión de consentimiento, fecha, cancelación y cobros antes del envío.
- `META_CONVERSIONS_ACCESS_TOKEN` privado y código temporal `META_TEST_EVENT_CODE` opcional. Datos personales de contacto y financieros excluidos de los envíos. Sin cuenta real ni token aún no se comprobó recepción en Meta.
- Migración `0021_meta_ads_conversiones` aplicada solo al PostgreSQL local y descartables de pruebas; preparada para publicación junto con código. No hubo cambios en Supabase ni despliegue.
- Guía y alcance: [META-ADS.md](META-ADS.md). Pruebas de reglas, cobros y respaldos; recorrido en navegador con SDK simulado, consentimiento y eventos correctos. Pendiente conectar ID real y, para ventas posteriores al chat, token de conversiones.

## Administrador · Centro de operaciones · 29/11/2026 · Local

- Implementada la variante elegida del prototipo: cabecera propia, navegación lateral con iconos y cinco secciones principales; mayoristas accesible dentro de Operaciones, sin perder enlaces existentes.
- Inicio con tarjetas de pendientes reales y accesos a comprobantes, entregas, recepciones, solicitudes mayoristas y avisos; resumen contable del mes conserva los cálculos existentes.
- En móvil la navegación se adapta al ancho disponible. La cabecera, pie y carrito de la tienda se muestran en las páginas públicas; el administrador usa su propia estructura.
- Vista local en `http://localhost:3000/admin`, PostgreSQL persistente de desarrollo en `127.0.0.1:54400/vasconcelo_dev`, migraciones locales hasta `0020`. Acceso de prueba `admin-dev@example.com`, contraseña conservada en `.local/dev-admin.txt`. No se publicó ni se modificaron datos de Supabase.
- Verificado: compilación de producción y recorrido en navegador con cinco secciones, navegación móvil a Productos y mayoristas, ancho de 390 px sin desbordamiento, ampliación y dos pagos separados. Revisión local autenticada sin errores de JavaScript; tipos y estilo correctos.

## Ampliaciones y pagos parciales de mayoristas · 29/11/2026 · Local

- Agregar varios productos a un pedido mayorista hasta la salida del primer paquete hacia Argentina. Se guardan fecha real, motivo, precios unitarios y total agregado; se conservan líneas originales, cotización inicial y pagos anteriores. El importe acordado y saldo aumentan; si no había importe acordado, siguen pendientes de confirmación.
- Bloqueo por cancelación, archivo, venta vinculada, entrega, etapa actual, historial de salida y paquetes reales. Volver a una etapa anterior no permite ampliar un pedido que ya salió.
- Producto, envío y aduana admiten varios pagos con fecha real y referencia por paquete o tramo. Se suman solo los vigentes; las anulaciones conservan importe, motivo y autor. Reintentos idempotentes y versiones para evitar duplicados o sobrescribir cambios concurrentes.
- Historial unificado de acciones, ampliaciones, guías y pagos de costos. Detalle de ampliaciones en el panel; seguimiento del cliente muestra productos y eventos públicos, sin costos ni motivos internos.
- Migración `0020_ampliaciones_mayoristas` preparada. Pendiente de publicación junto con el código; no aplicar en Supabase sin la autorización del lote. Se mantiene sin publicar el lote anterior de cupones.
- Verificado en PostgreSQL descartable: ampliaciones con seña previa y cobro del saldo, reintentos concurrentes, versiones, cancelación/archivo y paquetes de ambos sistemas de envíos; pagos parciales y anulaciones; respaldo/restauración y compatibilidad con consultas y promociones. Recorrido en navegador con compilación de producción: búsqueda, ampliación, historial y dos pagos de envío. La conversión a venta agrupa productos repetidos conservando el total neto al centavo.

## Actualización puntual de catálogo · 27/11/2026 · Publicada en Supabase

- Destiny Rivals chino Slim: se reutilizó `zh-gongzhu-rongguang-slim-caja` (Chasing Glory Together, CSV10C), sin crear duplicados. Nombre visible «Destiny Rivals chino · Caja Slim de 15 sobres», descripción, foto del sobre, USD 55 minorista y USD 42 mayorista. Sin stock disponible, se ofrece por encargo.
- Cambios exclusivos de este producto en Supabase, con respaldo previo en `.local/backups/catalogo-destiny-slim/`. Ficha pública y foto verificadas con respuesta 200 y nombre actualizado. No se desplegó código ni se aplicaron migraciones; cupones y promociones continúan solo en local.

## Cupones y promociones · 26/11/2026 · Implementado en local, pendiente de publicar

- **Cupones, descuentos y promociones:** permitir crearlos y administrarlos desde el panel. Contemplar códigos de cupón, descuentos por porcentaje o monto fijo y promociones por producto o combinación de productos.
- Para cada beneficio, contemplar vigencia, compra mínima, productos incluidos, límite de usos y posibilidad de combinarlo con otros descuentos. Separar su aplicación minorista y mayorista.
- Reflejar el descuento aplicado en el pedido, la venta y la facturación, conservando el precio original y el importe final. Evitar aplicar dos veces el mismo beneficio.
- Implementación autorizada el 26/11/2026 **sin publicar**. Panel en `/admin/promociones`: crear, editar, pausar y archivar; promociones automáticas sin código o cupones, porcentaje o importe fijo ARS/USD, fechas en hora argentina, mínimos y combinación de productos, canales separados y acumulación optativa.
- Carrito minorista y cotización mayorista calculados por el servidor. Se conserva el descuento por línea y el detalle de beneficios del pedido; la conversión a venta precarga ese importe y no vuelve a aplicar la promoción. La facturación usa el total final de la venta o el importe acordado del mayorista.
- El límite es global: un uso por pedido **generado con beneficio**. Los reintentos no duplican usos y cancelar/archivar un pedido no devuelve usos. Un cupón desplazado por un beneficio mejor no consume uso.
- Migración `0019_cupones_promociones` preparada y aplicada **solo en la base local y bases descartables de prueba**. Incluirla antes de publicar el código; **no se aplicó en Supabase**. Los respaldos incluyen campañas y usos, con compatibilidad para respaldos anteriores.
- No hay promociones reales nuevas activadas ni precios o porcentajes fijados. No se hizo push ni despliegue; esperar autorización expresa para publicar.
- Verificado: cálculos, vencimientos, mínimos, canales, acumulación, cupos concurrentes, reintentos, conversión a venta y respaldo/restauración en PostgreSQL descartable; recorrido completo del panel al pedido en navegador con compilación de producción aislada; revisión de tipos y estilo correctas.

## Actualización autorizada para publicar · 25/11/2026

- Agregar «Eliminar de la lista» y «Restaurar» en pedidos mayoristas y órdenes de compra, tanto en listas como en el detalle.
- Mostrar una vista de Eliminados con confirmación previa. La eliminación es recuperable: quita el pedido del resumen de importes acordados y del gráfico, sin borrar pagos, ventas, costos o movimientos de stock. Los ingresos reales siguen en el historial de cobros.
- Migraciones `0017_eliminar_registros_admin` y `0018_pagos_pedidos_usd` aplicadas en Supabase, después de un respaldo verificado del 25/11/2026.
- Registrar señas y saldos mayoristas directamente en USD con centavos. Conservar la moneda e importe originales, usar el equivalente histórico acordado para el saldo y mostrar el ingreso original en Facturación.
- Autorización del dueño el 25/11/2026: subir todos los cambios pendientes directamente a la página. Pruebas de pedidos, pagos, restauración, facturación y respaldo verificadas; compilación de producción correcta.
- Aura Seeker (USD 108/140), seña mayorista del 10%, correcciones de cobros y facturación por fecha de cobro **ya están publicados** en `b7f7908`; no son pendientes.

El resto de este documento conserva la lista histórica de preparación inicial y debe revisarse antes de usarla como estado actual.

La **aplicación local está terminada**. Para vender públicamente falta lo de esta lista. `npm run release:check` la verifica automáticamente (hoy sale con 13 bloqueantes, que es lo esperado en la demo).

## A. Lo que debe aportar el dueño
1. **Logo definitivo y `isDemo: false`**. El nombre comercial **Vasconcelo** quedó confirmado el 13/10/2026 (`src/content/store.ts`, `name`); sigue pendiente el logo (hoy es solo texto) y los datos legales (razón social, CUIT, domicilio), sin inventar dominio, redes ni teléfono.
2. **Número de WhatsApp** de la tienda → `WHATSAPP_NUMBER` (o `store.whatsappNumber`). Sin él no se abre ningún chat.
3. **Catálogo real**: productos (SKU, título, idioma, región, formato), precios en ARS, stock inicial y límite por pedido → `src/content/products/index.ts`. Retirar los 8 productos de demostración y las 2 expansiones ficticias («Set de ejemplo» y «Set parcial de ejemplo»).
4. **Fotos reales** de cada producto (3 por SKU: frente, ángulo, detalle; 4:5, ≥ 1200×1500) y las **6 imágenes del inicio**, con permiso de uso registrado (`origin` y `license`). Lista exacta con nombres y tamaños: [ASSETS-PENDIENTES.md](ASSETS-PENDIENTES.md).
5. **Cartas de cada expansión** (si se quieren mostrar): lista verificada con imágenes y fuente. Si no hay lista verificada se deja como «no disponible» (es honesto y la ficha igual se ve terminada).
6. **Probabilidades y garantías**: cargar **solo** con fuente (oficial) o con muestra y método (observada). Si no hay evidencia, se deja «Dato no disponible». Verificar o eliminar la garantía «sin verificar» de ejemplo.
7. **Datos del comercio** para los textos legales → `src/content/legal.ts`: razón social/titular, CUIT/CUIL, domicilio legal, correo de contacto, ley aplicable y jurisdicción, política de cambios/devoluciones/garantías, plazos de conservación de datos. **Revisar Privacidad y Condiciones con asesoramiento legal** y recién entonces `isDraft: false`.
8. **Medios de pago** que realmente acepta (hoy solo «a coordinar por WhatsApp») → `src/content/checkout-options.ts`.
9. **Condiciones de entrega** reales para Andreani, moto (zonas) y retiro (direcciones y horarios de Ramos Mejía y Haedo) para responder por WhatsApp; el sitio no publica direcciones.
10. **Quién actualiza el stock** y cuándo, después de cada venta (es manual).

## B. Lo que hay que contratar/configurar (no se hizo)
11. **Hosting** con Node ≥ 22, disco persistente y HTTPS, y **dominio**. Ver [DESPLIEGUE.md](DESPLIEGUE.md).
12. **Correo transaccional** (proveedor + dominio verificado con SPF/DKIM) e **implementarlo en `src/server/mail.ts`**. Sin esto, las cuentas no pueden confirmar su correo ni recuperar el acceso en producción (el transporte local está deshabilitado a propósito). Alternativa: no habilitar el registro hasta tenerlo.
13. **Variables de entorno** de producción: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (https), `DATABASE_PATH`, `WHATSAPP_NUMBER`.
14. **Backups**: programar `npm run db:backup`, guardar copias fuera del servidor y **probar una restauración** antes de publicar.

## C. Verificaciones antes de abrir al público
15. `npm run release:check` **sin bloqueantes**, con las variables de producción cargadas.
16. `npm run verify` y `npm run test:e2e` en verde sobre el código final.
17. **Prueba manual con lector de pantalla** (las pruebas automáticas de accesibilidad no la reemplazan) y revisión en un celular real.
18. **Medir rendimiento de nuevo** con las imágenes finales (`node scripts/rendimiento.mjs`): las mediciones actuales se hicieron con arte vectorial de reserva.
19. Revisar encabezados de seguridad en el proxy (HSTS, CSP), monitoreo básico y el plan de respuesta ante incidentes.
20. **Aprobación explícita del dueño** para publicar.

## D. Limitaciones conocidas (decisiones de alcance, no errores)
- Un solo servidor (SQLite; límites de uso en la base). Escalar requiere migrar a una base compartida.
- No hay panel de administración ni cobros en línea ni integración automática con transportistas (fuera de alcance).
- No se puede cambiar el correo de una cuenta ni darla de baja desde la web.
- Las cartas de una ficha se paginan en el navegador: para sets de cientos de cartas conviene paginar desde el servidor.
- El límite de 1.800 caracteres del enlace de WhatsApp es conservador y no está medido en todos los clientes.

## D. Lote de colecciones (agregado)
21. **Precios y stock de los 16 SKU** en `datos/precios-y-stock.csv` → `npm run precios:importar -- --write` (hoy todos «a confirmar»).
22. **Permiso de uso de las 1198 imágenes de referencia** (24 de producto + 1174 de cartas) o fotos propias.
23. **Galerías parciales**: Storm Emeralda (faltan 071, 073, 075) y 30th CELEBRATION (faltan 104–135 y 151): completar cuando la fuente oficial las incluya.
24. **Tasas de aparición**: ninguna cargada; solo con fuente oficial u observación documentada.
