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
  - filas pegadas o un CSV (hay plantilla).
- Todo pasa por un **borrador editable**. Los importes dudosos (por ejemplo «12.45») quedan vacíos y en rojo: **nunca se completan por aproximación**.
- Antes de duplicar se avisa si hay capturas superpuestas (filas repetidas) o si se reimporta el mismo archivo.
- La comparación «Mis gastos registrados | Cargos de la tarjeta | Estado» sugiere vínculos por moneda, importe (exacto, cuota × N o ±10%), fecha y concepto, siempre con el motivo. Lo ambiguo queda pendiente.
- Importar, confirmar, rechazar, deshacer, marcar como personal o descartar **solo cambian la conciliación**.
- La única acción que crea un gasto es **«Registrar este gasto»**: es idempotente por cargo y lo carga en la cuenta Tarjeta de crédito.
- **No hay OCR ni IA:** ninguna imagen se envía a un proveedor externo. Las capturas se guardan como respaldo y las filas se escriben o pegan a mano (o desde el CSV). Si más adelante se quiere OCR, hay que elegir un proveedor y aceptar que las imágenes salgan del sitio.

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
