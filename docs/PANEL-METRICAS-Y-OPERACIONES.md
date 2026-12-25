# Métricas, costos automáticos y herramientas del panel (17/12/2026)

Pedido del dueño: métricas de la tienda (clics por publicación, agregados al carrito, artículos más clickeados), costos automáticos que se sumen al beneficio, presupuesto rápido con los alias de cobro, y las opciones 2 (precios y rentabilidad), 5 (inicio del panel más útil), 6 (control físico) y 7 (mejoras de marketing) de la lista de propuestas.

Rama `feature/compras-ia-singles`, **solo local**. Migraciones `0043_metricas_tienda` y `0044_conteo_fisico` **sin aplicar en Supabase**.

## 1. Métricas de la tienda (`/admin/marketing/metricas`)

- Eventos: página, aparición de producto, clic, ficha abierta, agregado al carrito, llegada al carrito y envío de pedido o consulta. Tabla `store_metrics` (RLS, sin permisos para `anon`/`authenticated`).
- **Solo con consentimiento** («Cookies» → «Solo métricas» o «Aceptar»). Se respetan Do Not Track y Global Privacy Control; los bots se descartan. Las visitas del administrador no cuentan.
- Identificador aleatorio por navegador, convertido en el servidor en un hash que cambia cada día: no se vincula con cuentas, correos, búsquedas ni URL completas. Los eventos se depuran a los 90 días. Política de privacidad actualizada. La medición interna **no** se envía a Meta.
- Cada navegador cuenta una vez por día en cada etapa del embudo; clics, vistas y apariciones repetidas se muestran aparte.
- Las ventas del panel incluyen todos los canales: no se atribuye una venta de mostrador o WhatsApp a una visita web.
- Filtros: período (hoy, 7, 30 y 90 días), orden por clics, carritos, ventas o avisos de reposición, y «Clics sin agregados». Se pueden marcar hasta nueve productos para armar una historia o un collage.

## 2. Costos automáticos

- En cada despacho (Japón → Miami, Miami → Argentina o directo), **el envío se reparte según el tamaño de cada producto** (decisión del dueño, 23/12/2026; reemplaza el reparto por unidad) y **los impuestos según el valor de compra** de cada renglón. Si un despacho viejo tiene líneas sin compra asociada, los impuestos vuelven a repartirse por unidad (no se mezclan pesos con cantidades).
- El cierre de la compra y el resultado del pedido usan **el mismo reparto, al centavo** (`shipmentSplits`).
- Al confirmar la compra se completa el costo promedio de las ventas asignadas a esa compra que no tenían costo, sin pisar un costo histórico ya guardado, y se actualiza el costo de los singles vendidos.
- Prueba: caja de 800 + dos sobres de 100, envío 32 e impuestos 50 → caja 30 de envío y 40 de impuestos; sobres 2 y 10 en total. Promedios finales: caja 870, sobre 106.

## 3. Presupuesto rápido (`/admin/ventas/presupuesto`)

- Cliente opcional (también desde la lista de clientes), productos con buscador, cantidad y precio editables, moneda USD o pesos, descuento y envío.
- El mensaje incluye el alias en pesos `vasconcelotiago`, el alias en dólares `vasconcelotiagousd` y el titular Tiago Vasconcelo Marostica, y pide confirmar disponibilidad antes de transferir.
- Se copia con un botón: **no se envía solo, no registra venta y no reserva stock**.

## 4. Precios y rentabilidad (unificada el 25/12/2026 en `/admin/productos/costos`)

- **Costo (24/12/2026):** el mismo promedio de «Costos» cuando tiene todos los importes; si no, el cargado a mano; si no hay ninguno, queda pendiente y dice qué falta. Cada carta usa el costo de su renglón de compra, rotulado «hasta ahora» mientras falte un importe (`src/features/costos/profit.ts`).
- Formato de planilla, USD arriba y pesos abajo. Muestra venta simulada con descuento, ganancia unitaria, margen sobre la venta y sugerido en USD (costo ÷ (1 − margen objetivo), redondeado hacia arriba al dólar).
- Los productos sin costo muestran «Pendiente» y no suman ganancia ficticia. **Simular no cambia precios publicados**; se editan desde «Editar».

## 5. Inicio del panel

Franja «Hoy» con ventas del día, importe, ganancia con costo conocido y ventas del mes sin costo, más accesos directos a presupuesto, costos y rentabilidad, métricas e historias. Se conservan los pendientes y avisos existentes.

## 6. Control físico (`/admin/productos/control`)

**25/12/2026:** se sacó del menú y del Inicio. Lo reemplaza el conteo por despacho del Inicio (ver `docs/COMPRAS-IMPORTACIONES.md`). La página y las constancias se conservan.

- Por producto: ubicación (estante, caja) y cantidad contada; muestra la diferencia con el stock del sistema.
- Guardar deja constancia en `inventory_counts` y **no corrige el stock**: la corrección se hace desde la ficha con su motivo. Si el stock cambió mientras se contaba, el servidor rechaza el conteo (409).

## 7. Marketing

Desde las métricas se eligen los productos más consultados o con clics sin agregados para generar una historia o un collage (Historias y collages ya existentes).

## Pendiente para publicar

Respaldo de producción, `npm run db:migrate` (aplica `0042`, `0043` y `0044`), push a `main` y verificación. Requiere autorización del dueño.
