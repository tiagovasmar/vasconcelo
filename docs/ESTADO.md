# Estado del proyecto

## 02/01/2027 (2) · Vistas previas al compartir enlaces

- Ver [VISTAS-PREVIAS.md](VISTAS-PREVIAS.md). El dueño autorizó publicarlas («Sí, publicalas»). Sin migración. tsc y eslint limpios, 19 pruebas de imágenes y 1 e2e sobre la compilación de producción con el catálogo real. No se repitió la suite completa. Falta verlo en WhatsApp con el sitio publicado y armar una foto del panel en Cloudflare real.

## 02/01/2027 · Pedidos mayoristas sin aprobar en la lista

- Pedido del dueño, que autorizó publicarlo («Sí, publicalo»). Van arriba de los activos, en una fila compacta rojiza, y se aprueban o rechazan desde ahí. Reglas en la última sección de [PEDIDOS.md](PEDIDOS.md). Sin migración.
- tsc y eslint de los archivos tocados limpios; 12 e2e de `pedidos.spec` (1 omitida de antes). Vitest: 133 archivos; 6 fallaron al correr todo junto con la compilación (los errores vistos eran vencimientos de 30 s) y pasaron al repetirlos aparte. Restaurar una solicitud eliminada no tiene prueba propia.

## 01/01/2027 · Registrar venta: se mezcla sin elegir el origen

- Pedido del dueño («pone para q se pueda mezclar»). Se sacó el selector; reglas en [VENTAS-Y-STOCK.md](VENTAS-Y-STOCK.md). Solo cambia el formulario, sin migración.

## 31/12/2026 (3) · Samurai en pedidos y cierre, y venta con stock y en camino

- Publicación autorizada por el dueño («publicalo cuando termine todo»). Sin migración.
- **Samurai:** el pedido mayorista, el cierre de la compra, Contabilidad y la tarjeta del despacho suman la factura y el envío a Argentina con una sola regla (`src/features/costos/samurai-legs.ts`). Ver [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md).
- **Registrar venta:** una misma venta puede juntar productos del stock y en camino. Ver [VENTAS-Y-STOCK.md](VENTAS-Y-STOCK.md).
- Vitest completo: 1.228 pruebas en 132 archivos, sin fallas. tsc y eslint limpios. 21 e2e del panel (`admin.spec`, `venta-en-camino-admin`) sobre la compilación de producción; el resto de las e2e no se corrió. Venta mixta probada en el navegador a 390 px con datos ficticios.
- Límite conocido: si parte de un renglón de Samurai viaja por Miami con envío por kilo y además paga envío a Argentina, y otra parte va directa sin importe, el faltante puede darse por cubierto. No hay compras así.

## 31/12/2026 (2) · Costos: Samurai aparte, y link de compra en Armar lista

- Reglas en las dos últimas secciones de [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md). Sin migración.
- Se guardaron junto con los cambios de Codex en la misma pantalla (márgenes peligrosos, piso y descuento máximo, stock inmovilizado, por colección, histórico, liquidación y aviso de pérdida en el Inicio), que estaban sin commit.
- El envío a Argentina de Samurai que falta pagar se estima a USD 38 por kilo (editable en la pantalla); al cargar el despacho queda el exacto.
- Vitest completo: 132 archivos. Con tres tandas a la vez, 39 pruebas de 12 archivos vencieron por tiempo; repetidas con menos carga pasaron todas. tsc y eslint limpios. Pantallas revisadas con datos ficticios a 1366 y 375 px. No se corrieron las e2e ni se vio con las compras reales.
- El dueño autorizó publicar (31/12/2026, «publica todo»).
- Corregido después: el pedido mayorista y el cierre de la compra suman la factura de Samurai y el envío a Argentina. El 31/12/2026 las compras de Samurai estaban todas en borrador, así que no había cierres con el costo bajo.

## 31/12/2026 · Armar lista por idioma, con foto y proveedor (sin publicar)

- Lo empezó Codex y se terminó acá. Reglas en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md). Sin migración.
- Probado: tsc y eslint de los archivos tocados limpios; vitest `shopping-guide` (4), `compras-listas-asignaciones`, `cubrir-con-stock-mayorista` y `stock-en-mayorista` pasan. Pantalla revisada con datos ficticios a 1366 y 375 px, sin desborde ni fotos rotas. No se corrieron la batería completa, las e2e ni la compilación de producción.
- Después el dueño pidió verla «más tipo Excel»: las dos partes pasaron a planilla.
- **Orden de los pedidos mayoristas activos** (lo empezó Codex): ver la última sección de [PEDIDOS.md](PEDIDOS.md). Vitest `grupos-activos` y `estado-mayorista` pasan; pantalla revisada con pedidos ficticios sin pedir, sin despachar, entregado con saldo y finalizado. Los demás grupos se probaron solo con las pruebas de reglas.

## 29/12/2026 (3) · Precios mayoristas a la vista

- El dueño no encontraba dónde cambiar los precios mayoristas: en el celular «Precios» quedaba fuera de la barra. Ahora es la segunda pestaña de Mayorista y la pantalla Pedidos tiene el botón «Precios mayoristas» (reemplaza al de «Compartir catálogo», que sigue en el menú y en Precios). Sin cambios en cómo se guardan los precios.

## 29/12/2026 (2) · El catálogo en PDF también para los clientes

- `/mayorista-directo` tiene «Llevate el catálogo en PDF» arriba de los filtros: arma el mismo PDF del panel con los precios publicados que ya muestra la página (sin pedir nada privado) y permite compartir o descargar. No aparece en la vista previa del administrador ni con el catálogo cerrado.
- Dentro de Instagram o Facebook avisa cómo abrir la página en el navegador si el archivo no se guarda. Cada foto que no carga se reintenta una vez (con internet lento faltaban 39 de 138). Se bajan las fotos de cuatro páginas a la vez: con las fotos del sitio real y una conexión lenta, de más de 80 s sin terminar a 39 s y sin faltantes.
- Probado con la base de prueba en Chromium a 375 y 1400 px y con la identificación de Instagram simulada: compartir (simulado), descarga y sin desborde. Falta probarlo en un teléfono real. Vitest mayorista-directo y exportar 33/33, tsc y eslint limpios. Sin migración.

## 29/12/2026 · Catálogo mayorista en PDF para compartir

- `/admin/mayoristas/catalogo` («Compartir catálogo» en el menú Mayorista): arma en el navegador un PDF con las fotos adentro (se abre sin internet) y lo comparte con el menú del teléfono o lo descarga. **Solo precios publicados**; lleva fecha, los dos mínimos y un enlace para pedir. Láminas en JPG para que pese poco. La exportación a imágenes (que sí incluye borradores) se mudó a esta pantalla desde Configuración y Precios.
- Probado con la base de prueba en Chromium: 131 productos, 25 páginas, 5,5 MB, descarga, 375 y 1400 px. El menú de compartir se probó simulado, no en un teléfono real. Vitest: 50/50 en los archivos mayoristas relacionados y tsc/eslint limpios. Sin migración. Guía: [EXPORTAR-MAYORISTA.md](EXPORTAR-MAYORISTA.md).

## 28/12/2026 (9) · Ganancia con el costo de lo vendido

- «Facturado − tarjeta» mezclaba meses: la mercadería de una venta de diciembre pagada en noviembre no se restaba, y la comprada para stock o para el mes siguiente sí; además faltaba lo pagado con otra tarjeta u otro medio. Ahora: vendido − costo de lo vendido − gastos generales y publicidad con tarjeta (`src/features/contabilidad/ganancia.ts`).
- Orden del costo: el real completo de la operación, el guardado en el renglón, el promedio de las compras (si falta envío o impuestos, ese concepto se estima con la calculadora) y, solo sin compras, el costo a mano: varios son referencias de noviembre que duplican lo pagado. Lo estimado y lo cargado a mano se rotulan aproximados. Sin costo de compra, lo vendido se aparta y se listan los productos. Inicio, Contabilidad y KPIs usan la misma función. Sin migración.

## 28/12/2026 (8) · Inicio: comprar lo que pidieron los clientes

- «Qué necesita atención» muestra por cliente los productos **señados hace 2 días o más que todavía no se compraron**, con «Comprar» y «Armar lista con todo» (abren «Armar lista» con esos pedidos elegidos). Los días van desde que se cubrió la seña. Los pedidos sin seña registrada quedan plegados. `unboughtOrders` en `src/features/admin/pendientes.ts`; plazo en `PENDING_RULES.buyDays`.
- Se quitaron los avisos de saldos viejos, costo pendiente, compras sin despachar y tarjeta sin conciliar: el dueño ya los mide en sus secciones. Queda el de gastos mensuales sin cargar. Sin migración.

## 28/12/2026 (7) · Secciones mayoristas más rápidas

- `/mayorista-directo` se guarda cerca del visitante como las demás páginas públicas. La cookie de invitado ahora la entrega la cotización, que siempre ocurre antes de poder pedir. Los enlaces de Instagram y anuncios (`fbclid`, UTM) reciben esa misma copia (`sinRastreo` en `cloudflare/borde.ts`).
- Panel: hasta 5 consultas a la base a la vez por visita (antes, de a una). Beneficia a todas las pantallas que ya las pedían juntas. La lista de pedidos dejó de encadenar las suyas y «Precios mayoristas» manda solo los datos (774 → 220 KB).
- Medido con la base de prueba y 10 ms de demora agregada por ida: pedidos 854 → 316 ms, precios 276 → 113, mayoristas 400 → 149, solicitudes 232 → 107, lista de compra 423 → 172.
- Vitest de mayoristas, pedidos, compras y copias: 178/178. Sin migración.

## 28/12/2026 (6) · Tiempos de carga y clasificación de gastos de tarjeta

- La tienda corre junto a la base (Virginia) y guarda las páginas públicas y las fotos cerca del visitante; cada cambio del panel las borra. Ver `docs/CLOUDFLARE.md` y `docs/PAGINAS-GUARDADAS.md`.
- Panel: barra de «cargando» apenas se toca un enlace; «Precios y stock» manda 40 filas y agrega el resto sola; el inicio, los productos y el detalle del pedido hacen sus consultas a la vez.
- Conciliación de tarjeta: con las líneas tildadas, «Marcar como» Mercadería, Impuestos o Envío registra o corrige todas juntas. Sin migración. Ver `docs/OPERACIONES-DIC-2026.md`.

## 28/12/2026 (5) · Dominio estable, Google, Mercado Pago y «Finalizados» plegable

- `vasconcelo.shop` estable en Cloudflare desde las 17:37 (Google, Cloudflare y Quad9, y la computadora del dueño).
- Ingreso con Google activo y probado por el dueño con su cuenta real. El panel admite ingreso con contraseña o con Google.
- **Mercado Pago encendido** (`MP_WALLET_ENABLED`): el botón aparece en el carrito y un aviso sin firma se rechaza (401). **Falta la compra real de prueba.**
- Una publicación falló porque una consulta a la base superó 10 s al compilar; ahora la compilación admite 45 s (`scripts/cloudflare/compilar.mjs`). La tienda conserva los 10 s.
- Pedidos mayoristas: «Finalizados» es desplegable y arranca cerrado. Probado en el navegador (computadora y celular) con base de prueba; Vitest de pedidos 24/24; `tsc` y `eslint` sin errores. **Sin correr:** Playwright y Vitest completos.
- **Faltan claves del dueño:** `ANTHROPIC_API_KEY` (IA) y `MAIL_*` (avisos y recuperación de contraseña).

## 28/12/2026 (4) · Mudanza de vasconcelo.shop a Cloudflare (publicado, dominio propagándose)

- Netlify quedó suspendido por consumo (HTTP 503 «usage_exceeded», visto a las 14:00). El dueño pidió que Cloudflare tomara su lugar lo antes posible.
- **Cada subida a `migracion/workers` publica la tienda.** `main` ya no publica nada útil.
- A las 14:32 se cambiaron los servidores de nombres en GoDaddy a `jean.ns.cloudflare.com` y `khalid.ns.cloudflare.com` (antes `ns47` y `ns48.domaincontrol.com`). DNSSEC apagado, sin registros de correo.
- `BETTER_AUTH_URL` = `https://vasconcelo.shop`: en la dirección provisoria, ingresar y Mi cuenta dan error 500 a propósito (dirección no admitida).
- `TAREAS_ACTIVAS` = `1`. **Pendiente:** apagar las tareas de Netlify antes de que renueve su plan (8/1/2027), para que no haya dos programadores.
- La base entra por Hyperdrive. Una publicación fue rechazada por tiempo de arranque (error 10021): el programa ahora va compactado y `npm run cf:deploy` reintenta solo ese error.
- Probado en la copia publicada, solo lectura: inicio, catálogo, fichas, carrito, ingreso, mayoristas y 12 visitas a la vez. Probado en el motor local con base de prueba: ingreso con el dominio definitivo, panel, cambio de precio, fotos, compra, comprobante con descuento de stock. `tsc` sin errores.
- **Sin correr:** pruebas de navegador y Vitest completo después de estos últimos cambios.
- **Faltan claves del dueño:** `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID/SECRET` y `MP_*`. Sin ellas no andan la IA, el ingreso con Google ni Mercado Pago.
- Al terminar: cambiar la contraseña de la base en todos lados y borrar `.local/claves-cloudflare.env`.

## 28/12/2026 (3) · Adaptación a Cloudflare Workers (SIN publicar, sin migración)

- Rama `migracion/workers`, en la copia `../vasconcelo-paginas`. La tienda completa corre en el motor local de Cloudflare. Guía, claves y pasos: `docs/CLOUDFLARE.md`. El mismo código sigue siendo para Netlify.
- Next.js pasó de 16.4.5 a 16.5.3 (lo pide OpenNext).
- Vitest: 1154 aprobadas, 1 omitida y 4 que agotaron el plazo con la computadora cargada; repetidas solas, aprobaron. Pruebas nuevas: 17 aprobadas. `tsc` y `eslint` sobre lo tocado, sin errores.
- **Sin correr:** las pruebas de navegador y la compilación para Netlify con Next 16.5.3.
- **Sigue:** el dueño autorizó la copia provisoria. R2, 8 claves y GitHub quedaron conectados el 28/12/2026; cada subida a esta rama publica `vasconcelo.tiago-vas-mar.workers.dev`.

## 28/12/2026 (2) · Páginas guardadas y dólar una vez por día (local, SIN publicar, sin migración)

- Rama `perf/paginas-guardadas`, en la copia `../vasconcelo-paginas`. Las páginas públicas quedan guardadas y se renuevan con los cambios del panel, ventas y pagos, y una vez por día. Dólar a las 11:00. Ver `docs/PAGINAS-GUARDADAS.md`.
- Probado: compilación de producción, renovación contra un servidor local, `tsc` y `eslint` sobre lo tocado. Vitest: 1143 aprobadas; 28 archivos agotaban el plazo al borrar sus bases de prueba (corregido en `tests/helpers/pg.ts`, repetidos 3) y la prueba de respaldos necesitaba más de 30 s.
- **Sin correr:** las pruebas de navegador.
- Decisión del dueño: mudar el sitio a Cloudflare con el plan Workers Paid (USD 5 por mes) y conservar Supabase.

## 28/12/2026 · Excel en la conciliación de tarjeta (local, SIN publicar, sin migración)

- La carga de gastos de una tarjeta acepta `.xls` y `.xlsx`: las filas pasan al borrador, sin IA. Ver `docs/OPERACIONES-DIC-2026.md`, sección 5.
- Probado: `tests/tarjeta-excel.test.ts` (7), las pruebas de tarjetas ya existentes (14), `tsc`, `eslint` sobre los archivos tocados y la vista local con Excel ficticios. **Sin probar** con un resumen real del banco del dueño; tampoco se corrió la batería completa ni la compilación de producción.

## 27/12/2026 · Publicación pendiente por créditos de Netlify

- `53c71ad` (todo lo del 25/12 (2) al 26/12 (2)) está en `main` de GitHub, pero **no en vasconcelo.shop**: Netlify lo salteó («Skipped due to account credit usage exceeded»). El sitio sigue en `b6c3bf1`. No es un error del código y no lleva migraciones.
- El dueño decidió **esperar la renovación del plan** (el período termina el 8/1/2027) y no comprar créditos. Hasta entonces no se puede publicar nada.
- **Riesgo:** el 27/12 quedaban unos 46 créditos y el gasto promedio, sin publicaciones, es de unos 42 por día. Si llegan a cero, Netlify pausa la tienda hasta la renovación.
- **Al renovarse:** Netlify → Deploys → «Trigger deploy» sobre `main`, revisar el sitio publicado y registrar la publicación. Después, bajar el peso de fotos y páginas (el tráfico es el mayor gasto) y juntar cambios: cada publicación cuesta 15 créditos.

## 26/12/2026 (2) · Pruebas de navegador de la tienda al día (local, SIN publicar, sin migración)

- Las pruebas de la tienda reflejan lo que hay hoy: encargos en pausa, códigos en los títulos, filtros nuevos y fichas que muestran contenido y cartas recién cuando el producto tiene precio.
- Los conteos del catálogo real salen del propio catálogo (`tests/e2e/catalogo-real.ts`), no de números escritos a mano: cargar productos no rompe estas pruebas.
- **Errores de la tienda corregidos:** los puntos y flechas del carrusel eran chicos para el dedo en el celular; y cuando `/api/visitas` rechazaba una visita por exceso, el pedido quedaba abierto en el navegador.
- Comando: `E2E_WORKERS=2 E2E_SERVERS=demo,real npx playwright test --project=escritorio --project=real-escritorio`, y después lo mismo con `movil` y `real-movil` (con `E2E_SKIP_BUILD=1` reutiliza la compilación). Los pares comparten servidor: no correr escritorio y celular a la vez.
- Navegador: computadora 219 aprobadas y 5 omitidas; celular 220 y 4 (las omitidas son propias del otro tamaño). Vitest: 1130 aprobadas, 1 omitida. `tsc`, `eslint` y las compilaciones de producción sin errores. Se probó en una copia aislada, sin el «código interno» de singles.
- **Sin correr en esta tanda:** los proyectos `whatsapp`, `extra` y `resil-*`.

## 26/12/2026 · Vender lo despachado, aviso de privacidad y pruebas del panel (local, SIN publicar, sin migración)

- **Registrar venta** ofrece todo lo ya despachado que esté en una compra. Ver `docs/VENTAS-Y-STOCK.md`. Consultado en la base real (solo lectura): VSTAR Universe tiene 4 cajas de stock propio en viaje y ya figura en «Próximamente».
- **Aviso de privacidad:** en celular se apoya sobre la barra de compra de la ficha, del carrito y de la landing mayorista, sin taparla.
- Dos arreglos que encontraron las pruebas: el bloque de fotos del editor de productos desbordaba 6 px en celular y el precio en pesos de la landing mayorista tenía poco contraste.
- **Pruebas de navegador del panel al día.** Comando: `E2E_WORKERS=3 E2E_SERVERS=demo,real,admin,consultas,pedidos npx playwright test --project=admin --project=consultas --project=pedidos --project=movil barra-inferior-movil admin promo-accesorios pedidos.spec`. Con `E2E_SKIP_BUILD=1` reutiliza las compilaciones. No correrlo a la vez que Vitest: falta memoria.
- Navegador: 88 aprobadas, 2 omitidas. Vitest: 1130 aprobadas, 1 omitida. `tsc`, `eslint` y las compilaciones de producción sin errores. Se probó en una copia aislada, sin el «código interno» de singles que se está haciendo aparte en la misma carpeta (migración `0048`, sin guardar).
- Los encargos nuevos están pausados a propósito (`ENCARGOS_ACTIVOS = false`): las pruebas del panel verifican ese rechazo y usan encargos históricos.
- Las pruebas de la tienda se pusieron al día después (ver arriba).
- **Sin comprobar:** el panel con la sesión del dueño y sus datos reales.

## 25/12/2026 (3) · Cubrir pedidos con stock y listas como planilla (local, SIN publicar, sin migración)

- «Usar mi stock» en productos no comprados de un pedido mayorista, con devolución. Ver `docs/PEDIDOS.md`.
- Las listas del panel pasaron a planilla: «Compras asignadas», productos del pedido, clientes, compras, consultas, ventas, falta cobrar, proveedores, gastos, solicitudes, cuentas mayoristas, contabilidad, notificaciones, facturación, tarjetas, costos por producto, precios mayoristas y búsqueda. El resto de las tablas comparte la cuadrícula (`src/app/admin/lists.css`). En «Registrar venta», la lista va debajo del formulario para que entren todas las columnas.
- Batería completa: 1126 aprobadas, 1 omitida; `tsc`, `eslint`, `catalog:check` y la compilación de producción sin errores. Revisado con datos ficticios en computadora y celular: cubrir y devolver stock, quitar asignación, anular venta, editar proveedor y pagar un gasto.
- Las pruebas de navegador del panel se pusieron al día el 26/12/2026 (ver arriba).
- **Sin comprobar:** los datos reales con la sesión del dueño.

## 25/12/2026 (2) · Stock en pedidos, conteo al llegar, costos unificados y precios de la competencia (local, SIN publicar, sin migración)

- Pedidos mayoristas con productos del stock propio. Ver `docs/PEDIDOS.md`.
- Impuestos pagos → stock, con el recuadro «Contá lo que llegó» en el Inicio y correcciones en el despacho; «Costos y rentabilidad» en una sola pantalla con calculadora. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- «Precios de la competencia». Ver `docs/PRECIOS-COMPETENCIA.md`.
- «Guardar imagen» en el celular para historias, collages y ofertas. Ver `docs/SINGLES-E-HISTORIAS.md`.
- Fuera del menú: «Stock propio», «Historial» y «Control físico». No se borraron datos.
- Batería completa: 1121 aprobadas, 1 omitida; `tsc`, `eslint`, `catalog:check` y `next build` sin errores. Revisado con datos ficticios en computadora y celular.
- **Sin comprobar:** «Guardar imagen» en un teléfono real, la batería `tests/e2e`, la lectura de Dojo Manga Store y los datos reales con la sesión del dueño.

## 25/12/2026 · En qué invertir por monto y Despachos unificados (local, SIN publicar, sin migración)

- **En qué invertir:** monto editable (1.000.000 al abrir), venta por mayor o por menor, y tabla de precios por producto con % sobre el costo y margen sobre la venta. Cuentas en `src/features/ventas/inversion-model.ts`. El tiempo de venta incluye el stock y lo que está en camino. No cambia precios ni registra compras.
- **Despachos:** una pantalla (`src/components/admin-dispatches.tsx`) con «Todos», «A Miami» y «A Argentina». Los enlaces viejos con `vista=miami` siguen funcionando. No cambió ninguna operación ni costo.
- Revisado con datos ficticios en computadora y celular. **Sin comprobar:** la compilación de producción y los datos reales con la sesión del dueño.

## 24/12/2026 (6) · Inicio: ganancia aclarada, falta cobrar y selector de mes (local, SIN publicar, sin migración)

- Pedido del dueño con dos capturas. Ver `docs/VENTAS-Y-PANEL-DIC-2026.md`. La fórmula de ganancia no cambió.
- Batería completa: 1082 aprobadas, 1 omitida; `tsc` y `eslint` sin errores. Revisado con datos ficticios en computadora y celular. **Sin comprobar:** la compilación de producción y los datos reales con la sesión del dueño.

## 24/12/2026 (5) · Historial de costo y descarga en Excel (local, SIN publicar, sin migración)

- El dueño eligió estas dos ideas entre cinco; no eligió «Costos por completar», «Cambiar precios desde la planilla» ni «Ganancia por venta».
- Historial por producto en Costos, aviso «Precio para revisar» y botón «Descargar Excel» en las tres planillas. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- Revisado en computadora y celular con datos ficticios; las tres descargas se abrieron y traen las filas de la pantalla. **Sin comprobar:** la compilación de producción y los datos reales con la sesión del dueño.

## 24/12/2026 (4) · Precios y rentabilidad con el costo de «Costos» (local, SIN publicar, sin migración)

- Costo: promedio completo de compras; si no, el cargado a mano; si no, pendiente. Pantalla en formato planilla. Ver `docs/PANEL-METRICAS-Y-OPERACIONES.md`, sección 4.
- Batería completa: 1076 aprobadas, 1 omitida; `tsc` y `eslint` sin errores. Revisado en computadora y celular con datos ficticios. **Sin comprobar:** la compilación de producción y los datos reales con la sesión del dueño.

## 24/12/2026 (3) · Singles, planilla de Stock en camino y Costos (PUBLICADO, commit `eb1d7f5`, sin migración)

- **Stock en camino:** sección «Singles», una fila por carta. Ver `docs/COMPRAS-IMPORTACIONES.md`. En producción deben aparecer 37 (compras #21 y #24).
- **Stock en camino como planilla y sección «Costos»:** cada producto muestra precio de compra, comisión, otros gastos, envío, impuestos, costo, venta y ganancia, con USD arriba y pesos abajo; «+» abre el desglose por filas y las compras. `/admin/productos/costos` muestra el costo promedio por producto, ponderado por unidades. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- **Registrar venta:** la lista incluye los singles sin vender, también los que están en «Próximamente» (antes solo mostraba sellados). Vale también al convertir una consulta y al editar una reserva (`src/features/sales/products.ts`).
- **Inicio:** sección «Singles» después de «Los más vendidos», con hasta 8 cartas (4 en celular) y el enlace a `/singles`. Se puede ocultar en `/admin/tienda`. La tarjeta es la misma en `/singles` (`src/components/single-card.tsx`).
- **Publicación:** con el sí del dueño. Batería completa sobre `eb1d7f5`: 1074 aprobadas, 1 omitida. Compilación de producción correcta. Web publicada: inicio con la sección Singles (8 cartas), `/singles` y carrito 200; el panel pide ingresar. **Sin comprobar:** las pantallas del panel con la sesión del dueño.
- **Verificado antes, solo el lote de singles:** batería completa de Vitest en tres partes: 1067 aprobadas, 1 omitida y 2 de respaldo vencidas por tiempo con la carga (repetidas solas: las 9 de esos dos archivos aprobaron). `tsc`, `eslint` y `catalog:check` sin errores. Inicio, `/singles` y panel recorridos en computadora y celular con datos ficticios. Sin comprobar: el panel real con la sesión del dueño.

## 24/12/2026 (2) · Stock en camino por fecha y por compra (PUBLICADO, commit `0a45ba1`, sin migración)

- Cuenta compras desde una fecha editable (inicial 12/12/2026) y permite quitar compras puntuales. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- Comprobado: 1066 pruebas en verde (1 omitida), tipos, estilo, catálogo y compilación; web publicada responde y el panel pide ingresar. Sin comprobar: el panel real con la sesión del dueño.
- El dueño confirmó (24/12) que las compras #14 y #17 son distintas: no hay duplicado y el reparto del envío del despacho del 21/12 queda como está. Falta saber si la #14 (21 u., 10/12) es stock propio y debe contarse.

## 24/12/2026 · PUBLICADO en https://vasconcelo.shop (commit `fb3d0c3`, pedido del dueño «subí todos los cambios que hicimos»)

- Incluye todo lo del 22/12 al 24/12: checkout y correo, stock en camino, En qué invertir, KPIs, asistente (**apagado**), ganancia, menú lateral con desplegables, ofertas en historias y en la tienda, «Armar lista» en Mayorista y carga de singles desde Excel.
- Respaldo previo: `backups/tienda-20261224-020652`. Migración `0047` aplicada (48 registradas); antes y después: 36 ventas, 43 consultas, 24 compras.
- Vitest: todos los archivos en verde. Con dos tandas a la vez, 27 archivos no llegaron a arrancar su base; repetidos con 3 procesos pasaron (379 pruebas). `tsc`, `eslint`, `catalog:check` y `next build` sin errores.
- Verificado sin sesión: páginas públicas 200, panel pide ingresar, carrito con Mercado Pago. **Falta** mirar el panel real con la sesión del dueño y un pago real de Mercado Pago.

## 22/12/2026 (3) · Stock en camino y banner de la colección china (local, SIN publicar, sin migración)

- **Productos → Stock en camino** (`/admin/productos/en-camino`, `src/features/importaciones/incoming-profit.ts`): stock propio que no llegó (libre o para la tienda; sin pedidos ni ventas), costo cargado, costo final estimado, precio de hoy y ganancia. Usa el mismo reparto por despacho que el cierre de costos. Lo que falta figura pendiente o se completa con el envío e impuestos por unidad que escribe el dueño (no se guarda) o la referencia por formato de Costos por producto (hoy sin cargar en producción). Solo lee. Debajo de cada producto (23/12), en el desplegable cerrado «Ver compras y despachos», va un renglón por compra: unidades, si salió o no y en qué despacho viene (a Miami o a Argentina, con guía).
- **Cómo va el negocio (23/12, `/admin/kpis`, `src/features/ventas/kpis.ts`):** siete KPIs por mes (ganancia, cobrado, mercadería, días de entrega por mayor, peso del cliente más grande, clientes que vuelven, visitas a pedido). El mes en curso se compara con los mismos días del anterior. Solo lee; la mercadería es la foto de hoy y lo que no se puede medir dice «Sin datos».
- **Panel más ancho (23/12, pedido del dueño):** el administrador usa hasta 1920 px y cada pantalla hasta 1680 px, sin excepciones salvo el documento imprimible (800 px). No volver a anchos de 1000 px. Tarjetas de KPI compactas, con las explicaciones en «Cómo se calcula».
- **Plazo mayorista (23/12):** «8 a 12 días hábiles desde el día que se paga la seña» en `mayorista.delay` (`src/content/politicas.ts`), usado en landing, catálogo, mensaje y seguimiento. Reemplaza los «10–14 días» y los dos campos de demora del panel.
- **Asistente de la tienda (23/12, publicado el 24/12, apagado, migración `0047` aplicada):** globo «Ayuda» con respuestas de Claude Haiku 5.5 sobre datos reales, tope mensual, paso a WhatsApp y panel en `/admin/marketing/asistente`. Probado con respuestas simuladas y con 35 preguntas a la IA real. Ver `docs/ASISTENTE.md`. Pendiente aparte: «Cómo comprar» todavía muestra textos viejos («3 cuotas sin interés», «Sin cobros en el sitio»).
- **En qué invertir (23/12, `/admin/productos/inversion`, `src/features/ventas/inversion.ts`):** ranking por ganancia por semana, rinde por cada $100 o velocidad. Costos SOLO de compras asignadas a pedidos por mayor (`src/features/costos/tracked.ts`); lo anterior y los costos a mano no cuentan. Sin impuestos cargados el producto queda fuera del ranking con su ganancia antes de impuestos y el enlace a lo que falta. «Precios y rentabilidad» prefiere ese costo a la referencia manual.
- **Envío por tamaño (23/12, `src/features/costos/product-size.ts`):** reemplaza el reparto por unidad en despachos y en el gasto de envío de la compra. Tamaño en cartas (30 × 5 = 150) según el contenido; figuras, cajas especiales y graduadas con estimado rotulado, editable en «Tamaño de cada producto» del despacho. Al cerrar una compra se congelan los tamaños de sus despachos. Sin migración (`admin_settings`).
- **Miami → Argentina por kilo desde el envío a Miami (23/12, `miami-next.ts`):** se anota antes de llegar (no suma costos) y al llegar crea el despacho con las unidades de ese envío y el flete por kilo.
- **Signo de moneda (23/12):** todo campo de importe muestra su moneda pegada al número (`src/components/money-field.tsx`: $, USD, JPY ¥, RMB ¥) y cambia con el selector de moneda o la cuenta. En `AdminForm`: `currency`, `currencyFrom`, `currencyMap`. Un campo nuevo de dinero va siempre dentro de `MoneyField`.
- **Banner CM1C** «Soaring Above the Rest», primero en el carrusel, con arte del anuncio oficial de Pokémon China. Un banner nuevo entra ahora en su lugar aunque el dueño ya haya guardado un orden (`normalizeCarousel`).
- **Verificado:** `tests/stock-en-camino.test.ts` y las 33 suites relacionadas (la de respaldo venció por tiempo con carga y aprobó sola); `tsc` y `eslint`; computadora y celular sin desborde. Pruebas del carrusel en navegador actualizadas al orden actual. Aprueban 41; fallan las 3 de tamaño de controles en celular (flechas de 39 px y puntos de 16 a 21 px de ancho: medida fija del estilo anterior, no del banner nuevo) y la de cajas White Flare, desactualizada.
- **Pruebas desactualizadas, ajenas a este cambio:** en `colecciones-tanda3.spec.ts`, las de fichas (garantías, kit chino, sobres, desplegables y foto de White Flare) buscan textos o secciones que ya no existen.

## 22/12/2026 (2) · Checkout nuevo, «Falta cobrar» y ganancia del Inicio (local, SIN publicar, sin migración)

- **Checkout:** Mercado Pago va primero, elegido de entrada, con el logo oficial y el botón «Comprar con Mercado Pago». Andreani se reemplazó por correo a domicilio: el cliente paga la mitad de un costo aproximado por provincia, incluida en el total. Correo y moto piden DNI, teléfono y domicilio completo. Ver [ENVIO-CORREO.md](ENVIO-CORREO.md).
- **Ventas → «Falta cobrar»:** detalle por cliente, pedido y productos (`src/features/ventas/saldos.ts`).
- **Inicio del panel:** más vendidos en una cuadrícula compacta con foto, unidades históricas (por menor y por mayor) y cuánto comprar (`mas-vendidos.ts`); ganancia = facturado − tarjeta del negocio (`ganancia.ts`, regla del 23/12/2026: los gastos extra no restan). «Ventas del mes» ahora incluye los pedidos por mayor, igual que la ganancia.
- Los consumos de tarjeta del negocio cuentan aunque no se hayan registrado como gasto, por fecha de consumo y una sola vez; los personales no.
- **Verificado:** batería completa de Vitest en tres partes, con 12 archivos que vencieron por tiempo por la carga y aprobaron al repetirlos; `tsc`, `eslint`, `catalog:check` y build de producción sin errores; carrito, pedido por transferencia y panel recorridos en local en computadora y celular.
- **Navegador (Playwright):** el checkout y WhatsApp aprueban. Fallan 4 pruebas ajenas a este cambio, desactualizadas: botón «Consultar por encargo» en un agotado, destino del enlace de verificación (ahora va al perfil), «Próximamente» en `/sellados` y un texto viejo de «¿Pago en la web?».
- **Sin probar:** un pago real con Mercado Pago.

## 22/12/2026 · PUBLICADO en https://vasconcelo.shop (commit `668b995`, pedido del dueño «subí todos los cambios»)

- Incluye Mercado Pago minorista (Orders API), despachos simplificados, cartas destacadas con precio, CM1C solo Slim, edición de reservas y unidades vendidas.
- Respaldo previo: `backups/tienda-20261222-034221`. Migraciones `0045` y `0046` aplicadas (47 registradas); antes y después: 36 ventas, 43 consultas, 23 compras.
- Vitest: 1009 aprobadas y 1 omitida; `tsc`, `eslint` (código de la tienda), `catalog:check` y `next build` sin errores.
- Verificado sin sesión: páginas públicas 200, panel pide ingresar, aviso de Mercado Pago sin firma 401 y opción visible en el carrito. **Falta un pago real de prueba** y mirar el panel con la sesión del dueño.
- Fuera del repositorio: `contenido-instagram/`, planillas de costos y scripts `cargar-mayorista-*`.

## 22/12/2026 · Despachos más simples

- `/admin/compras?vista=despachos` y `?vista=miami` comparten `src/components/dispatch-card.tsx`: estado, recorrido y un próximo paso a la vista; productos, costos, fechas y seguimiento quedan en «Ver detalle». «Nuevo despacho» arranca cerrado y se guarda en un solo paso (sin «Revisar»).
- Los productos de un despacho que todavía no salió van en un renglón cada uno, con − cantidad + y quitar (`src/components/dispatch-quantity.tsx`); los artículos internos muestran su nombre.
- Solo cambió la pantalla: mismas acciones, reglas, costos y datos. Sin migración. Fotos del antes y después en `.local/despachos/`.
- Mercado Pago: aplicación creada, avisos y variables de Netlify cargadas. Botón activo desde esta publicación.

## 22/12/2026 · Mercado Pago en el checkout minorista

- Integración preparada y apagada hasta cargar las variables en Netlify; solo dinero en cuenta. Ver `docs/MERCADO-PAGO.md`.
- Corregido: reintentar el pago del mismo pedido da un enlace nuevo solo si no hay pago vigente ni comprobante; al volver de Mercado Pago la página ya no pide transferir.
- Confirmación automática (`src/features/pedidos/pago-mercadopago.ts`, aviso firmado en `/api/mercadopago/aviso`): registra el pago y descuenta el stock una sola vez; lo que no coincide queda para revisar. Requiere también `MP_WEBHOOK_SECRET`. Sin migración. Falta probar con una cuenta real. Sin publicar.

> **22/12/2026: cartas destacadas por colección con precios automáticos (local, sin publicar ni commitear).**
> - La ficha de cajas y sobres japoneses muestra las 5 cartas de mayor valor de mercado de 21 colecciones (`src/features/card-market`, `src/components/collection-pick.tsx`). Fuente: TCGplayer (categoría Pokémon Japón) vía TCGCSV, sin graduar, una variante por número.
> - `netlify/functions/precios-cartas.ts` las actualiza todos los días entre las 19:00 y las 19:48, en 7 tandas. Si la fuente falla se conserva la última referencia; con más de 7 días se oculta el importe y queda el enlace.
> - Si TCGplayer no tiene foto de una variante (Master Ball) se usa la carta común, rotulada.
> - Requiere aplicar `0046_market_picks` (y `0045_editar_reservas`) y publicar; hasta entonces se ve la referencia incluida del 21/12.
> - Sin cartas: 39 cajas japonesas viejas que no tienen colección cargada en el catálogo.
> - Corregidas las 9 fallas de `china.test.ts` y `catalogo-bandai.test.ts` que dejó el commit `32c65ba`: CM1C se vende **solo en caja Slim** de 15 sobres de 5 cartas (decisión del dueño, 22/12) y rotula su nombre en inglés como no oficial; FB11, FB12, SB01 y SB02 usan portada sin fondo blanco; se actualizaron las cantidades esperadas.

> **21/12/2026 (2) — Eliminar ciclos de tarjeta. Solo en `feature/compras-ia-singles` (sin publicar, sin migración).** Los gastos vigentes creados desde el ciclo quedan en Contabilidad; los ya quitados del balance se borran con el ciclo para que no vuelvan a sumar. Detalle en [OPERACIONES-DIC-2026.md](OPERACIONES-DIC-2026.md), sección 5 quater.

> **21/12/2026 — Corrección de «no se pudo subir» en Contabilidad → Conciliación de tarjeta. Solo local en `feature/compras-ia-singles` (sin publicar, sin migración).** Causa: el id del archivo no incluía el ciclo y los reintentos chocaban con el objeto ya guardado en Supabase; el error no se atrapaba. Detalle en [OPERACIONES-DIC-2026.md](OPERACIONES-DIC-2026.md), sección 5 ter. Verificado: `tsc`, `eslint`, 7 pruebas nuevas + las de conciliación, y vista local con Claude real (carga individual, múltiple, reintento y lectura de 6 archivos). Pendiente: publicar (requiere instrucción del dueño) y volver a subir las capturas del ciclo `CI-4610B8C725`.

> **17/12/2026 (8) — PUBLICADO (commit `d027969`, pedido del dueño de publicar sin preguntar si estaba bien): editor de historias.** Incluye recortes guardados por producto (`admin_settings`, sin migración ni imágenes, se reaplican sin IA), formatos 9:16, 4:5 y 1:1, las plantillas «Grilla 3×3» y «Lista para grupos», casillas para ocultar cualquier texto y tamaños de cartas, título, nombre y precio. Verificado: `tsc`, `eslint`, `next build`, 46 pruebas de marketing y recorte (8 nuevas en `tests/historias-formatos.test.ts`) y vista local en escritorio y celular. En la vista local se comprobaron el recorte que vuelve solo al recargar, el borrado con «Volver a la foto original» y el PNG de 1080 × 1080. Después del despliegue, inicio, singles, sellados y `/api/health` dan 200, el panel redirige (307) y `PUT /api/admin/marketing/recortes` sin sesión da 401. Pendiente: probarlo con la sesión del dueño.

> **17/12/2026 (7) — PUBLICADO (commit `c9dd5ee`, pedido del dueño «subilo automático sin preguntar»): giros de 90° y ajuste fino de 0,1° en el recorte, y 2,5 % de margen en el recuadro de la IA.** Sin migraciones. Respaldo previo: `backups/tienda-20261217-194709` (34 fotos). Antes: prueba real del recorte con IA en 4 singles (4/4 encontradas, USD 0,0016 en total; ver SINGLES-E-HISTORIAS.md). Verificado: `tsc`, `eslint`, `next build`, 68 pruebas de recorte, singles e historias, y vista local en escritorio y celular. Después del despliegue, inicio, singles, sellados y `/api/health` dan 200. Pendiente: probarlo con la sesión del dueño.

> **17/12/2026 (6) — PUBLICADO en https://vasconcelo.shop (commit `e9c818a`, pedido del dueño «subilo»).** Incluye las entradas (3), (4) y (5): historias rápidas, recorte manual y con IA a pedido, fotos de proveedor autorizadas, margen del 57 %, collage para grupos, métricas, costos automáticos, presupuesto rápido, rentabilidad, franja «Hoy» y control físico.
> - Respaldo previo verificado: `backups/tienda-20261217-155151` (base completa y 34 fotos).
> - Migraciones `0042`–`0044` aplicadas con `npm run db:migrate`: 45 registradas. `store_metrics` e `inventory_counts` con RLS y sin permisos para `anon`/`authenticated`; 23 de 23 fotos de singles quedaron autorizadas. Antes y después: 31 ventas, 39 consultas y 21 compras.
> - `main` avanzó de `fe0e8df` a `e9c818a` (avance rápido); también se subió la rama `feature/compras-ia-singles`.
> - Verificado sin sesión: inicio, sellados, singles, mayorista directo, carrito, privacidad (con el texto nuevo de métricas) y `/api/health` dan 200; las páginas nuevas del panel redirigen a ingresar; `/api/metricas` rechaza pedidos sin origen (403).
> - Pendiente: probar el recorte con IA real con 2 o 3 cartas y revisar el panel con la sesión del dueño. El reparto de impuestos por valor también cambia cómo se muestran los impuestos de despachos ya cargados en los pedidos; los costos ya congelados de compras confirmadas y ventas no cambian.

> **17/12/2026 (5) — Métricas, costos automáticos, presupuesto rápido, rentabilidad, inicio y control físico. Solo local en `feature/compras-ia-singles`.** Lo empezó Codex y lo terminó Claude (corrección de 2 errores de ESLint y del texto final del presupuesto). Detalle en [PANEL-METRICAS-Y-OPERACIONES.md](PANEL-METRICAS-Y-OPERACIONES.md).
> - Migraciones `0043_metricas_tienda` y `0044_conteo_fisico` **sin aplicar en Supabase** (se suman a `0042`).
> - Verificado: `tsc`, `eslint`, `catalog:check` y `next build` completo sin errores. Vitest completo: 941 aprobadas y 1 omitida; dos archivos (`admin`, `consultas-ventas`) cortaron por tiempo al cerrar PostgreSQL descartable y repetidos solos dieron 64/64. Incluye la prueba del reparto (caja cara + dos sobres: envío por unidad, impuestos por valor).
> - Capturas de la vista descartable (escritorio y celular): `.local/ops-shots/` (privadas, no se commitean).
> - Para publicar (requiere autorización): respaldo, `npm run db:migrate` (0042–0044), push a `main` y verificación del sitio.

> **17/12/2026 (4) — Collage para grupos. Solo local.** En Historias se pueden elegir hasta nueve productos y exportar las fotos y los precios de venta en PNG cuadrado de 1440 × 1440. El menú Compartir depende del dispositivo. Se verificaron la descarga, la selección y el aviso de moneda sin precio en una vista descartable, con capturas de escritorio y celular. Pasaron 29 pruebas de marketing, TypeScript, ESLint y el build. Vitest informó demora al cerrar los servidores de prueba y terminó con código 0. Sin mensajes enviados, push ni migraciones en producción.

> **17/12/2026 (3) — Historias rápidas, recorte y margen. Solo local en `feature/compras-ia-singles`.**
> - Próximos ingresos, nuevos en stock, nuevos productos y cambios de precio. La plantilla «Cambio de precio» muestra las rebajas primero y tacha el importe anterior solo si bajó. Los singles no tienen historial de precios.
> - Fotos de proveedores autorizadas y exportación sin marca. Recorte manual con giro y recorte con IA a pedido, individual o por lote. En historias los cambios no alteran la ficha. El sugerido de singles se calcula con el costo ÷ 0,43, redondeado hacia arriba al dólar entero.
> - Verificado con TypeScript, ESLint sobre los archivos tocados y build de Next (82/82 páginas). Vitest completo con 3 procesos y tiempos ampliados por la limpieza de PostgreSQL descartable, 87 archivos aprobados, 934 pruebas aprobadas y 1 omitida de migración SQLite. Incluye las 62 de recorte, singles, Excel e historias.
> - Vista descartable en escritorio (1440) y celular (390), con detector local sin llamada paga. Se probaron selección y recorte por lote, arrastre, giro, aplicación, cuatro accesos rápidos y descarga de PNG de 1080 × 1920. Con costo ficticio de USD 43 se sugirieron USD 100. La historia de ejemplo usó una baja ficticia de USD 90 a USD 75.
> - Pendiente de aprobación para publicar. Sin push, sin cambios en la tienda, en la base real ni en Instagram. Antes del despliegue, respaldar producción, aplicar `0042_fotos_proveedor_autorizadas`, subir a main y verificar el sitio. Ver [guía de singles e historias](SINGLES-E-HISTORIAS.md).

> **17/12/2026 (2) — PUBLICADO en https://vasconcelo.shop (commit `e2746cb`, pedido del dueño «Sí, publicá todo»): rama `feature/compras-ia-singles` completa.** Incluye compras con IA, asignación de compras a pedidos, singles (con la sección pública `/singles`), historias de Instagram, «En camino» y marcos rojo/verde en pedidos mayoristas, y la carga de singles desde Excel.
> - Respaldo previo verificado: `backups/tienda-20261217-042510` (base completa y 34 fotos).
> - Migraciones `0037`–`0041` aplicadas en Supabase con `npm run db:migrate`: quedan 42 registradas. Las 7 tablas nuevas tienen RLS y ningún permiso para `anon`; existe `single_units.suggested_price_usd_minor`. Antes y después: 31 ventas, 39 consultas y 20 compras.
> - `main` avanzó de `e1b6950` a `e2746cb` (avance rápido). Netlify desplegó en unos 2 minutos.
> - Antes de publicar: `next build` completo (con la base local encendida: el prerenderizado la necesita), `tsc`, `eslint` y la suite completa 1108/1108 y 1 omitida (7 archivos se cortaron por tiempo con el build en paralelo y repetidos dieron 183/183).
> - Verificado sin sesión: inicio, sellados, mayorista directo, carrito, `/singles` y `/api/health` dan 200; `/admin/...` redirige a ingresar y la plantilla de Excel da 401.
> - El Excel real del dueño (`Cartas_Taobao.xlsx`, 23 cartas) se probó solo en la vista local con base descartable: **no se cargó en producción**.

> **17/12/2026 — Singles desde Excel con precio sugerido:** pestaña «Cargar desde Excel» en Singles (plantilla, texto para ChatGPT, revisión en verde, amarillo y rojo, e importación como compra con artículos internos y singles sin precio de venta). La planilla y la ficha muestran el sugerido con un botón «Usar». Migración `0041` aplicada en Supabase (ver entrada (2)). Detalle en [SINGLES-E-HISTORIAS.md](SINGLES-E-HISTORIAS.md). Probado: `tsc`, `eslint`, vitest 103/103 (singles-excel, singles, compras-fotos, costos, esquema, yen/Miami, historias) y vista local con datos ficticios en escritorio y celular (`.local/capturas-excel/`). Sin push ni publicación.

> **17/12/2026 — Pedidos mayoristas:** grupo plegable «En camino» arriba de la lista y marcos rojo/verde en «Compras asignadas» ([PEDIDOS.md](PEDIDOS.md), última sección). Probado: `tsc`, `eslint`, vitest 29/29 (estado-mayorista, entregas y despachos, plazo) y vista local con datos ficticios en escritorio y celular. Sin push ni publicación.

> **17/12/2026 — Compras con IA, asignación a pedidos, singles e historias de Instagram (rama `feature/compras-ia-singles`; local, SIN push ni publicación).** Detalle en [SINGLES-E-HISTORIAS.md](SINGLES-E-HISTORIAS.md).
> - Lo integraron 4 agentes y Codex; la última tanda de correcciones está en el commit `4e603af`.
> - Migraciones `0037`–`0040` **sin aplicar en Supabase**. Son tablas nuevas, con RLS.
> - Pruebas en verde:
>   - `tsc` y `eslint` sin errores;
>   - módulos nuevos 80/80: compras-fotos, singles, historias, asignación y esquema;
>   - regresión de ventas, catálogo, costos, importaciones, promociones y mayorista directo: 140/140;
>   - `drizzle-kit generate` no encuentra diferencias con las instantáneas.
>   - La suite completa de Codex dio 888 bien y 3 fallas en historias; las corrigió después (60/60) y acá se repitieron (80/80). `next build` completo.
> - Vista local: http://localhost:3187, con base descartable y lectura con IA **simulada**. Credenciales en `.local/preview-pedidos-3187/acceso.txt`.
> - Capturas y ejemplos de historias en la carpeta `outputs` de la sesión de Codex del 16/12 (`Capturas/`, `Ejemplos.jpg`, `Campana.jpg`, zips).
> - **Prueba real con Anthropic hecha:** 19 de 19 cartas bien y USD 0,018 en total. Se corrigieron dos rechazos de la API que impedían cualquier lectura y la confusión con los títulos de Taobao. Detalle en SINGLES-E-HISTORIAS.md. Capturas en `.local/capturas-ia-real/`, que son privadas y no se commitean.
> - Las carpetas `wt-ia-*` conservan copias del trabajo de cada agente; ya está integrado y no se borraron.

> **12/12/2026 (2) — URGENTE: mayoristas con la pestaña vieja no podían enviar el pedido.** El servidor exigía «¿Ya compraste?» y el formulario de antes del 06/12 no lo manda. Ahora es opcional en el servidor; ver [MAYORISTA-DIRECTO.md](MAYORISTA-DIRECTO.md), última sección. Publicado a pedido del dueño («arreglá ese error urgente»).

> **12/12/2026 — PUBLICADO en https://vasconcelo.shop (commit `29c5541`, pedido del dueño «subí todo lo hecho hasta ahora»): rama `feature/pedidos-entregas-y-pagos`.**
> - Incluye: «Preparado y pagado en N días», pago debajo del resumen, entregas parciales por producto, y «Próximamente» sin unidades sin destino.
> - Sin migraciones: no se tocó la estructura de la base. `main` avanzó en línea recta de `ae13b75` a `29c5541`.
> - Antes de publicar: tsc y lint sin errores, `next build` completo, y las pruebas de las partes tocadas en verde (279/279 y 28/28).
> - Verificado sin sesión: inicio, sellados, próximamente, mayorista directo y `/api/health` dan 200, y `/admin/pedidos` pide ingresar. «Próximamente» muestra los 8 productos elegidos.

> **11/12/2026 (2) — Selección de «Próximamente» aplicada en la tienda publicada (pedido del dueño).** Solo se tocó el ajuste `storefront_display` de Supabase. Es el mismo valor que guarda Configuración → Tienda; no hubo código nuevo publicado.
> - Se muestran: Storm Emeralda, Aura Seeker y Dragon Ball FB01, FB02, FB03, FB09 y FB10 (todas las que figuran en compras).
> - Después el dueño confirmó que «OP19» era la OP-18: también se muestra (8 productos en total).
> - Se ocultan: Inferno X y Abyss Eye. Se conservan ocultos los que ya estaban (Mega Dream ex, Mega Symphonia, Ninja Spinner).
> - Verificado en https://vasconcelo.shop/proximamente: aparecen esos 8 productos.
> - La corrección de código («las unidades sin destino no se publican solas», commit `a928874`) sigue sin publicar.

> **11/12/2026 — Plazo «preparado y pagado», pago arriba y entregas parciales por producto (rama `feature/pedidos-entregas-y-pagos`, desde `origin/main`; local, SIN push ni publicación, sin migraciones).** Detalle en [PEDIDOS.md](PEDIDOS.md), última sección.
> - Lista mayorista: «Preparado y pagado en N días» (o «sin fecha registrada») y «Entrega parcial · X/Y u.».
> - Detalle mayorista: formulario de pago debajo del resumen, «Más datos» plegado y, en celular, «Registrar pago» junto al saldo.
> - Entregas parciales por producto (`line_deliveries`): validadas en el servidor e idempotentes; al completarse marcan «Entregado». No tocan pagos ni stock.
> - Pruebas: `tests/pedidos-plazo-entregas.test.ts` 5/5. Suite completa: 822 bien y 1 omitida. 11 archivos agotaron el tiempo al borrar la base de prueba (con el servidor de desarrollo compilando a la vez). Repetidos junto con los de pedidos: 15 archivos y 279/279 bien. `tsc` y `eslint` sin errores.
> - Verificado en local (`http://localhost:3000`, base `npm run dev:db`) con Playwright, iniciando sesión como el admin local:
>   - seña de USD 100 cargada desde celular en TT-GU3JB76P;
>   - TT-CSUGTWSB preparado hoy, con el saldo pagado hace 2 días → «Preparado y pagado en 9 días»;
>   - TT-XDUA8TW7: dos entregas (1 + 2 cajas) completan el pedido y queda marcado «Entregado»;
>   - entregar 3 cajas con 2 pendientes da 409;
>   - repetir la misma clave devuelve `replayed`, sin duplicar.
> - Capturas: `docs/capturas/pedidos-entregas-pagos/`.
> - Para iniciar sesión en :3000 hace falta `BETTER_AUTH_URL=http://localhost:3000`. `.env.local` apunta a :3200. Se agregó la configuración `tienda-3000-login` en `.claude/launch.json` (archivo local, sin commitear).
> - La rama `feature/contabilidad-por-mes` (carpeta `vasconcelo-conciliacion-ia`, con la migración `0037` sin commitear) no se tocó.

> **10/12/2026 (5) — PUBLICADA la lectura con IA en https://vasconcelo.shop (commit `bfd3af7`, pedido del dueño «Sí, publicalo»).**
> - El dueño cargó `ANTHROPIC_API_KEY` en Netlify antes de publicar. Nadie leyó ni guardó la clave.
> - Migración `0036_conciliacion_ia` aplicada en Supabase con el conector de Supabase:
>   - se registró en `drizzle.__drizzle_migrations` con el mismo hash que calcula `npm run db:migrate`, así que no se vuelve a aplicar; quedan 37 registradas;
>   - tablas nuevas vacías, con RLS y sin permisos para `anon`;
>   - antes y después: 29 ventas y 31 consultas.
> - **No se hizo un respaldo completo previo:** no se usaron las credenciales de producción, por indicación de la sesión que encargó la tarea. La migración solo agrega dos tablas vacías y no modifica filas existentes.
> - `main` avanzó de `f330937` a `bfd3af7` (avance rápido). Netlify desplegó en unos 2 minutos.
> - Verificado sin sesión:
>   - inicio, sellados, mayorista directo, carrito y `/api/health` dan 200;
>   - `/admin/contabilidad/tarjetas` pide ingresar;
>   - la API nueva `/api/admin/contabilidad/tarjetas/ia` existe y responde 401 sin sesión.
> - **Falta comprobar con la sesión del dueño:** que el aviso diga «Lectura con IA activada» y una primera lectura real (tiempo y calidad).

> **10/12/2026 (4) — Lectura con IA en Contabilidad → «Conciliación de tarjeta por ciclo» (rama `feature/conciliacion-ia`, local, SIN publicar, sin push).** Detalle en [OPERACIONES-DIC-2026.md](OPERACIONES-DIC-2026.md), sección 5 bis.
> - El dueño eligió **Claude Haiku 5.5** (Anthropic) y aceptó que los archivos que manda a leer se envíen a ese proveedor.
> - Cómo funciona:
>   - «Leer con IA» sobre una captura, PDF o CSV del ciclo deja **propuestas** de asientos (fecha, comercio, importe, moneda, cuotas) en una bandeja;
>   - en cada una, el dueño tilda «¿Gasto del negocio?» y «Figura en los costos»;
>   - solo lo último crea el gasto, con «Registrar este gasto» (idempotente).
> - (Clave cargada, migración aplicada y publicado: ver la entrada (5).)
> - Pruebas:
>   - `tests/conciliacion-ia.test.ts` 14/14, con el proveedor simulado (no se llamó a Anthropic);
>   - `tests/operaciones-facturacion-tarjetas.test.ts` sigue bien;
>   - `npm run verify`: tsc y catálogo sin errores. Lint con 0 errores y 1 advertencia que ya existía (`scripts/capturas-adicionales.mjs`). Suite completa: 817 bien y 1 omitida;
>   - 2 archivos (`consultas-ventas`, `pedidos`) agotaron el tiempo de espera al cerrar la base de prueba. Repetidos solos: 53/53 bien.
> - Vista local con datos ficticios: `PREVIEW_PEDIDOS_DEV=1 PREVIEW_TARJETAS_IA=1` en `scripts/preview-pedidos.ts`. Capturas de escritorio y celular en `docs/capturas/conciliacion-ia/`.
> - **No verificado:** una lectura real con Claude Haiku 5.5 (sin clave en desarrollo) y el tiempo real de una lectura dentro del límite de Netlify.

> **10/12/2026 (3) — PUBLICADO en https://vasconcelo.shop (commit `d6100a4`, pedido del dueño «Sí, publicalo»): todo lo pendiente de `codex/compras-importaciones`.**
> - Incluye la tanda del 09/12 (entrega al cliente, checklist, seguimiento por despacho, compras #N, artículos internos), el «Pedido al proveedor» automático del 06/12 (6), «Pedido preparado», corregir productos del pedido, stock sin bloqueo «solo por encargo» y mayoristas (menú, mínimo de cajas + USD 300, únicamente por encargo).
> - Respaldo verificado antes de tocar nada: `backups/tienda-20261210-210927` (base completa y 34 fotos).
> - Migraciones `0034` y `0035` aplicadas en Supabase con `npm run db:migrate`: 36 registradas; las 14 compras quedaron numeradas #1–#14; columnas `prepared_at`/`prepared_by_email` creadas; `internal_articles` con RLS. Se conservan 29 ventas y 31 consultas.
> - `main` avanzó de `860b8dd` a `d6100a4` (unión sin reescribir historia; conflictos solo en documentos).
> - Pruebas antes de publicar: suite completa 802 bien; 10 archivos fallaron al levantar la base de prueba y pasaron al repetirlos (215/215); tsc y lint sin errores; `next build` completo.
> - Verificado sin sesión: inicio, sellados, próximamente, carrito, mayorista directo y `/api/health` dan 200; el menú tiene «Mayoristas» → `/mayorista-directo`; la landing muestra «Mínimo 3 cajas y USD 300» y «únicamente por encargo»; `/mayoristas` redirige a la landing; `/admin/*` pide ingresar.
> - Sigue pendiente la respuesta del dueño sobre el posible duplicado CO-35A28B8D30 / CO-9B32F4A693 (nada modificado).

> **10/12/2026 (2) — «Mayoristas» en el menú, pedido mínimo de USD 300 y «únicamente por encargo» (local, sin publicar).**
> - «Mayoristas» en el menú principal, el menú del celular y el pie lleva a `/mayorista-directo`. La landing sigue `noindex` y fuera del sitemap.
> - **Corrección del dueño (misma fecha):** el mínimo de USD 300 se **suma** al mínimo de cajas del panel, no lo reemplaza. Sirve para que no entre, por ejemplo, un pedido de 3 cajas Slim por USD 150. El servidor exige los dos al cotizar y al crear el pedido (`mayorista.minOrderUsdMinor`), y la landing muestra «Mínimo 3 cajas y USD 300» y lo que falta de cada uno.
> - La landing aclara en el banner, en «Cómo es el pedido», en el catálogo, en las preguntas frecuentes y en el pie que la venta es únicamente por encargo.
> - Pruebas: `tests/mayorista-directo.test.ts` 22/22; tsc sin errores. Las pruebas de navegador (`tests/e2e/mayoristas.spec.ts` y `tests/e2e/pedidos.spec.ts`) se actualizaron pero **no se ejecutaron**.
> - Capturas de escritorio y celular en `docs/capturas/mayoristas-minimo/` (`scripts/capturas-mayoristas-minimo.mjs`), tomadas de la vista ficticia `http://localhost:3164`.
> - **Pendiente:** la imagen exportable del catálogo mayorista y el catálogo para cuentas todavía muestran el mínimo de cajas del panel.

> **10/12/2026 — «Pedido preparado», corrección de productos dentro del pedido y stock sin bloqueo «solo por encargo» (rama `codex/compras-importaciones`, local, sin publicar, sin push).** Detalle en [PEDIDOS.md](PEDIDOS.md), última sección.
> - **Pedido preparado:** casilla en cada fila de la lista de pedidos y en el resumen del pedido. Es independiente del pago (preparado y sin pagar es válido), de la entrega y de la etapa; queda en el historial interno y no avisa al cliente.
> - **Corregir productos del pedido** (pedido mayorista → Productos): cambiar cantidades o precios, quitar productos y agregar los que faltaron, en cualquier etapa (también después de la llegada). No baja de lo entregado ni de lo asignado desde compras; las unidades marcadas como faltantes o dañadas al recibir no cuentan. El total se recalcula, se deja igual o se fija a mano; los pagos se conservan.
> - **Stock:** se quitó la opción «Disponible por encargo» del editor y el filtro «Por encargo». El stock siempre se puede cargar o bajar; con stock positivo la marca vieja se quita sola, y sin stock el producto se sigue consultando por encargo.
> - Migración nueva `0035_pedido_preparado` (`order_tracks.prepared_at`, `prepared_by_email`). **No aplicada en Supabase** (tampoco la `0034`).
> - Pruebas:
>   - nueva `tests/pedido-preparado-correcciones.test.ts` (7);
>   - `tests/admin.test.ts` y `tests/ventas.test.ts` se actualizaron con la regla nueva de «por encargo»;
>   - suite completa 73/74 archivos. La única falla fue de `tests/pedidos.test.ts`: el número de pedido sorteado contenía «CBU». Es una prueba que falla al azar y no tiene relación con este cambio; repetida, pasó 25/25;
>   - tsc sin errores.
> - Capturas de escritorio y celular en `docs/capturas/preparado-correcciones/` (script `scripts/capturas-preparado-correcciones.mjs`), tomadas de la vista ficticia `http://localhost:3164`.

> **09/12/2026 (2) — «Próximamente» solo con unidades libres. PUBLICADO el 09/12/2026 en `main` como `92e5595`, solo esta corrección y aplicada sobre `main`; la tanda (1) sigue sin publicar.**
> - Las compras eliminadas ya no cuentan.
> - Lo que piden los pedidos abiertos sin unidades vinculadas se descuenta. Ver [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md).
> - Pruebas:
>   - suite completa 73/73 archivos (795 pruebas);
>   - prueba nueva en `tests/pedidos-entrega-despachos.test.ts`;
>   - `tests/registros-eliminados.test.ts` se actualizó: una compra eliminada ya no suma «Próximamente» y vuelve a sumar al restaurarla.
> - Comprobado en la vista ficticia `http://localhost:3164/proximamente`.
> - Con los datos reales solo se hicieron consultas de lectura.

> **09/12/2026 — Entrega al cliente, checklist automático, seguimiento por despacho, vista compacta de compras, número #N y artículos internos (rama `codex/compras-importaciones`, local, sin publicar, sin push).** Detalle en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md), última sección.
> - Migración nueva `0034_pedidos_entrega_compras_numero` (tabla `internal_articles`, número de compra con secuencia, entrega al cliente en `order_tracks`). **No aplicada en Supabase.**
> - Errores corregidos en el informe de gastos: una compra eliminada seguía sumando; el envío e impuestos del tramo a Miami no se contaban; y con envío en el despacho a Argentina se perdía el envío propio de la compra.
> - Posible duplicado histórico en el respaldo `backups/tienda-20261206-215945` (solo informado, nada modificado): las compras `CO-35A28B8D30` (RMB) y `CO-9B32F4A693` (USD), «30th 3u TIENDA OFICIAL», tienen el mismo renglón (3 cajas 30th a 5.600). Las dos están como reventa y despachadas, y tienen fechas de compra a un día de distancia. Lo confirma el dueño.
> - Pruebas:
>   - `tests/pedidos-entrega-despachos.test.ts` 9/9 (13 escenarios);
>   - suite completa 794 pruebas bien; los archivos que fallaron por el plazo de cierre de la base pasaron al repetirlos;
>   - tsc y lint sin errores.
> - Capturas de escritorio y celular en `docs/capturas/entrega-despachos/`, tomadas de la vista ficticia `http://localhost:3164` (`vista-compras-3164-dev`). Sin capturas del «antes».

> **09/12/2026 — PUBLICADO en https://vasconcelo.shop (commit `92e5595`, pedido del dueño «Sí, publicalo»): «Próximamente» solo con unidades libres.**
> - Se publicó solo esa corrección, aplicada sobre `main`. La tanda de entrega/seguimiento/número de compra (`c5d73f2`) y los cambios del 06/12 (6) siguen sin publicar en `codex/compras-importaciones`.
> - Sin migraciones ni cambios en la base: solo código. `main` avanzó de `446591f` a `92e5595` sin reescribir historia.
> - Verificado sin sesión:
>   - `/proximamente` muestra 6 productos (Aura Seeker, OP-18, FB10, FB01, FB02, FB09) en lugar de 18;
>   - el inicio dice «Ver todos los próximos ingresos (6)»;
>   - inicio, sellados, fichas, carrito, mayorista directo y `/api/health` responden 200;
>   - `/admin/tienda` redirige a ingresar.
> - Pruebas antes de publicar (sobre `main` + la corrección):
>   - suite completa 72/73 archivos; `scripts.test.ts` falló por plazo y pasó al repetirlo (3/3);
>   - tsc y lint sin errores.

> **06/12/2026 (6) — «Pedido al proveedor» automático al asignar unidades (rama `codex/compras-importaciones`, local, sin publicar).** Sin casilla manual: el producto queda tachado al asignarle todas sus unidades desde una compra; parcial muestra «2/3 u. asignadas». La lista de pedidos muestra «2/3 pedidos». Las marcas manuales anteriores (en producción hay 68 líneas marcadas a mano sin unidades asignadas) se respetan como «Marcado a mano antes» y se pueden quitar. Sin migración. Pruebas: compras-listas-asignaciones, estado-mayorista y compras-miami-yen 20/20; tsc y lint sin errores; recorrido en la vista 3164 (asignar 1 de Storm Emeralda → «1/1 u. asignadas · Pedido al proveedor», tachado; lista «2/3 pedidos»).

> **06/12/2026 (5) — PUBLICADO en https://vasconcelo.shop (commit `75f40d5`, pedido del dueño «subilo»): la tanda (4) completa.** Respaldo verificado `backups/tienda-20261206-215945` (base completa y 34 fotos). Migración `0033` aplicada en Supabase: quedan 34 registradas y `cost_expenses` tiene `currency`, `amount_original_minor` y `manual_original_json`. Se conservan 27 ventas, 25 consultas y 5 gastos de compras. `main` avanzó de `adc9cb1` a `75f40d5` sin reescribir historia.
> - Verificado sin sesión: inicio, mayorista directo (ya sin «Hacer una consulta»), carrito y `/api/health` responden 200 (`ok`, base `ok`); `/admin/compras` redirige a ingresar; la API de la lista del proveedor sin sesión responde 401.
> - **No probado en producción:** el panel con la sesión del dueño ni la carga de una factura o lista real.

> **06/12/2026 (4) — Factura de Samurai, moneda en los gastos, mayorista directo por WhatsApp y contador mayorista (publicado en la entrada (5)).**
> - **Cargar compra desde la factura PDF de Samurai** (`/admin/compras` → «Registrar compra»): completa proveedor, fecha, número de pedido, productos (asociados al catálogo por código y nombre; lo que el dueño corrige se recuerda), precios en yenes y cargos (envío, DDP, MPF, comisión de pago) como gastos en yenes. No guarda nada hasta «Guardar compra»; al guardar, el PDF queda adjunto (privado). Controla que los renglones sumen el subtotal y que todo sume el total pagado, y avisa si ya existe una compra con ese número de pedido. El envío Japón → Miami que lleva esa compra entera propone ese envío y esos impuestos con la cotización de la compra. Sin OCR ni IA: solo lee el texto del PDF. Detalle en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md).
> - **Moneda en todos los gastos:** gastos de la compra (pesos, dólares o la moneda de la compra, también en reparto manual), gasto manual y plantillas mensuales de Contabilidad, gastos por pagar/pagados del resumen y de publicidad, y egresos pagados de una compra (pesos o dólares; en dólares con cotización escrita o la vigente). Los despachos ya tenían moneda. Migración nueva `0033_compras_gasto_moneda` (aditiva), **no aplicada en Supabase**.
> - **Mayorista directo:** sin «Hacer una consulta» (ni botones ni formulario); globo de WhatsApp en la esquina derecha (el botón «Volver al inicio» pasó a la izquierda); el pedido se envía con un solo botón y abre WhatsApp en la misma pestaña (funciona dentro de Instagram); al volver se ve el pedido y el botón para reintentar. El mínimo de cajas sigue igual.
> - **Contador en el menú «Mayorista»** y en la pestaña «Solicitudes»: solicitudes por aprobar + esperando WhatsApp (mismo criterio que la pantalla), se actualiza al navegar y cada minuto.
> - **Armar lista sin los tachados** (corrección del dueño): un producto marcado «Pedido al proveedor» en la ficha del pedido mayorista se ve tachado y ya no suma faltante en «Armar lista» (si todo el pedido está tachado, el pedido no aparece). `tests/compras-listas-asignaciones.test.ts` 7/7.
> - **Despacho a Miami o a Argentina**: el menú y la ficha de la compra hablan de destino («Despacho a Miami», «Despacho a Argentina»), no de «Japón → Miami», porque las compras de China también pueden pasar por Miami. En la ficha de la compra, «¿A dónde mandás esta compra?» con los dos botones. El aviso al cliente del primer tramo pasó de «Salió de Japón» a «Salió hacia Miami».
> - **Pegar lista del proveedor** (`/admin/compras` → «Registrar compra» → «Pegar lista del proveedor»): un renglón por producto como lo mandan («2x m6a 560», «op14 x3 95 c/u», «1 caja sv8a 72»). Lee cantidad, código y precio (en la moneda elegida en la compra; por unidad o total del renglón, con «c/u»/«total» por renglón), busca el código en el SKU del catálogo (caja por defecto, sobre si lo dice, idioma si lo dice) y completa los artículos. Lo que no encuentra o tiene más de un candidato queda para elegir (con botones de candidatos) y la elección se recuerda por código al guardar. Ignora saludos y renglones de total. No guarda nada hasta «Guardar compra». `tests/lista-proveedor.test.ts` 5/5; verificado en la vista local.
> - **Cargos de la factura a la vista** (corrección del dueño): al leer la factura se listan envío, DDP, MPF y comisión con su importe en yenes, y el desplegable «Envío, impuestos y otros gastos de esta compra» se abre solo (antes quedaba cerrado y parecía que no se cargaban). En la lista de compras cada compra muestra cargos y total en su moneda (la de la factura: JPY 16.938 · total JPY 65.982); en la ficha cada gasto se ve en su moneda original ≈ pesos.
> - **Solicitud de pedido mayorista en USD:** la lista muestra el total de cada solicitud en USD con su equivalente en pesos; en la ficha, el subtotal y el total acordado muestran USD y pesos, y si la solicitud se cotizó en USD el formulario de aprobación arranca en USD (pesos queda como alternativa). Mismo circuito de aprobación.
> - Recorrido en la vista local `http://localhost:3164` (datos ficticios): factura real cargada → 7 productos asociados sin corregir, 4 gastos en yenes, guardada con el PDF adjunto; segunda carga avisa «ya hay una compra con este número»; envío Japón → Miami con esa compra propone ¥7.292 de envío y ¥6.347 de impuestos con la cotización de la compra; landing con globo, sin consulta, pedido en un paso que abre WhatsApp; contador «1» en «Mayorista»; solicitud aprobada en USD (USD 386 ≈ $501.800). Se corrigió en el recorrido: cuentas que se mostraban «(ARS) (ARS)» y globo más chico en celular.
> - Pruebas: `tests/factura-moneda.test.ts` 9/9; `tests/mayorista-directo.test.ts` 22/22 (incluye el contador); costos, compras, importaciones, contabilidad/tarjetas, plantillas y ventas 74/74; tsc y lint sin errores.

> **06/12/2026 (3) — PUBLICADO en https://vasconcelo.shop (commit `9c847a6`): yenes, ruta Japón → Miami y menú (autorización expresa del dueño).** Respaldo verificado `backups/tienda-20261206-194027` (base completa y 34 fotos). Migraciones `0031` y `0032` aplicadas en Supabase: quedan 33 registradas. `import_purchase_suggestions` e `import_transit_parcels` tienen protección de filas y no se pueden leer desde la API pública. Se conservan 26 ventas y 24 consultas. `main` avanzó de `60c7b36` a `9c847a6` sin reescribir historia.
> - Despliegue confirmado: el CSS publicado contiene la clase nueva del panel (`13.5rem`) y ya no la anterior.
> - Verificado sin sesión:
>   - la tienda responde 200 (inicio, sellados, Cómo comprar, carrito, mayorista directo) y `/api/health` da `ok`;
>   - las rutas nuevas de Compras (`?vista=miami`, `despachos`, `lista`) redirigen a ingresar;
>   - la API de envíos sin sesión responde 401.
> - **No probado en producción:** las pantallas del panel con la sesión del dueño (no se usaron credenciales reales) ni la carga de compras o envíos reales.

> **06/12/2026 (2) — Yenes, ruta Japón → Miami → Argentina y menú reorganizado (rama `codex/compras-importaciones`, local, sin publicar, sin push).** Detalle en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md), sección «Yenes y ruta Japón → Miami → Argentina».
> - Compras en JPY; envíos Japón → Miami con salida y llegada; despacho a Argentina que junta varios envíos a Miami, compras de Miami y compras directas; costos por tramo en USD/JPY/ARS con cotización y reparto por unidad; costo del pedido con los dos tramos.
> - Pestañas en despachos, envíos a Miami y detalle de compra; menú del panel con 11 secciones.
> - Migración nueva `0032_compras_yen_miami` (aditiva), **no aplicada en Supabase** (se suma a la `0031`).
> - Pruebas:
>   - `tests/compras-miami-yen.test.ts` 3/3: compra en yenes con comisión, dos envíos a Miami más una compra de Miami en un mismo despacho, reparto por tramo, costo del pedido con los dos tramos, idempotencia y rechazos.
>   - tsc y lint sin errores.
>   - Suite completa: 47 archivos pasaron en la corrida general. Los otros 23 fallaron solo por plazos de conexión y de arranque de bases, con la máquina cargada por 9 vistas previas de otras sesiones y un render de video. Repetidos con `--maxWorkers=2`, pasaron 23/23 (381 pruebas).
> - Recorrido en la vista ficticia `http://localhost:3164`:
>   - envío a Miami con costos en yenes y dólares (verificación exacta);
>   - despacho a Argentina creado desde la pantalla que junta lo que estaba en Miami con una compra de Miami;
>   - costos USD con impuestos 0;
>   - pedido con envío $62.600 = $36.600 del tramo a Miami + $26.000 del tramo a Argentina;
>   - celular sin desborde.
>
>   Capturas en `docs/capturas/compras-miami/`. En la vista, la barra lateral cortaba «Compras e importaciones»: se ensanchó a 13,5rem. Ese ajuste no tiene captura posterior.
> - **Aprobado por el dueño (06/12/2026).** Sin publicar ni push hasta que lo pida.
> - `0031` y `0032` aplicadas en Supabase (ver entrada «06/12/2026 (3)»).

> **06/12/2026 — Compras: lista de compra, asignaciones a pedidos, reparto del despacho, eliminar compra y aviso de costos (rama `codex/compras-importaciones`, local, sin publicar, sin push).** Detalle en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md), sección «Lista de compra, asignaciones y reparto del despacho».
> - Bug A corregido: una compra abierta con unidades asignadas acepta subir de 6 a 7, y bajar mientras cubra lo comprometido; si no cubre, explica qué está vinculado.
> - Bug B corregido: «Revisar despacho» ya no queda gris sin motivo; marca el dato faltante. Reproducido y verificado en la vista con 14 u. de 2 compras.
> - Nuevo: «Armar lista de compra» con borrador único precargado y sugerencias; asignación de unidades desde el pedido con costo real; reparto del envío y de los impuestos por unidad con verificación; «En camino parcial»; eliminar o archivar compra; aviso de costo pendiente solo a más de 12 días, con lista filtrada.
> - Migración nueva `0031_compras_listas_asignaciones` (aditiva), **no aplicada en Supabase**.
> - Verificado: tsc y lint sin errores; `tests/compras-listas-asignaciones.test.ts` 6/6 (compra 6→7, lista, asignación, despacho de 14 u. con 6/14, viaje parcial, recepción, eliminar/archivar, ventas de 12 y 13 días, guardar dos veces sin duplicar); suite completa 765 pasan / 1 omitida (`fx.test.ts` falló solo por el tiempo de limpieza al correr todo junto y pasó 41/41 repetido solo).
> - Recorrido en la vista ficticia `http://localhost:3164` (configuración local «vista-compras-3164-dev», escenario `scripts/dev-compras-escenario.ts`): despacho creado desde la pantalla, reparto 6/14, pedido en camino parcial (escritorio y celular), lista de compra y borrador, aviso del inicio y lista filtrada, dependencias al eliminar.
> - Pendiente: aplicar la `0031` antes de publicar.

> **06/12/2026 — PUBLICADO en https://vasconcelo.shop (commit `72a8148`, `main` avanzada desde `cece360` sin reescribir historia), con autorización expresa del dueño.**
> - Respaldo verificado previo: `backups/tienda-20261206-004355`, base completa y 34 fotos. Hay además uno anterior, `-004306`, sin fotos.
> - Migraciones `0029` y `0030` aplicadas en Supabase; quedan 31 registradas. Las 13 tablas nuevas tienen protección de filas y no se pueden leer desde la API pública (anon ni authenticated). Se conservan 23 ventas y 23 consultas.
> - Verificado en producción sin registrar pedidos (el envío del pedido se bloqueó en la prueba):
>   - el banner 1 es Aura Seeker y está «Comprá por juego»;
>   - ficha con «Agregar al carrito» y «Comprar ya»;
>   - carrito lateral;
>   - resumen con productos, entrega y total;
>   - botón «Finalizar compra»;
>   - «Cómo comprar» con alias y CVU;
>   - las rutas nuevas del panel piden ingresar.
>
>   Capturas `produccion-*.png` en `docs/capturas/checkout-minorista/`.
> - **No probado en producción:** registrar un pedido real, subir un comprobante y las pantallas del panel con sesión del dueño (no se usaron credenciales reales).

> **06/12/2026 — Saldo por cliente y lote integrado para publicar (rama `codex/compras-importaciones`).** En `/admin/clientes`: la ficha muestra «Falta cobrar» y de qué operaciones; la lista tiene el resumen de clientes con saldo, la etiqueta «Debe …» y la vista `?deuda=1`. Ver [VENTAS-Y-PANEL-DIC-2026.md](VENTAS-Y-PANEL-DIC-2026.md), sección 9. Por pedido del dueño, este commit reúne el trabajo de Codex terminado en esta carpeta:
> - checkout minorista;
> - Cómo comprar;
> - banners con Aura Seeker primero y portada configurable;
> - compras y despachos agrupados con ingreso a stock y reservas;
> - Precios y stock con historial;
> - operaciones y facturación.
>
> Checkout minorista probado en el build local con datos ficticios: ficha, «Agregar al carrito», «Comprar ya», resumen con descuentos, «Finalizar compra», importe, alias y CVU, comprobante, «En revisión» y stock descontado con venta. Suite 759/760 (1 omitida). Producción tenía migraciones hasta la `0028`; el código necesita la `0029` y la `0030`.
>
> Quedan fuera del commit, a propósito:
> - `contenido-instagram/` (310 MB de material de redes);
> - `scripts/cargar-mayorista-*.ts` y sus JSON de costos (datos privados de costo);
> - la configuración local de vistas (`.claude/launch.json`, `tsconfig.json`, `next-env.d.ts`);
> - `.local` y `.env*`.

> **06/12/2026 — Ventas estilo tienda, cobro rápido, avisos, gastos recurrentes, buscador, panel en celular y pruebas al día (rama `codex/compras-importaciones`, local, sin publicar, sin push, sin commit, sin migraciones nuevas).** Detalle en [VENTAS-Y-PANEL-DIC-2026.md](VENTAS-Y-PANEL-DIC-2026.md). Sección nueva Ventas → «Todas las ventas» (`/admin/ventas/todas`): arriba lo que falta cobrar (cualquier mes), por mayor en dorado, día y subtotal en su moneda (USD o pesos). Cobro rápido desde esa lista y desde la bandeja de Facturación; avisos «Se está quedando colgado» en el inicio; plantillas de gastos mensuales; buscador en el encabezado; panel sin desborde a 390 px; productos con stock arriba en el panel. Corregido: la lista de respaldo (`src/db/portable.ts`) no incluía 14 tablas (cobros, comprobantes, cuentas, tarjeta, despachos, atribución) y la planilla `datos/precios-y-stock.csv` tenía el SKU viejo de Gem Pack Vol. 6. Verificado: tsc y lint sin errores; suite completa 758 pasan / 1 omitida (los 20 archivos que fallaron por tiempo al correr junto al build, repetidos solos: 313/313); recorrido en el build 3161 con datos ficticios. Capturas en `docs/capturas/tanda-ventas-dic/`.

> **05/12/2026 — Despachos por línea, contenido de la tienda, facturación, contabilidad y conciliación de tarjeta (rama `codex/compras-importaciones`, local, sin publicar, sin push, sin commit).** Detalle en [OPERACIONES-DIC-2026.md](OPERACIONES-DIC-2026.md). Migración nueva `0030_operaciones_despachos_facturacion` (solo aditiva, no aplicada a Supabase). Vista ficticia compilada: `http://localhost:3161` (configuración «vista-tienda-3161»; accesos en `.local/preview-pedidos-3161/acceso.txt`). Verificado: typecheck y lint sin errores; `tests/operaciones-facturacion-tarjetas.test.ts` 6/6 y suites tocadas (admin, importaciones, inquiries, costos) 94/94; recorrido contra la vista 33/33; contenido de la tienda publicado, descartado y restaurado en navegador; carrito White Flare «Caja». Suite completa: 716 pasan y 26 fallan en tests de contenido de catálogo (china, garantías, japon-cajas, colecciones, catalogo-bandai, precios-venta, mayorista-exportar) y `postgres-esquema`, ajenos a esta tanda (el catálogo no se tocó). Capturas antes/después: `docs/capturas/tanda-admin-dic/comparaciones/`. Pendiente: OCR/IA (no hay proveedor elegido), integración fiscal (no autorizada), aplicar 0030 en producción.

> **05/12/2026 — Tienda minorista: disponibilidad, buscador, ficha, checkout, inicio y Cómo comprar (local, sin publicar, sin push).** Aprovecha los cambios parciales previos (filtros de disponibilidad, búsqueda por códigos, juegos arriba en el inicio). (1) Grilla con «En stock» / «Próximamente» / «Por encargo» / «Disponibilidad a confirmar» y filtro «Solo en stock» como acceso visible; (2) buscador a la vista que encuentra nombre, SKU, código (SV9, «sv 9», OP-14, «op 14») y referencia en inglés; filas deslizables de Juego / Disponibilidad / Formato / Idioma en celular; los filtros se conservan al paginar, buscar y cambiar de juego; el encabezado busca en todos los juegos; (3) ficha con idioma, sobres, cartas por sobre, estado del sellado y referencia en inglés junto al precio («A confirmar» si falta) y aviso de variación entre ediciones; (4) resumen del carrito agrupado (Productos / Descuentos / Envío / Total) con «Total a pagar» en retiro y «Total de productos + envío aparte» en envíos; página de la compra con una acción principal por estado («Ver datos para transferir» → «Ver el seguimiento»); Cómo comprar reescrita con los tres recorridos reales; (5) inicio: corrección del dueño (05/12) — el banner de colecciones vuelve arriba (valor por defecto «arriba» del ajuste «Ubicación del carrusel» del panel, que se puede cambiar) y debajo «Comprá por juego» con íconos propios dibujados para la tienda (pelota roja y blanca, sombrero de paja, esfera naranja con estrellas, gema con destello; no son logos oficiales, `src/components/game-icons.tsx`); después los productos en stock; colecciones y grupo/redes más abajo. Orden del carrusel por defecto (pedido del dueño, 05/12): Aura Seeker → Dual Evolution (Dragon Ball) → The Azure Sea’s Seven (One Piece) → Storm Emeralda → 30th CELEBRATION → Abyss Eye → Inferno X; White Flare y Black Bolt salen del carrusel del inicio (siguen en sus páginas de colección). Un orden guardado desde el panel prevalece sobre este valor por defecto. Verificado en la vista 3152. Además, el bloque «Sumate al grupo» (WhatsApp e Instagram) quedó justo debajo del banner y antes de «Comprá por juego» (verificado en escritorio y celular). «Próximamente» salió del menú superior (la página `/proximamente` sigue existiendo y la sección del inicio se mantiene). Decisiones en [DECISIONES.md](DECISIONES.md). Vista previa ficticia: `http://localhost:3152` (configuración «vista-tienda-3152» de `.claude/launch.json`). Comparativas antes/después en `.local/comparaciones-tienda/` (ignorado por Git). Pruebas: `tests/busqueda-disponibilidad.test.ts` (nuevo) y suites de catálogo; verificación en navegador con `.local/verificar-mejoras-tienda.cjs` (resultado en `.local/comparaciones-tienda/verificacion/resultado.txt`). Se actualizaron los textos esperados de `resumen-envio` en tres pruebas e2e (no se corrió Playwright e2e completo). Verificado en navegador (23/23): búsqueda «OP-14», «sv 9», «Journey Together», filtro «Solo en stock» por teclado y conservado al cambiar de juego, ficha, resumen y recorrido por transferencia hasta «comprobante en revisión». **No verificado en navegador:** la etiqueta «Próximamente» (la base ficticia no tiene ingresos publicados; cubierto en vitest) y la etapa «pago confirmado». **Sin commit:** durante la sesión otra tarea modificó en esta carpeta banners, `public/images/banners/` y pruebas e2e de colecciones; para no mezclar trabajos se dejó todo sin commitear.

> **02/12/2026 — Meta: eventos del pedido mayorista (local, sin publicar):** `WholesaleOrderSubmitClick` (botón final validado, antes de la solicitud, aunque falle) y `WholesaleOrderSubmitted` (referencia confirmada por el servidor) en `/mayoristas/catalogo` y `/mayorista-directo`; `Lead` sin cambios. Solo canal, unidades e IDs; mismo píxel y consentimiento; fuera de la vista previa del admin; un fallo del píxel no lanza. Ver [META-EVENTOS-MAYORISTAS.md](META-EVENTOS-MAYORISTAS.md). Verificado: `tests/meta-mayorista-eventos.test.ts` + `tests/meta.test.ts` (11 pasan), typecheck y lint; recorrido Playwright con SDK simulado en la vista previa ficticia `PREVIEW_PEDIDOS_PORT=3142` (16/16: sin consentimiento, formulario inválido, fallo 500, doble clic con servidor lento, éxito, recarga, ambos canales, vista previa admin). **No probado contra Meta real** (requiere el sitio publicado y «Probar eventos»). Públicos y campañas: a revisión del dueño. La parte de `direct-wholesale.tsx` queda sin commit junto con el resto de la landing.

> **02/12/2026 (cuarta vuelta) — `/mayorista-directo`:** precios publicados válidos para menos de 10 cajas y «desde 10 cajas se negocia»; zona del comprador (CABA / alrededores / fuera de Buenos Aires) con entrega en mano «según la cantidad» solo en CABA y alrededores (validado en servidor); foto de cada producto en el resumen; aviso por correo al dueño (`ADMIN_EMAIL`, cola existente) y botón «Mandanos el resumen por WhatsApp» con el pedido escrito por el servidor (no se envía solo). `tests/mayorista-directo.test.ts`: 17/17. La vista previa acepta `PREVIEW_WHATSAPP_NUMBER` (número ficticio) para probar el botón. Detalle en [MAYORISTA-DIRECTO.md](MAYORISTA-DIRECTO.md). Sigue solo local, sin publicar ni commitear.

> **02/12/2026 (tercera vuelta) — `/mayorista-directo`:** corregida la barra fija de juegos que en escritorio se metía sobre «Tu pedido»; el catálogo se divide por **juego + idioma** (Pokémon japonés, Pokémon chino, One Piece japonés, One Piece chino, Dragon Ball japonés), ya no por serie/era, y dentro de cada sección se ordena por tipo sin subtítulos (cajas, cajas Slim, especiales/bundles, sobres; de la colección más nueva a la más vieja); grilla de 4 por fila en escritorio, 3 en tablet y 2 en celular. Verificado en la vista previa ficticia (puerto 3141) a 1280 y 375 px; capturas `v3-*`. `tests/mayorista-directo.test.ts`: 14/14. Sigue solo local, sin publicar ni commitear.

> **02/12/2026 (segunda vuelta) — Correcciones del dueño a `/mayorista-directo`:** rediseño (banner, «Cómo es el pedido», «La seña, en simple», preguntas frecuentes), precios en USD, catálogo por juego/categoría/colección/serie con One Piece y Dragon Ball (la vista previa ficticia ahora carga los precios mayoristas ya aprobados), ficha nueva. Detalle en [MAYORISTA-DIRECTO.md](MAYORISTA-DIRECTO.md). Verificado en la vista previa ficticia (puerto 3141): 73 productos (21 Pokémon japonés, 25 chino, 17 One Piece, 10 Dragon Ball), filtros por juego/categoría/colección, pedido mixto de 7 cajas (One Piece, Dragon Ball y Slim china) con total y seña en USD y seguimiento «Pedido recibido» en USD; capturas `v2-*` en `.local/capturas-mayorista-directo/`. `tests/mayorista-directo.test.ts`: 14/14. Sigue solo local, sin publicar ni commitear.
>
> **02/12/2026 — Landing mayorista directa `/mayorista-directo`, solo local y sin publicar:** catálogo para reventa sin cuenta desde reels/anuncios, con filtros por juego e idioma, Slim, tramos por cantidad, mínimo combinable de cajas, resumen editable (barra inferior en celular), consulta sin mínimo y pedido invitado idempotente con seguimiento privado firmado, seña del 10% con copiar alias/importe y comprobante. UTM guardados y visibles en el panel; métricas separan pedido enviado de seña confirmada. Migración nueva `0026_landing_mayorista_directa` (aplicar después de la `0025` en curso). Detalle, cómo confirmar la seña y pasos de publicación en [MAYORISTA-DIRECTO.md](MAYORISTA-DIRECTO.md). Pruebas: `tests/mayorista-directo.test.ts`.
>
> Verificado el 02/12/2026 en la vista previa ficticia (`PREVIEW_PEDIDOS_PORT=3141 npx tsx --conditions=react-server scripts/preview-pedidos.ts`, base descartable): pedido con 2 cajas rechazado (409); pedido de 6 cajas con doble clic → un solo pedido; seguimiento sin cookie ni enlace o con enlace falso → 404; panel con UTM y entrega; total acordado + etapa → seña exacta, copiar alias e importe; comprobante subido con el enlace (por `fetch`: el navegador integrado no elige archivos del disco) → «en revisión» sin instrucciones de pago; seña confirmada en el panel → seguimiento «Seña confirmada» con saldo $463.320; métricas: 1 pedido enviado y 1 seña confirmada. Consulta sin mínimo y cambio de precio: probados en vitest, no en navegador. Capturas en `.local/capturas-mayorista-directo/` (ignorado por Git). Suite completa (`npm run test`): 683 pasan, 22 fallan en 15 archivos ajenos a esta tanda (contenido de catálogo chino/japonés/Bandai, garantías, precios de venta y `postgres-esquema`, que compara contra el SQLite original y ya difería en otras 10 tablas). **Sin commit:** la rama tiene trabajo local de la tanda 0025 mezclado en `schema.ts`, el journal y `docs/`; conviene commitear ambas tandas juntas o separar a mano.

> **06/11/2026 — Precios mayoristas integrados y acceso por dominio propio, cambios locales:** desplegable de tramos en Precios y stock y editor de ficha; se retiró el formulario separado en Mayoristas. Catálogo ordenado con precios primero y pendientes al final. Detalle en [MAYORISTA-EN-PRODUCTOS.md](MAYORISTA-EN-PRODUCTOS.md). Autenticación preparada para los dominios propios con lista explícita y mensajes de error corregidos; falta publicación y configurar callbacks en Google (Chrome no respondió). Ver [GOOGLE.md](GOOGLE.md). Producción sin cambios.

> **06/11/2026 — Exportación mayorista a PNG/PDF, solo local:** botón «Generar imágenes» dentro del catálogo autorizado. Consulta precios actuales sin caché, respeta filtros y exporta únicamente productos con precio, en láminas de seis con foto, idioma, nombre, precio base USD, mínimo del tramo, fecha y referencia cambiaria. Marca de agua diagonal incorporada y PDF completo con todas las láminas. Mínimo de la base ficticia y de su generador actualizado a tres cajas; producción intacta. Guía: [EXPORTAR-MAYORISTA.md](EXPORTAR-MAYORISTA.md). Vista previa ficticia: `http://localhost:3130/mayoristas/catalogo`.

> **03/11/2026 — Revisión local mayorista:** el recorrido de pedidos usa los formularios de solicitud, aprobación, condiciones y tramos, y cubre desde el pedido hasta la llegada a Argentina. Se corrigieron etiquetas que podían apuntar a otro formulario al repetir campos en el panel. La vista ficticia está en `http://localhost:3012`, con accesos en `.local/preview-pedidos-3012/acceso.txt`. Las condiciones reales siguen pendientes según [DECISIONES-PENDIENTES-PEDIDOS.md](DECISIONES-PENDIENTES-PEDIDOS.md). La validación con Google, el proveedor de correo y Supabase Storage reales requiere el entorno aislado descrito en [PUBLICACION-PEDIDOS.md](PUBLICACION-PEDIDOS.md).

> **02/11/2026 — Seña, alias y comprobante (local, sin publicar):** el seguimiento de encargos y mayoristas desglosa el 20% del importe acordado y muestra el alias `vasconcelotiago` y el titular Tiago Vasconcelo Marostica cuando corresponde pagar. Descuenta pagos parciales, no vuelve a solicitar una transferencia en revisión y espera la llegada a Argentina para pedir el resto. Datos, verificaciones y límites en [TRANSFERENCIA-ENCARGOS.md](TRANSFERENCIA-ENCARGOS.md). Vista aislada adicional en `http://localhost:3011`, con accesos propios en `.local/preview-pedidos-3011/`; la de 3010 no se cerró ni se modificó. No hay migraciones nuevas ni cambios de producción.

> **02/11/2026 — Invitación al grupo de WhatsApp en el inicio (local, sin publicar):** bloque compacto debajo del carrusel, enlace nativo independiente de atención/pedidos, pestaña nueva con protecciones y sin apertura automática. Playwright selectivo 14/14; typecheck y lint sin errores (cuatro advertencias previas); capturas a 360/390/430/1440. Detalles y alcance de esta verificación en [GRUPO-WHATSAPP.md](GRUPO-WHATSAPP.md).

> **Continuidad en Codex — 02/11/2026:** el trabajo reciente se encontró en `vasconcelo-publicacion`, rama `feature/cuentas-pedidos-mayorista` (`e6b24c1` al comenzar). `kit-claude-pokemon` conserva una implementación anterior y no se modificó ni mezcló. Se reprodujo el desborde mayorista con una cuenta aprobada y cantidades: 546/390 en el fixture; 552/390 al reconstruir la geometría anterior con el catálogo real y datos ficticios. Causa: las etiquetas accesibles absolutas escapaban del contenedor de la tabla. Corregido con contención local y tarjetas móviles. Los resultados y límites de la continuación se registran en [CONTINUIDAD-PEDIDOS.md](CONTINUIDAD-PEDIDOS.md). Las afirmaciones anteriores de «sin desborde» no cubrían el catálogo autorizado en móvil. Verificación propia final: verify 592 correctas/1 omitida; Playwright completo más repetición del bloque admin, 634 escenarios cubiertos/9 omitidos; 48 capturas y cuatro casos extremos. Una expectativa antigua de aprobación se corrigió y el bloque admin pasó 19/19; los detalles y la falla original están en el informe.


> **02/11/2026 — Cuentas Google, pedidos y encargos, comprobantes, envíos agrupados, costos privados y catálogo mayorista (rama `feature/cuentas-pedidos-mayorista`, commits locales sobre `2d2ca08`, SIN push, SIN migración en Supabase real y SIN publicación; pendiente de revisión del dueño):** ver [PEDIDOS.md](PEDIDOS.md) (cómo funciona), [GOOGLE.md](GOOGLE.md) (qué falta configurar), [DECISIONES-PENDIENTES-PEDIDOS.md](DECISIONES-PENDIENTES-PEDIDOS.md) (lo comercial que falta definir) y [PUBLICACION-PEDIDOS.md](PUBLICACION-PEDIDOS.md) (plan de publicación y vuelta atrás, no ejecutado). **Migración nueva `drizzle/0004_pedidos_encargos_mayorista`** (solo agrega 18 tablas y la columna `inquiries.order_kind`; ensayada sobre una base descartable con datos previos). Los archivos `src/app/apple-icon.png`, `favicon.ico` e `icon.svg` siguen siendo del dueño y sin commitear (se verificó que ningún commit de la rama los incluye).
> **Pruebas ejecutadas sobre este código:** ver «Pedidos y mayoristas: pruebas y límites» al final de este archivo. **No se probó el OAuth real contra Google, ni correo real, ni Supabase Storage real.**

> **23/10/2026 — Cierre de pendientes de la auditoría (misma rama `fix/resiliencia-carga`, un segundo commit local, SIN push ni publicación):** corregida la causa de las solicitudes colgadas con la base caída (espera entre intentos de `postgres.js` de hasta 20 s compartida + sin plazo de consulta): ahora conexión 8 s, consulta 10 s con cancelación en el servidor y descarte de la conexión, recuperación sin reiniciar; 5 pruebas desactualizadas actualizadas al comportamiento aprobado; `global-error` disparado y comprobado; pestaña vieja → «La tienda se actualizó»; recuperación de imágenes en banners e inicio; arreglada una carrera de foco del carrito lateral (mía, anterior) y un defecto de idempotencia de invitados hallado con WebKit; mediciones sin regresiones. Detalle y límites: [CIERRE-PENDIENTES-AUDITORIA.md](CIERRE-PENDIENTES-AUDITORIA.md).

> **23/10/2026 — Recuperación ante conexiones lentas, cortes y errores de carga (rama `fix/resiliencia-carga`, un commit local sobre `af4c812`, SIN push ni publicación; pendiente de revisión del dueño):** cálculo de adicionales con estados de carga/éxito/error, plazo y «Reintentar» (selección conservada, respuestas viejas descartadas); validación del carrito y preparación de la consulta con plazo máximo y botones siempre liberados (la consulta no se reintenta sola; reintentar a mano es seguro por la clave de idempotencia); panel lateral operable desde el primer momento y con recuperación si falla su descarga; `error.tsx` y `global-error.tsx`; ilustración de reserva si una foto no se descarga; corregido el contador de cupos de sobres de la ficha. Sin cambios de precios, stock, promociones ni condiciones. Informe, método y mediciones: [RESILIENCIA-CARGA.md](RESILIENCIA-CARGA.md). `loading.tsx` se probó y se descartó por empeorar el LCP.

> **23/10/2026 — Next.js 16.4.1 y «Ver más» (rama `feature/adicionales-en-ficha`, commits locales, SIN push ni publicación; pendiente de aprobación del dueño):** actualización de seguridad de Next.js 16.4.0 → 16.4.1 en un commit propio (avisos GHSA-2464-fhr4-w9xw, GHSA-673q-mjm6-r5xr y GHSA-p3m5-59mp-jv5r; ver [SEGURIDAD-NEXTJS.md](SEGURIDAD-NEXTJS.md)). «Ver más» del selector de sobres probado con 15 opciones en una base aislada (servidor de pruebas «extra»): se corrigieron un desborde horizontal en 360 px con precios de 5 cifras y la desaparición de una opción al volver a 0 con la lista contraída. Verificación final: tsc, lint y catálogo sin errores; vitest 33 archivos / 509 pruebas; Playwright 227 (tienda de prueba) + 3 (WhatsApp) + 219 (panel y catálogo real) + 50 (consultas y promoción) + 7 («Ver más»), 0 fallas. Sin migraciones; producción no se tocó.

> **22/10/2026 — Adicionales en la ficha de la caja (rama `feature/adicionales-en-ficha`, commit local, SIN push ni publicación; pendiente de aprobación del dueño):** el selector de sobres con 10% OFF y de protección (sleeves/top loaders) está ahora en la ficha de cada caja, con desglose y validación del conjunto en el servidor antes de agregar. El carrito lateral conserva «Completá tu compra» como bloque secundario. Sin migraciones nuevas. Ver [PROMOCION-COMBO-Y-ACCESORIOS.md](PROMOCION-COMBO-Y-ACCESORIOS.md) (sección 7). Producción sigue en `0687e6a` con la migración 0003.

> **22/10/2026 — Promoción caja + sobres, accesorios y recomendaciones del carrito (rama `feature/combo-accesorios-recomendaciones`, commit local, SIN push, SIN migración en Supabase, SIN publicación; pendiente de aprobación del dueño):** promoción «Sumá hasta 5 sobres con 10% OFF por cada caja» configurable en `/admin/promociones` (apagada y sin selección por defecto), dos accesorios en pack de 5 con precio fijo en pesos y stock en packs (inicial 0), bloque «Completá tu compra» de hasta 3 sugerencias, recálculo siempre en el servidor, descuentos guardados en consultas y ventas. Migración propuesta: `drizzle/0003_accesorios_y_combo.sql` (solo `ADD COLUMN` con valores por defecto). Ver [PROMOCION-COMBO-Y-ACCESORIOS.md](PROMOCION-COMBO-Y-ACCESORIOS.md).

> **17/10/2026 — Consultas del dueño conectadas con ventas y stock (rama `feature/consultas-ventas`, commit local, SIN push ni despliegue ni migración en Supabase):** `/admin/consultas` (listado, detalle, métricas, consultas manuales, estados, notas, contacto confirmado a mano, convertir en venta, vincular venta existente, anulación y nueva conversión). Reutiliza `registerSale`/`voidSale` del sistema de ventas; vínculo en la tabla nueva `inquiry_sales`. Ver [CONSULTAS.md](CONSULTAS.md). **Migración `drizzle/0002_consultas.sql`** (solo agrega; producción tiene aplicadas 0000 y 0001 según lectura de `drizzle.__drizzle_migrations` del 17/10/2026; NO se aplicó la 0002). Teléfono opcional en el carrito. **Pruebas:** typecheck y lint OK · `vitest` completo OK (nuevas: `consultas` y `consultas-ventas`, con reintentos, pedidos simultáneos, falta de stock, vinculación, anulación y reconversión; `postgres-esquema` actualizado a propósito) · `admin-consultas.spec` (17 pruebas e2e con axe y celular, servidor/base propios :3104). El PostgreSQL de pruebas ahora se inicializa en UTF-8.

> **15/10/2026 — Correcciones de la tanda 7 (commit local, sin push):** (1) con retiro ya no figura «Envío a coordinar» (resumen: «No aplica: retiro»; el mensaje de WhatsApp omite la línea; con Andreani o moto vuelve la aclaración; vale también para el mensaje definitivo del servidor y el detalle de la consulta); (2) CLS del pedido en celular de 0,173/0,207 a 0 (ver [RENDIMIENTO-TANDA7.md](RENDIMIENTO-TANDA7.md)); (3) carrusel de banners **continuo** con transición horizontal (avance automático y flechas; último → primero hacia adelante, anterior desde el primero → último; sin banners duplicados, deslizado táctil que sigue al dedo, movimiento reducido respetado). No se tocó la ayuda del admin. Capturas en `docs/capturas/tanda7b/`.

> **15/10/2026 — Tanda 7 (rama `feature/carrito-ventas-rendimiento`, commits locales, SIN push ni despliegue; pendiente de revisión del dueño):** carrito lateral, nombre y apellido obligatorio, retiro único (Av. Rivadavia 14600), pagos sin «Coordinar por WhatsApp», negritas de subtotal/total en WhatsApp, Admin → Ventas con stock atómico e historial inmutable, avatar de «Mi cuenta» y mejoras de rendimiento. **Mayoristas: pendiente de definición del dueño (no se tocó).** Ver [VENTAS-Y-STOCK.md](VENTAS-Y-STOCK.md), [RENDIMIENTO-TANDA7.md](RENDIMIENTO-TANDA7.md) y el séptimo lote de `CLAUDE.md`. Pruebas ejecutadas sobre este código: typecheck y lint sin avisos, **405 pruebas de reglas** (PostgreSQL real) y **441 de recorrido** en navegador (escritorio y móvil emulados); capturas en `docs/capturas/tanda7/`. **Antes de publicar:** aplicar la migración `0001` en Supabase (`npm run db:migrate` con `DIRECT_URL`), conservar conexión de sesión 5432 y `DATABASE_POOL_MAX=1`, y revisar con el dueño. Desarrollo local: `npm run dev:db` (base separada, `.env.local` apunta ahí; las credenciales reales están respaldadas en `.local/backups/`).

> **14/10/2026 — Migración a Netlify + Supabase (rama `migracion/netlify-supabase`, preparada y NO publicada):** PostgreSQL + Storage, servicios asíncronos, respaldo/restauración y migración desde SQLite. Guía: [DESPLIEGUE-NETLIFY-SUPABASE.md](DESPLIEGUE-NETLIFY-SUPABASE.md), [CORREO.md](CORREO.md). Detalle de pruebas abajo en «Migración a Netlify + Supabase». Sin push, sin servicios creados, sin datos copiados fuera de esta computadora.

> **14/10/2026 (2.ª pasada móvil):** el aviso «Agregaste…» ya no tapa la barra inferior, prueba del carrusel estabilizada (114 corridas en estrés sin fallas), suite completa final 422 OK / 0 fallas, respaldo y restauración verificados en bases descartables (`scripts/verificar-respaldo.mjs`). Ver [MOVIL.md](MOVIL.md). Sin cambios de precios ni stock; sin push ni despliegue.

> **14/10/2026 — Optimización móvil:** derivados de 4 cajas renombrados `-closed-v2` (anti-caché), carrusel/encabezados/tarjetas/fichas compactados, barra inferior en fichas y carrito, campos ≥ 16 px. Ver [MOVIL.md](MOVIL.md) (medidas antes/después, límites). verify OK (318) y e2e 419 OK (+1 intermitente conocida). Sin cambios de datos, sin push ni despliegue.

> **14/10/2026 — Precios de venta y «En stock»:** 21 precios USD cargados (idempotente, `npm run precios:cargar`), acceso/sección/vista «En stock» con regla única `isInStock`, 6 filas sin ficha. Ver [PRECIOS-VENTA.md](PRECIOS-VENTA.md). verify OK (296 unitarias) y e2e completo OK (tras subir el contraste de dos textos de relleno del panel). Sin push ni despliegue.

> **14/10/2026 — Mejoras del admin, cotización y rendimiento:** filtros por formato/colección, stock bajo configurable, edición múltiple, subida de varias fotos, `kickRefreshIfDue` blindado, 19 escenarios de fallos de cotización verificados contra un build de producción, rendimiento medido (escritorio / móvil / móvil lento) y corregido (miniaturas, cartas, calidad de fotos), foto de Terastal Gathering mejorada. Ver docs/MEDICIONES.md, GUIA-ADMIN.md y GALERIAS-JAPONESAS.md. Sin reinicializar stock ni tocar precios.

> **14/10/2026 — Stock 0, «Sin stock», precio por sobre y foto de 151:** stock inicial 0 para todas las fichas (inicialización única con respaldo, `npm run stock:inicializar`), widget «Sin stock disponible» con consulta por encargo, «Sin stock» en tarjetas, precio equivalente por sobre en las cajas con sobres confirmados y foto de la caja cerrada de 151 (proveedor). Ver ADMIN.md y GALERIAS-JAPONESAS.md. verify (315 pruebas) y e2e completo (417) OK.

> **14/10/2026 — Seis cajas japonesas:** fichas, colecciones y precios (USD 120/115/136/195/130/317) de Terastal Festival ex, Ninja Spinner, Nihil Zero, The Glory of Team Rocket, Mega Symphonia y Pokémon Card 151; stock desconocido, fuera de «En stock». Catálogo: 50 fichas públicas. Ver PRECIOS-VENTA.md. verify (304 pruebas) y e2e OK.

> Aprobaciones del dueño: hito 1 (base estructural), 2 (base funcional), 3 y 4 aprobados. Hito 5 implementado: **entrega local completa, pendiente de la revisión final del dueño**. Imágenes finales y datos comerciales reales: pendientes y **sin bloqueo** para la aplicación local.

## Tanda 6 (14/10/2026, pendiente de revisión del dueño): administrador completo, precios USD/ARS y portadas del aniversario

Ver [ADMIN.md](ADMIN.md) (cómo entrar, cargar precios/stock/fotos), [COTIZACION.md](COTIZACION.md) (dólar blue, redondeo, antigüedad, modo manual), la sección «Tanda 6» de [IMPORTACION-CHINA.md](IMPORTACION-CHINA.md) y [PENDIENTES-DEL-DUENO.md](PENDIENTES-DEL-DUENO.md) §10. **Migración nueva `drizzle/0004_tanda6_usd_fx_media`** (solo agrega columnas y tablas; correr `npm run db:migrate`; los datos existentes se conservan). Sin push ni despliegue.
- **Hecho:** precio base en USD (decimales) con conversión central a pesos (dólar blue venta, múltiplos de $100, mitades hacia arriba) en catálogo, fichas, filtros/orden, carrito y consultas; cotización compartida cada 15 min (temporizador, renovación en pedido vencido, `/api/fx/refresh` con `CRON_SECRET`, `npm run fx:refresh`), última válida ante fallos, 24 h máximo, modo manual persistente; `/admin` con lista (idioma, USD, pesos, stock, estado, búsqueda y filtros, edición rápida, aviso de cambios sin guardar), editor de ficha (título, descripción, precio, stock cantidad/desconocido/por encargo, máximo, publicación, vista previa), fotos (subir, biblioteca, portada, orden, texto alternativo, quitar, restablecer), cotización y historial; instantánea de cotización y precio USD en cada consulta; cuotas con residuo repartido; portadas de Vol.2 (Totodile) y Vol.3 (Torchic); ficha nueva de **Bulbasaur como borrador**; +4 fotos de contenido en las cajas de Ogerpon.
- **Pruebas (ejecutadas sobre este código):** `npm run verify` OK (typecheck, lint, `catalog:check`, **287 pruebas de reglas**; nuevas: `fx.test.ts`, `media-gallery.test.ts`, `aniversario.test.ts` y la reescritura de `admin.test.ts`) · `npx playwright test` completo con build nuevo: **409 pasadas, 7 omitidas por diseño, 1 falla de tiempo** (`colecciones-autoplay`: el carrusel con reloj real se adelantó bajo la carga de la suite completa; **pasa sola: 19 pasadas**, sin relación con esta tanda) · e2e del panel (`admin.spec.ts`, 14 pruebas): acceso, cotización manual, edición rápida, carrito/consulta con cambio de dólar, editor, fotos válidas e inválidas (escritorio y móvil), historial, restablecer, ediciones simultáneas, mayoristas, accesibilidad y móvil · verificación manual de **persistencia tras reiniciar el servidor** (precio, USD y foto subida) · consulta real al proveedor (DolarAPI devolvió venta $1.550, publicada el 13/10 20:57 UTC; las pruebas usan cotizaciones sintéticas).
- **Capturas:** `docs/capturas/tanda6/` (`node scripts/capturas-tanda6.mjs`; valores y cotización de PRUEBA solo en bases descartables; sin desborde, imágenes rotas ni errores de consola).
- **Límites reales:** no hay cotización de **encargos** (solo precios de catálogo); los umbrales de antigüedad y el sentido del redondeo de la mitad son propuestas a confirmar; Bulbasaur sigue sin confirmar (envase de 9 tipos al azar); ninguna foto es del stock real; las fotos subidas viven en disco local (`uploads/`: incluirlas en los backups); sin lector de pantalla; el e2e completo no mide rendimiento.
- **Operación:** sin `ADMIN_EMAIL` el panel está cerrado; no se creó ninguna credencial compartida ni cuenta administradora de prueba (las pruebas registran cuentas temporales en bases descartables).

## Tanda 5 (13/10/2026, pendiente de revisión del dueño): nombres en inglés, sobres de 20 cartas retirados e inicio integrado

Ver [NOMBRES-INGLES.md](NOMBRES-INGLES.md) (tabla de nombres, fuentes, tipo de denominación y casos pendientes), la decimoquinta revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md` y la sección «Retirados» de [IMPORTACION-CHINA.md](IMPORTACION-CHINA.md). **Catálogo público ahora: 44 productos (16 japoneses + 28 chinos), 25 colecciones listadas** (8 ya retirados siguen en el catálogo para el historial). Capturas: `docs/capturas/tanda5/` (`node scripts/capturas-tanda5.mjs`). No hubo migración de base. **Pruebas (tanda 5, ejecutadas sobre este código):** `npm run verify` OK (typecheck, lint, `catalog:check`, **205 pruebas de reglas**; nuevas en `china.test.ts`: nombres en inglés, alias, retirados, cajas/kits no retirados, carrito viejo, panel) · `npx playwright test` completo: **408 pasadas, 7 omitidas por diseño, 0 fallas** (nuevo `colecciones-tanda5.spec.ts`; actualizadas las pruebas de conteos, títulos e inicio). Capturas sin desborde, imágenes rotas ni errores de consola. **Límites:** los nombres en inglés se contrastaron con fuentes comerciales/comunitarias (no oficiales; no es verificación oficial); sin lector de pantalla ni medición de rendimiento.

## Tanda 4 (13/10/2026, pendiente de revisión del dueño): mayoristas, encargos, promociones con caja, títulos en español y mejores fotos chinas

Ver decimocuarta revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md` y [POLITICAS.md](POLITICAS.md) (qué está confirmado, qué sigue pendiente y cómo configurarlo). Migración nueva `drizzle/0003_*` (tabla `wholesale_requests`, columnas `inquiries.discount_minor` e `inquiry_lines.fulfillment`): correr `npm run db:migrate`. 
**Pruebas (tanda 4, ejecutadas sobre este código):** `npm run verify` OK (typecheck, lint, `catalog:check`, **197 pruebas de reglas**; nuevas: `politicas.test.ts`, `encargos-y-mayoristas.test.ts` y bloques en `china.test.ts`) · `npx playwright test` completo: **390 pasadas, 7 omitidas por diseño, 0 fallas** (nuevas: `promos-encargos.spec.ts`, `mayoristas.spec.ts`, `colecciones-tanda4.spec.ts` y el caso de `/admin/mayoristas` en `admin.spec.ts`; se actualizaron las pruebas que describían el comportamiento viejo). Durante la tanda aparecieron 3 intermitencias de pruebas ya existentes y se corrigieron: lectura de miniaturas diferidas (`currentSrc` vacío), y un 500 del contador de uso ante un bloqueo momentáneo de SQLite (`rateLimited` ahora no rompe la petición). Capturas: `docs/capturas/tanda4/` (`node scripts/capturas-tanda4.mjs`; sin desborde, imágenes rotas ni errores de consola). **Límites:** no se probó con lector de pantalla ni se midió rendimiento (las pruebas son funcionales); la activación mayorista y la cotización de encargos **no están conectadas** a propósito; las fotos de 太晶盛聚 son de baja resolución.

## Tanda 3 (13/10/2026, pendiente de revisión del dueño): banner móvil, fichas, garantías por caja y cajas sin fondo blanco

Ver decimotercera revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`, [GARANTIAS.md](GARANTIAS.md) (investigación y tabla por caja) y [PENDIENTES-DEL-DUENO.md](PENDIENTES-DEL-DUENO.md) (lista final de lo que aporta el dueño, incluidas las fotos de stock necesarias por SKU). Capturas antes/después: `docs/capturas/tanda3/` (`node scripts/capturas-tanda3.mjs antes|despues`). Regeneración de las fotos de las cajas: `node scripts/colecciones/recortar-imagenes.mjs`.

**Pruebas (tanda 3):** `npm run verify` OK (149 pruebas de reglas; nuevas en `tests/garantias.test.ts`) · `npx playwright test` completo: **341 pasadas, 7 omitidas por diseño, 0 fallas** (nuevas en `colecciones-tanda3.spec.ts`: alturas del banner en 320/390/430, ficha móvil, desplegables por teclado, garantías, cajas sin fondo) · `release:check`: 12 bloqueantes, todos conocidos (marca/logo, datos legales, borrador legal, WhatsApp, precios y stock, permiso de imágenes, correo, hosting…): ninguno se ocultó.

## Vasconcelo, carrusel automático y catálogo chino (13/10/2026, pendiente de revisión del dueño)

Ver duodécima revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md` y el informe por ID en [IMPORTACION-CHINA.md](IMPORTACION-CHINA.md). **Catálogo real ahora: 52 fichas (16 japonesas + 36 chinas) y 26 colecciones.** Todo con precio y stock pendientes (compra deshabilitada). Pendiente de lo anterior: el artículo 1027185914261 (sin carpeta). Comando nuevo: `node scripts/colecciones/importar-chinos.mjs [carpeta]` (regenera las fotos desde Downloads). 
**Pruebas ejecutadas sobre este código (13/10/2026):** `npm run verify` OK (typecheck, lint, `catalog:check`, **137 pruebas de reglas**, 16 nuevas en `tests/china.test.ts`) · `npx playwright test` completo: **314 pasadas, 6 omitidas por diseño, 0 fallas** (incluye `colecciones-autoplay.spec.ts` con reloj simulado y `colecciones-china.spec.ts`, en escritorio y móvil) · `node scripts/capturas-vasconcelo.mjs`: sin desborde, sin errores de consola, sin imágenes rotas y el carrusel avanza solo y respeta la pausa (capturas `docs/capturas/vc-*`). `release:check`: 12 bloqueantes (se suma el permiso de uso de las fotos de proveedores). **Límites:** las 16 fuentes se revisaron desde las fotos guardadas (los enlaces de Tmall/Taobao piden login y no se consultaron); no se probó con lector de pantalla; las fotos son de proveedores sin permiso de uso concedido; Vol.3 y 宝石包 usan imágenes de presentación del proveedor.

## Fondos de fotos, banderas e importación china anterior (13/10/2026)

Ver undécima revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`. Verificado: typecheck, lint, `catalog:check`, 121 pruebas de reglas y 104 e2e (inicio, banners, colecciones, catálogo, etiquetas). Las 5 referencias de Tmall siguen sin verificar.

## Lote de colecciones japonesas (integrado, pendiente de revisión del dueño)
Detalle completo en [COLECCIONES.md](COLECCIONES.md). Resumen:
- **8 expansiones y 16 fichas** (caja y sobre separados). Precio y stock **pendientes en las 16**: «Precio a confirmar», sin compra con importe (el servidor responde 409 `pending_commercial`).
- **1174 cartas** con imagen: completas Black Bolt 174, White Flare 174, Heat Wave Arena 92, Inferno X 116, MEGA Dream ex 250, Abyss Eye 118; **parciales** Storm Emeralda 110 (faltan 071, 073, 075) y 30th CELEBRATION 140 (faltan 104–135 y 151). Sin tasas de aparición.
- 24 fotos de producto incorporadas (estado `reference`: **sin permiso de uso concedido**).
- El catálogo ficticio quedó solo para pruebas (`src/content/fixtures/demo/`, `CATALOG_FIXTURE=demo`).
- Planilla del dueño: `datos/precios-y-stock.csv` → `npm run precios:importar -- --write` (ver OPERACION.md).
- Pruebas sobre este código: `npm run verify` (typecheck, lint, catalog:check, **85 pruebas**) y `npx playwright test` (220 pasadas, 5 omitidas por diseño; incluye 50 del catálogo real en escritorio y móvil). Una falla de texto viejo (garantías) se corrigió y se volvió a correr. Capturas en `docs/capturas/col-*` sin desborde, sin errores de consola ni imágenes rotas (`node scripts/capturas-colecciones.mjs`, servidor en :3000).
- `release:check`: 11 bloqueantes (agrega precios/stock pendientes y permiso de imágenes).

## Etiquetas de colección/idioma y galerías con fuentes separadas (13/10/2026, pendiente de revisión del dueño)

Ver novena y décima revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`, `docs/GALERIAS.md` y `docs/FOTOS-A-TOMAR.md`.

## Banners por colección y carrusel (13/10/2026, pendiente de revisión del dueño)

Ver la octava revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`.

## Banner con identidad Pokémon (13/10/2026)

Ver la séptima revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`.

## Panel del dueño `/admin` (13/10/2026, pendiente de revisión del dueño)

Precio, stock, máximo por pedido y visibilidad desde la web, con historial y control de versiones. Solo el correo de `ADMIN_EMAIL` (sin configurar = cerrado). Detalle, límites y pruebas en [ADMIN.md](ADMIN.md). Migración `drizzle/0002_*` (tablas `product_overrides` y `product_audit`); correr `npm run db:migrate`.

## Inicio: banner, Cajas/Sobres/Packs y fotos recortadas (12/10/2026, pendiente de revisión del dueño)

Ver la sexta revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md`.

## Rediseño del inicio anterior (quinta revisión)

Categorías (Cajas/Sobres/Packs «Próximamente»), sección de las ocho expansiones y paleta esmeralda y oro; `lime` → `gold` en todo el sitio. Decisiones en `docs/CAMBIOS-HOME-Y-PAGOS.md`. Capturas en `docs/capturas/inicio-*`.

## Revisión de continuidad (12/10/2026, sin funciones nuevas)

Ejecutado sobre el estado final: `npm run verify` (typecheck, lint, catalog:check, 85 unitarias) OK · `npm run build` OK · `npm run smoke` OK contra el catálogo real (:3000) y contra un build con `CATALOG_FIXTURE=demo` (:3200, temporal) · `npx playwright test` completo: 220 pasadas, 5 omitidas por diseño, 0 fallas · 16 productos, 8 expansiones, 1174 cartas con su WebP, 24 fotos de producto con sha256 coincidente · ningún SKU tiene precio ni stock (todos pendientes; el servidor responde 409).
Correcciones: `smoke.mjs` ahora distingue catálogo real/de prueba (antes fallaba con el real); `next-env.d.ts` estaba commiteado apuntando a `.next-e2e-live` (rompía el typecheck en una copia limpia) → ahora apunta a `.next` y `tests/e2e/global-teardown.ts` lo restaura tras cada corrida e2e.

## Hito actual: 5 — Integración final y entrega local (terminado; esperando revisión final)

| Hito | Estado |
| --- | --- |
| 1 Proyecto + inicio responsive | Aprobado |
| 2 Catálogo, expansiones, ficha | Aprobado |
| 3 Carrito, consulta, WhatsApp | Aprobado |
| 4 Cuentas, favoritos, Mis consultas | Aprobado |
| 5 Integración final y entrega | **Implementado y verificado; esperando revisión final del dueño** |

**Aplicación local terminada ≠ lista para vender públicamente.** `npm run release:check` lista 13 bloqueantes (marca provisoria, datos legales, WhatsApp, catálogo e imágenes demo, entorno de producción, correo y hosting). Ver [PENDIENTES-PUBLICACION.md](PENDIENTES-PUBLICACION.md).

## Cómo arrancar
`npm ci` → `npm run db:migrate` → `npm run dev` (http://localhost:3000). Detalle y comandos: [README.md](../README.md). Operación diaria, WhatsApp, correo y backups: [OPERACION.md](OPERACION.md). Despliegue futuro: [DESPLIEGUE.md](DESPLIEGUE.md).

## Qué incluye
- Inicio, catálogo con búsqueda/filtros en URL, expansiones, fichas con galería, cartas, probabilidades (solo con evidencia), garantías y fuentes.
- Carrito en el navegador validado en el servidor (precios, cantidades, disponibilidad), entrega (Andreani, moto CABA/AMBA, retiro Ramos Mejía/Haedo), pago «a coordinar por WhatsApp», consulta guardada con referencia e idempotencia, WhatsApp (con modo demo sin teléfono, copiar y reabrir, resumen para pedidos largos).
- Cuentas opcionales: registro con confirmación de correo, ingreso/salida, recuperación de acceso, perfil, favoritos, «Mis consultas», asociación de consultas de invitado solo por cookie de sesión.
- «Cómo comprar», «Privacidad» y «Condiciones» (**borradores** identificados; datos legales sin inventar).
- Herramientas: `catalog:check`, `release:check`, `db:backup`/`db:restore`, `mail:last`, `smoke`, medición de rendimiento, capturas.

## Comandos útiles
`npm run dev|build|start|lint|typecheck|test|verify` · `npm run test:e2e` (requiere `npx playwright install chromium`; levanta dos servidores aislados en :3100 y :3101 con base y correo temporales) · `npm run catalog:check` · `npm run release:check` · `npm run db:migrate|db:backup|db:restore` · `npm run mail:last` · `npm run smoke` (contra un servidor ya iniciado) · `node scripts/rendimiento.mjs` · capturas: `node scripts/capturas.mjs`, `capturas-paginas.mjs`, `capturas-carrito.mjs` (servidor en :3000) y `capturas-cuenta.mjs` (servidor propio en :3200, ver cabecera del script).

## Pruebas ejecutadas (hito 5, sobre el código final)
- `npm run verify`: typecheck, lint, catalog:check y **63 pruebas de reglas** (catálogo, consultas, WhatsApp, cuentas, backup/restauración, correo no disponible en producción, y **ejecución real de los scripts** db:migrate/backup/restore, catalog:check y release:check).
- `npm run test:e2e`: **170 pruebas** de recorridos y accesibilidad en escritorio y móvil + modo WhatsApp (catálogo, carrito, cuentas, recorridos completos, enlaces del inicio/cabecera/pie, axe sobre 18+ pantallas), ahora sobre el **build de producción**. Corrió limpia 4 veces seguidas, y también en una copia limpia del repositorio.
- `npm run build` sin advertencias; prueba de humo (`npm run smoke`) contra el servidor de desarrollo y contra el **build de producción**.
- Rendimiento medido sobre el build de producción (ver [RENDIMIENTO.md](RENDIMIENTO.md)): dentro de presupuestos; CLS 0.
- Capturas finales en `docs/capturas/` (1440, 390 y 320 px) sin desborde horizontal.
- Reproducibilidad: en una **copia limpia** del repositorio (`git clone` → `npm ci` → `db:migrate` → `verify` → `build` → prueba de humo contra `next start` → backup con el servidor encendido → restauración → `test:e2e`) todo pasa. Esa prueba encontró dos fallas reales, ya corregidas: `npm ci` intentaba compilar better-sqlite3 (ahora `.npmrc` con `ignore-scripts`) y `db:backup`/`db:restore` no arrancaban por un `await` de nivel superior (ahora hay pruebas que ejecutan los scripts de verdad).

## Sobre el fallo intermitente de pruebas (revisado en el hito 5)
Había causas reales (no un problema de tiempos), corregidas **sin subir tiempos de espera**:
1. **Clics antes de que React tomara el control de la página** (hoja de filtros, favoritos): las pruebas esperan una condición observable de la aplicación, `data-hydrated="true"` en `<html>` (`src/components/hydration-marker.tsx`), en lugar de «networkidle» o tiempos.
2. **Compilación en frío del modo desarrollo** con varios navegadores en paralelo (el 404 de producto en móvil): un `globalSetup` calienta todas las rutas esperando a que respondan antes de empezar.
3. **Carga lenta del modo desarrollo** al crecer la suite (más de 160 pruebas en paralelo sobre dos servidores de desarrollo): las pruebas ahora corren sobre el **build de producción** (sin compilación bajo demanda), con `MAIL_TRANSPORT=local` solo en esos servidores de prueba.
4. **Un corazón de favoritos que se podía tocar antes de saber si había sesión** (mandaba a ingresar aunque la persona ya hubiera entrado): ahora el botón espera a conocer el estado de la sesión. También se corrigió el orden de favoritos creados en el mismo milisegundo (error real encontrado por una prueba).
Además, cada acción que cambia datos espera la respuesta del servidor antes de recargar (`waitForResponse`), y se revirtió el `expect.timeout` global de 10 s que se había agregado.

## Pendientes / límites (resumen; lista completa en PENDIENTES-PUBLICACION.md)
- Imágenes finales (6 del inicio + 3 por SKU) y catálogo/datos comerciales reales: pendientes, sin bloqueo local.
- Correo: solo transporte local. **En producción sin proveedor, registro y recuperación aparecen como «no disponibles»** (503 explícito; no se simula ningún envío).
- WhatsApp: sin número real (modo demo). El modo con número se probó solo con destino interceptado; no se envió ningún mensaje real.
- No hay hosting, dominio ni servicios contratados; nada se publicó.
- Sin prueba con lector de pantalla; sin Lighthouse (no pudo ejecutarse en este entorno): el rendimiento se midió con Chromium/Playwright.
- Un solo servidor (SQLite); sin cambio de correo ni baja de cuenta; cartas paginadas en el navegador.
- Git: identidad existente (tiagovasmar); sin remoto `origin`, solo commits locales.


## Migración a Netlify + Supabase (14/10/2026)

**Hecho (código):** esquema y migración PostgreSQL (`drizzle/`), `src/db/{client,lock,portable,backup,sqlite-import}.ts`, servicios asíncronos, Better Auth con adaptador pg, Storage (`src/server/storage.ts`), correo (`src/server/mail.ts`), cotización sin temporizador, `netlify.toml`, `.env.example`, scripts `db:migrate`, `db:backup`, `db:restore`, `db:migrar-sqlite`, `admin:crear`, `storage:probar`, `pg:test`.

**Comandos útiles:** `npx vitest run` (arranca un PostgreSQL real descartable solo), `npm run db:migrar-sqlite -- --origen … --uploads …` (revisión previa), `npm run db:backup`.

**Pruebas ejecutadas sobre este código (PostgreSQL 18 real, local y descartable):** typecheck OK · lint OK (incluye no-floating-promises) · `catalog:check` OK · `vitest`: 26 archivos, 371 pruebas OK (nuevas: `postgres-esquema`, `postgres` (concurrencia, transacciones, cascadas, enteros grandes), `sqlite-migracion` (incluye ensayo con la copia real del dueño), `storage`, `auth-pg`, `admin-rutas`; reescritas `backup` y `scripts`) · build de producción sin base configurada OK · **recorrido e2e completo (Playwright, builds de producción + PostgreSQL real por servidor): 415 pasadas, 9 omitidas por diseño, 6 fallas en la primera corrida**: 4 eran pruebas que abrían el SQLite directamente (convertidas a PostgreSQL y vueltas a correr: pasan), 1 es el carrusel con reloj real que ya era intermitente bajo carga (pasa sola) y 1 (`Bajo stock` del panel) falló una vez bajo carga y pasó al repetirla sola: no se investigó más, queda anotada como intermitente a vigilar.

**Límites reales / pendientes:** (1) Storage se probó contra un servidor local que imita la API, NO contra Supabase: falta `npm run storage:probar` con un bucket real. (2) Nada probado en Netlify ni con Supabase real (conexión por pooler, SSL, límites). (3) Correo real no probado y sin remitente válido: registro público deshabilitado. (4) La verificación de origen de Better Auth no es observable bajo Vitest (se omite en NODE_ENV=test): se mira en el recorrido e2e. (5) Límite de cuerpo de las funciones de Netlify y qué pasa al agotar los créditos: no confirmados en la documentación consultada. (6) Las sesiones locales no se migran. (7) Falta la revisión visual móvil de la vista previa publicada (no hay vista previa publicada).


## Velocidad de carga (23/10/2026, rama `perf/velocidad-de-carga`)

Informe completo: `docs/VELOCIDAD-DE-CARGA.md`. Una consulta por página en vez de cinco, `zod` fuera del navegador (carrito 214 → 181 KB de JS), fotos fuera de pantalla diferidas (se piden a 400 px; los banners del carrusel no). Medición intercalada en laboratorio local: en móvil lento el inicio queda interactivo ≈28 % antes y el catálogo ≈37 % antes; la ficha de producto en red lenta **no mejora** (limitada por ancho de banda). Escritorio: dentro del ruido. Probado: `npm run verify` (543 OK, 1 omitida) y Playwright completo con WebKit (625 OK, 9 omitidas por diseño, 0 fallas); 0 desbordes en 360/390/430/1366. Limitaciones: laboratorio, no un iPhone ni el hosting; fotos diferidas con alternativa `<noscript>` (probada con y sin JavaScript); no medido contra Supabase real. Sin push ni despliegue. Los archivos `src/app/apple-icon.png`, `favicon.ico` e `icon.svg` siguen siendo del dueño y pendientes (no incluidos en el commit).

## Pedidos y mayoristas: registro de Claude anterior a la continuación (02/11/2026)

Detalle funcional: [PEDIDOS.md](PEDIDOS.md). Capturas: `docs/capturas/pedidos/` (si existe; ver «Vista previa local» abajo).

**Ejecutado sobre este código (PostgreSQL real y descartable; nada contra Supabase real):**
- `tsc --noEmit`, `eslint .` y `npm run catalog:check`: sin errores.
- `npx vitest run`: **45 archivos, 592 pruebas pasadas, 1 omitida por diseño, 0 fallas.** Nuevas: `pedidos` (19: etapas, pago separado de la logística, idempotencia, comprobantes duplicados/falsos/pendientes, incidentes y reintegros, envíos agrupados, entregas parciales, avisos con fallo y reintento sin duplicados, acceso de cuentas e invitados, vista de la cliente sin datos internos), `reposicion` (6), `costos` (10: reparto exacto de gastos, costo histórico inmutable ante reposiciones, «Costo pendiente», cobrado ≠ facturado ≠ ganancia), `mayorista` (10: acceso solo con cuenta aprobada, catálogo que no se abre sin condiciones, tramos, mínimos, «A cotizar», pedido idempotente que no toca el stock), `google` (6) y `migracion-0004` (ensayo sobre una base con datos de la 0003). Se actualizaron `politicas`, `encargos-y-mayoristas` y `postgres-esquema` (el 30% y el «revisión apagada» ya no existen).
- Recorrido de punta a punta del servidor «pedidos» (:3109, build de producción, `tests/e2e/pedidos.spec.ts`): **9 de 9** — encargo completo con comprobante en almacén privado y aislamiento entre personas (otra cuenta, anónimo, enlace inventado y operaciones del panel: 404/401/403), pedido de invitado con enlace privado, «Avisame cuando vuelva», catálogo mayorista (cuenta sin aprobar, aprobada con catálogo cerrado, abierto, mínimo y pedido), costos y panel inaccesibles para clientes, **sin desborde horizontal a 360, 390 y 430 px** (cliente y panel) y **axe WCAG A/AA** sin violaciones en cliente y panel. Este recorrido encontró y se corrigieron: una función compartida mal ubicada en un módulo de cliente (500 en el ingreso), un selector obligatorio del panel que enviaba vacío y textos de bajo contraste.
- Regresión de pruebas de recorrido existentes que tocan lo modificado (servidores «demo» y «admin»: `mayoristas`, `cuentas`, `a11y`, `promos-encargos`, `admin`): 116 pasadas, 2 omitidas y 3 fallas en la primera corrida — 2 eran textos del 30% que ya no existen (pruebas actualizadas) y 1 necesitaba el servidor «real» que esa corrida no levantó; repetidas esas pruebas con los tres servidores (demo, real y admin): 5 de 5 pasadas.

**NO ejecutado / límites reales:**
- No se ejecutó el Playwright completo de todos los servidores (≈600 pruebas) ni WebKit sobre esta tanda; solo los grupos indicados.
- **OAuth real con Google: no probado** (sin credenciales); solo la lógica de vinculación con el servidor de tokens simulado. **Correo real: no probado** (transporte local de archivos; sin remitente verificado). **Supabase Storage privado real: no probado** (almacén local en pruebas; el cliente HTTP del bucket privado no se ejercitó contra Supabase). Netlify: sin vista previa.
- **Rendimiento: no se midió** en esta tanda. Por diseño no hay cambios en el camino del inicio ni del catálogo; la ficha agrega un componente solo en productos agotados y la cuenta suma una consulta por lista. Falta una medición real con `scripts/rendimiento.mjs` antes de publicar.
- No hay prueba con lector de pantalla. La guía de marca de Google (logotipo «G») está pendiente.
- Los avisos solo llegan a cuentas con correo verificado; los invitados no reciben correos.
- Las notificaciones y correos de pruebas son archivos locales: nada se envió a ninguna persona real.

## 02/12/2026 — /mayorista-directo: catálogo nuevo, carrito y entrega (local, sin publicar)
- Corrección del dueño: **se quitó «Comprar ya»** y **se volvió al circuito de pago mayorista de siempre**. El pedido NO fija importe ni pide seña: la tienda confirma disponibilidad e importe y recién ahí el cliente transfiere la seña del 10% y sube el comprobante desde su seguimiento. El flujo de «pagar al crear el pedido» era para compras minoristas de stock propio, no para mayoristas.
- Ficha: «Agregar al carrito» suma 1 y después la ficha muestra la cantidad (−/+) que edita el carrito directamente (se corrigió el desborde del selector).
- Se conservan: tres entregas solo por selección (envío / retiro / punto de encuentro CABA, localidad o zona opcional), «Enviar pedido por WhatsApp» en la pantalla final, aviso de 10+ cajas que se negocian, costo de envío que carga el admin (`/admin/pedidos/{ref}`), vista previa admin `/admin/mayorista-directo`.
- Probado: tests/mayorista-directo.test.ts + pedidos (43/43); navegador escritorio (1700 px) y celular (375 px).
- Base local: `vasconcelo_dev` se recreó en UTF-8 (estaba en WIN1252 y rechazaba «≈»); la original quedó como `vasconcelo_dev_win1252_respaldo`. `scripts/mayorista-directo-local.ts` publicó precios aprobados existentes y abrió reglas de PRUEBA (mínimo 3) solo en local.
- Migración 0027 (shipping_cost_minor) aplicada SOLO en local; no aplicar a Supabase sin aprobación.
- Pendiente: número de WhatsApp de la tienda sin configurar (sin él no aparece el botón de WhatsApp); decidir si el flujo de pago inmediato con comprobante se implementa en la tienda minorista.

## 02/12/2026 — Minorista: «Comprar ya» y transferencia con comprobante (local, sin publicar)
- Decisión del dueño: el flujo «Comprar ya» + transferir al terminar + comprobante es para la tienda MINORISTA de stock propio (no mayorista). Detalle en `docs/PEDIDOS.md` (última sección).
- Probado: tests/minorista-transferencia.test.ts (nuevo) + combo + mayorista-directo; navegador: Comprar ya conserva el carrito, pedido por transferencia muestra total/alias/comprobante, comprobante subido queda en revisión.
- Límite local: el inicio de sesión de `.env.local` está configurado para el puerto 3200, así que el panel no se pudo abrir en el servidor del puerto 3000; se verificó en la vista desechable (3141).
- Verificado en la vista desechable 3141 (con número de WhatsApp ficticio): Comprar ya → retiro + transferencia → pedido guardado; comprobante subido (por `fetch`) → panel con nombre, entrega, pago y «1 comprobante en revisión» → «Confirmar ingreso» pago total con ese comprobante → comprobante «Aceptado» y la clienta ve «Pago completo confirmado». Corregido en esa revisión: con WhatsApp configurado el carrito saltaba directo al chat sin mostrar la transferencia, y el encabezado seguía diciendo «Falta tu transferencia» con el pago confirmado.
- Suite completa: las fallas que quedan son las ya conocidas (contenido de catálogo y `postgres-esquema`); los «Hook timed out» de la primera corrida pasan al repetir esos archivos.
- Pendiente del dueño: política si el stock se agota entre la transferencia y la revisión.

## 02/12/2026 — Compra minorista tipo tienda + ajustes de la landing mayorista (local, sin publicar)
- Ficha: cantidad, «Agregar al carrito» y «Comprar ya» apilados y del mismo ancho.
- Carrito: con transferencia y solo stock propio, botón «Finalizar compra» (no abre WhatsApp); página de la compra con «¡Gracias! Falta tu transferencia», 3 pasos, total + alias + comprobante arriba (etapas del envío plegadas) y WhatsApp solo para dudas.
- Subir el comprobante descuenta el stock (venta automática `comprobante-<id>`, una vez por pedido); el panel del pedido lo muestra («Stock descontado… venta VT-…», «Stock sin descontar» o aviso si se rechazó el comprobante). Detalle en `docs/PEDIDOS.md`.
- Mayorista directo: «Hacer pedido» deshabilitado hasta el mínimo; 3 fichas por fila en celular; barra del carrito nueva; botón «Volver al inicio». Detalle en `docs/MAYORISTA-DIRECTO.md`.
- Pruebas: `tsc` y lint OK; vitest focalizado (minorista-transferencia con 4 casos de stock, mayorista-directo, pedidos, consultas-ventas, ventas, inquiries, combo-pedidos): 143 OK. Navegador (vista 3141, celular 375 y escritorio 1280): ficha apilada, Comprar ya → Finalizar compra → página de pago, comprobante → stock 10 → 9 con venta VT-95ZFHKUA y aviso en el panel; landing con 3 por fila, barra, botón deshabilitado con 2 cajas y habilitado con 3, «Volver al inicio».
- No corrido: suite e2e de Playwright (se actualizaron los selectores del botón en `tests/e2e` para aceptar «Finalizar compra»; algunos recorridos con transferencia pueden necesitar ajuste porque ya no abren WhatsApp).

## 02/12/2026 — Pedidos mayoristas: pestañas por saldo y etiqueta de logística (local, sin publicar, sin commit)
- `/admin/pedidos?tipo=mayorista`: pestañas **Pendientes / Finalizados** por saldo del cliente (solo pagos confirmados; total = acordado + envío al cliente en la landing directa) y etiqueta interna **Próxima entrega / En camino / Sin despachar / Sin pedir al proveedor**. La ficha del pedido muestra la misma etiqueta junto a «Costos y resultado». Reglas y fuentes en `docs/PEDIDOS.md` (última sección). Sin migración: todo se deriva al leer.
- Código: `src/features/pedidos/estado-mayorista.ts` (reglas puras), `wholesaleLogisticsFacts`/`wholesaleOrderLogistics` en `src/features/pedidos/service.ts`, `src/app/admin/pedidos/page.tsx`, `src/components/admin-wholesale-order.tsx`.
- Probado: `tsc` y eslint de los archivos tocados OK; vitest `estado-mayorista` (6, nuevo), `pedidos`, `registros-eliminados`, `mayorista-directo`: 54/54 OK. Navegador (vista desechable 3146, datos ficticios sembrados con `.local/estado-mayorista/sembrar.ts`): A sin pago y B con seña en Pendientes; C con saldo pagado en Finalizados y «Sin despachar»; D pasó en la interfaz Sin pedir → Sin despachar (pago de producto) → En camino (envío) → Próxima entrega (aduana). Escritorio 1366 y celular 375 sin desborde de página.
- No corrido: Playwright e2e. Sin commit porque los archivos tocados ya tenían cambios previos sin commitear de otras tandas.

## 25/12/2026 — Código de la colección en los títulos (sin publicar)

Ver `docs/NOMBRES-INGLES.md`. Batería completa con el cambio: solo fallaron cuatro pruebas que esperaban el título anterior; se actualizaron y pasan. Prueba nueva: `tests/titulos-codigo.test.ts`. Revisado en pantalla con datos de ejemplo: inicio, sellados, ficha, panel, mayorista directo y búsqueda por código, en compu y celular, sin títulos cortados. No se corrieron las pruebas e2e ni la compilación de producción.

## 25/12/2026 — Subdespachos desde Miami e impuestos opcionales (sin publicar)

Ver `docs/SEGUIMIENTO-DESPACHOS.md`. Sin migración. Batería completa: 1095 aprobadas, 1 omitida; tipos y estilo sin errores. Recorrido en pantalla con datos de ejemplo: llegada a Miami, un despacho con parte de las unidades y otro con el resto. Falta la compilación de producción.

## 25/12/2026 — Publicado en vasconcelo.shop

Con autorización del dueño se publicó hasta `b6c3bf1`: Precios y rentabilidad, historial de costos y Excel, Inicio con selector de mes, En qué invertir, Despachos unificados, códigos en los títulos y subdespachos desde Miami. Esto reemplaza los «sin publicar» y «falta la compilación» de esas entradas. Sin migraciones. La compilación de producción se probó antes en local (tienda y panel). En la web real se revisaron inicio, sellados, búsqueda por código, una ficha, singles y mayorista directo; el panel real no se abrió porque pide la cuenta del dueño.
