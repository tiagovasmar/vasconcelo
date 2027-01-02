# Pedidos, encargos, pagos, envíos, costos y mayoristas

Tanda de noviembre de 2026 (rama `feature/cuentas-pedidos-mayorista`, commits locales, **sin push, sin migración en Supabase real y sin publicación**).
Todo se apoya en lo que ya existía: `inquiries` (el pedido), `inquiry_lines` (sus artículos), `sales` y `stock_movements`, los candados de `src/db/lock.ts`, el historial de cambios y el correo. No hay un segundo sistema de pedidos ni de stock.

## 1. Cómo se conectan las piezas

| Pieza | Dónde vive | Qué hace |
| --- | --- | --- |
| Pedido con seguimiento | `order_tracks` (1 por consulta) + `order_events` (línea de tiempo) | Etapa logística, importe acordado, cancelación, enlace privado para invitados. |
| Pagos | `order_payments` | Ingresos **confirmados por el dueño**. Separados de la logística. |
| Comprobantes | `payment_receipts` + almacén privado | Archivo subido por la cliente. **No confirma nada.** |
| Incidentes y reintegros | `order_incidents`, `order_refunds` | Constancias. El sistema **no transfiere dinero**. |
| Envíos agrupados | `shipments`, `shipment_items` | Un envío lleva artículos de varios pedidos. |
| Entregas | `line_deliveries` | Entregas parciales o totales por artículo. |
| Avisos | `notification_outbox` | Cola de correos con reintento y sin duplicados. |
| Reposición | `restock_alerts` | «Avisame cuando vuelva». |
| Costos | `cost_purchases`, `cost_purchase_items`, `cost_expenses`, `cost_expense_shares`, `applied_costs`, `sale_commissions` | **Solo panel.** |
| Mayorista | `wholesale_tiers` + `admin_settings` (`wholesale.*`) + `inquiries.order_kind = 'mayorista'` | Tramos de precio, condiciones y pedidos. |

Una venta confirmada (`registerSale`) o vinculada abre el seguimiento sola (`consultas/links.ts`); una venta anulada cancela el seguimiento y, si se vuelve a convertir, lo reabre. Un pedido mayorista y un encargo nacen con seguimiento en «Solicitud recibida».

## 2. Seguimiento de una compra de stock

`Confirmado → Preparando → Enviado | Listo para retirar → Entregado`.
El estado del **pago** (`sin pago · comprobante en revisión · parcial · completo`) se calcula aparte y se muestra aparte. La cliente ve: línea de seguimiento con fechas reales, **importe acordado**, **pagos confirmados**, la acción que corresponde (una frase, nunca un tablero de deuda), sus artículos con avance, notas **públicas** y un acceso a WhatsApp con la referencia.

Las **notas internas, costos, proveedores, correos del equipo y claves del almacén no existen en la vista de la cliente** (`CustomerOrderView` no tiene esos campos; hay una prueba que lo verifica).

## 3. Encargos («traer a pedido»)

Etapas: solicitud recibida → producto, disponibilidad e importe confirmados → seña del 20% confirmada → comprado al proveedor → enviado por el proveedor → recibido en el depósito de origen → en tránsito a Argentina → recibido en Argentina → enviado al cliente / listo para retirar → entregado.

Reglas que el servidor hace cumplir (no la interfaz):

- Las etapas las carga el dueño con **fecha real**. Nada avanza por el paso del tiempo (hay una prueba que lo comprueba).
- No se confirma el producto sin **importe acordado**; no se compra al proveedor sin la **seña del 20%** confirmada; la seña confirmada registra sola la etapa «Seña del 20% confirmada» con la fecha del pago.
- Las etapas de transporte las gobiernan los envíos agrupados: el pedido avanza solo cuando **todas** sus unidades llegaron a esa etapa.
- Antes de despachar o retirar (`enviado`, `listo_retiro`) o de registrar una entrega tiene que estar confirmado el **pago completo** (seña + 80%). *Decisión de trabajo: ver DECISIONES-PENDIENTES-PEDIDOS.md §7.*
- No se puede marcar «entregado» por entregar solo una parte.
- Condiciones visibles para la cliente antes de pagar: seña del 20% del importe confirmado, 80% al llegar a Argentina (antes del despacho o del retiro) y reintegro de la seña si el paquete se pierde o un problema impide cumplir el encargo. **No se inventaron** el plazo de reintegro ni reglas de cancelación voluntaria.
- En el seguimiento de encargos y mayoristas se desglosa el importe de la seña (20%). Solo tras confirmar disponibilidad e importe se muestran los datos de transferencia del comercio: alias `vasconcelotiago`, titular **Tiago Vasconcelo Marostica**, junto a la carga privada del comprobante. Con pagos parciales se solicita solo la diferencia de la seña; con un comprobante en revisión no se pide otra transferencia. El resto se solicita recién al llegar a Argentina. Cancelados, entregados y pagos completos no muestran una nueva instrucción de transferencia. Estos datos no pertenecen a clientes y no se cambia ningún dato bancario privado ni credencial.

## 4. Pagos, comprobantes, incidentes y reintegros

- La cliente adjunta el comprobante en su pedido. Queda **«pendiente de revisión»**. El dueño lo abre, y recién cuando ve el ingreso registra el pago (puede elegir el comprobante que lo respalda, que pasa a «aceptado») o lo rechaza con un motivo.
- **Archivo privado.** Va a un bucket privado distinto del de las fotos de productos (`SUPABASE_RECEIPTS_BUCKET`, por defecto `payment-receipts`) o, en desarrollo, a `RECEIPTS_DIR` (fuera de `public/`). Si no está configurado en producción, subir responde «no disponible»: **nunca** se cae al bucket público, y el código se niega a usar el bucket de fotos como bucket de comprobantes.
- **Validación en el servidor:** tipo REAL por el contenido (JPG, PNG, WebP o PDF; un ejecutable renombrado se rechaza con 415), tamaño máximo 4 MB (margen bajo el límite de 6 MB de las funciones de Netlify), hasta 6 comprobantes pendientes por pedido, límite de uso por IP, mismo origen. Las imágenes se re-codifican (se quitan EXIF y ubicación); los PDF se guardan tal cual.
- **Sin duplicados:** el mismo archivo en el mismo pedido (hash SHA-256) devuelve el existente, también en subidas simultáneas.
- **Descarga:** `/api/comprobantes/[id]` solo para la cuenta dueña, la sesión de invitado que creó el pedido, quien tiene el enlace privado o el administrador. Para cualquier otra persona responde 404. Encabezados `private, no-store`, `nosniff` y `Content-Security-Policy: sandbox`.
- **Pagos y reintegros con clave de idempotencia:** un doble clic o un reintento tras un corte de red devuelve el mismo registro; con otros datos responde 422. Un pago no puede superar el importe acordado. Un pago se **anula** (con motivo), nunca se borra.
- **Reintegros:** se registra el reintegro a devolver (no puede superar lo pagado y confirmado) y, cuando el dueño lo devolvió por su cuenta, lo marca con **fecha y constancia** (número de operación). La constancia es interna. **Cancelar un pedido no equivale a haber reintegrado**: la cancelación y el reintegro son registros distintos.

## 5. Envíos internacionales agrupados y entregas parciales

`/admin/envios`. Un envío se arma con artículos de varios pedidos (solo encargos y mayoristas ya comprados al proveedor; nunca más de lo pedido entre todos los envíos). Estados: armando → enviado por el proveedor → recibido en origen → en tránsito → recibido en Argentina, cada uno con su fecha real y solo hacia adelante.

El avance se **deriva por artículo**: la cliente ve, por cada artículo, «llegaron / en camino / todavía no viajaron / entregadas». Lo que no viajó nunca figura como recibido. Un pedido puede llegar en varios envíos. La entrega se registra por artículo y cantidad (solo lo que llegó y no se entregó).

## 6. Avisos por correo

Eventos: pago confirmado, proveedor despachó, llegada a Argentina (total o parcial), entrega parcial, listo para retirar, despacho, entregado, problema, reintegro y reposición. El aviso se **encola en la misma transacción** que el cambio; después se intenta enviar. Si falla: el cambio **se conserva**, el aviso figura *pendiente* o *falló* en `/admin/avisos` y en el pedido, con reintento. `dedupe_key` evita duplicados y el envío se reclama con un `UPDATE` atómico, así un reintento simultáneo no manda dos veces. Los avisos no llevan datos bancarios ni notas internas. Solo reciben avisos las cuentas con correo verificado; los invitados no dejan correo y ven el estado en la web. **No hay WhatsApp automático.**
Transporte: el de `src/server/mail.ts` (Resend/Brevo en producción, archivos locales en desarrollo y pruebas). Las pruebas nunca envían a clientes reales.

## 7. «Avisame cuando vuelva»

En un producto agotado (`stock = 0`) se pide el correo (invitados) o se usa el verificado de la cuenta, con **consentimiento expreso** (se guarda el texto y la fecha). Un aviso activo por producto y correo; se cancela desde la ficha, desde `/cuenta/avisos` o con el enlace firmado del correo. `/admin/reposicion` muestra cuántas personas esperan cada producto y deja avisar con un botón cuando hay stock. No es una consulta ni una venta, no reserva stock y no garantiza precio.

## 8. Costos privados, compras y ganancia (`/admin/costos`)

- Compra o lote: proveedor, fecha, moneda original (RMB, USD o ARS), **cotización usada**, artículos con su precio original y gastos compartidos (envío, impuestos, otros).
- **Cada gasto tiene una regla de reparto visible**: por unidades, por valor o manual (debe sumar el gasto). Se reparte en centavos exactos (mayor resto, desempate por orden) y el reparto queda guardado fila por fila. Al confirmar la compra se congelan costo total y **costo final por unidad puesta en Argentina**.
- **Costo histórico por venta:** al registrar una venta se guarda el costo promedio ponderado de las compras confirmadas **en ese momento** (`applied_costs`). Una reposición o un cambio de cotización no modifica la ganancia anterior. Sin costo conocido: **«Costo pendiente»**, nunca cero; se puede completar una vez (manual o con el promedio) y queda inmutable.
- Informe: importe de venta, descuentos, costo, comisiones, **cobrado** (pagos confirmados menos reintegrados) y ganancia calculada, separados. Las operaciones con costo pendiente no se cuentan como costo cero en la ganancia total.
- Costos, proveedores y márgenes **solo viven en páginas `/admin/*` y rutas `/api/admin/*`** (404/401/403 para cualquier otra persona). Una prueba verifica que una ficha pública no los contiene.

## 9. Catálogo y metodología mayorista

`/mayoristas` (información), `/mayoristas/solicitar` (la cuenta se **solicita y el dueño la aprueba a mano**), `/mayoristas/catalogo` (solo cuentas aprobadas, validado en el servidor).

- Tabla de pedido: buscar, filtrar por idioma y presentación, cantidades y, por producto: foto pequeña, idioma/edición, presentación, tramos, **precio unitario según el tramo** y total. Sin tramo alcanzado o sin precio: **«A cotizar»**.
- **Siempre por pedido**: el stock minorista no es stock mayorista y un pedido mayorista no reserva ni descuenta stock. Transferencia o efectivo **sin descuento adicional**; no se aplican el 10% por transferencia ni las cuotas sin interés. Financiación a 3 o 6 meses: solo consulta, sin prometer aprobación, cuotas ni tasas.
- **Precios:** los fija el dueño por tramo (en USD, convertidos a pesos con la conversión única del sitio). La referencia interna es **costo final × 1,5** (recargo del 50% sobre el costo, *no* un margen sobre la venta y *no* «30% menos que el minorista»); `/admin/mayoristas` la muestra junto al costo promedio. Los tramos nacen en borrador y se publican tras revisarlos; los precios deben bajar al comprar más.
- **Condiciones sin definir y por eso vacías** (campos listos, probados con datos ficticios): compra mínima, si los productos se combinan para el mínimo y cada tramo, tramos, demoras, plazo de reintegro y condiciones de cancelación voluntaria. Los dos últimos son textos editables en el panel, vacíos hasta definirlos. **El catálogo no se puede abrir** (el servidor lo rechaza) hasta que estén definidas y haya un tramo publicado. La demora se informa con «desde cuándo se cuenta» y sin fechas garantizadas.
- Seguimiento, pagos, incidentes y entregas parciales: **los mismos que los encargos** (seña del 20% tras confirmar disponibilidad e importe; resto al retirar o antes del despacho).
- Se retiró el «30% sobre el precio minorista» de la lógica y de todos los textos (inicio, cuenta, cómo comprar, mayoristas, solicitud, panel).

## 10. Cuentas

«Continuar con Google» en ingreso y registro (ver [GOOGLE.md](GOOGLE.md)). La compra minorista como invitado sigue disponible. Los permisos de administrador y mayorista se validan siempre en el servidor con la sesión y la base.

## 11. Pruebas

Ver `docs/ESTADO.md` (sección de esta tanda) para lo ejecutado y sus límites.

## 12. Continuidad y vista previa segura (02/11/2026)
La continuación está en `C:\Users\tiago\Documents\Codex\2026-10-13\rev\work\vasconcelo-publicacion`, rama `feature/cuentas-pedidos-mayorista`. La carpeta `kit-claude-pokemon` es anterior y no se mezcló con esta.

- Vista previa: `npx tsx --conditions=react-server scripts/preview-pedidos.ts`. Crea PostgreSQL nuevo en un puerto libre, aplica migraciones solo allí, siembra datos ficticios y construye/arranca producción local en `http://localhost:3010`. Accesos en `.local/preview-pedidos-continuidad/acceso.txt`; contraseñas en archivos locales ignorados. No reutiliza 54400/54401 y no carga credenciales reales. Mientras el proceso corre, la vista está disponible. Al detenerlo se descarta la base.
- `dev:pedidos` ahora rechaza el puerto 54400 y exige `ENTORNO_DESCARTABLE=1` además de `ENTORNO_LOCAL=1`. Usar el lanzador anterior; no ejecutar la vieja secuencia de siembra sobre la base habitual.
- Suite completa con builds nuevos secuenciales: `npx tsx scripts/e2e-completo.ts`. Es la misma suite y los mismos proyectos de Playwright, incluido WebKit; construir secuencialmente evita ocho builds simultáneos. Informe JSON local en `.local/playwright-final.json`.
- Catálogo móvil: tarjetas con los mismos controles y validación del servidor. La etiqueta accesible queda dentro de un contenedor posicionado; no se agregó ocultamiento global de desbordes. En escritorio se conserva la tabla.
- Informe y resultados de esta continuación: [CONTINUIDAD-PEDIDOS.md](CONTINUIDAD-PEDIDOS.md).

## Compra minorista de stock propio por transferencia (02/12/2026)

- **Comprar ya** en la ficha de cada producto con stock (sin adicionales elegidos): lleva al carrito SOLO con ese producto y esa cantidad. El carrito que había queda guardado aparte (`stash` en el carrito del navegador): «Sumarlo a mi carrito» lo vuelve a unir, y al enviar el pedido de «Comprar ya» reaparece el carrito anterior sin lo ya pedido. Agregar otro producto durante «Comprar ya» también vuelve al carrito completo.
- **Pago por transferencia**: si TODOS los productos son de stock propio y el pago elegido es «Transferencia», al guardar la consulta el servidor abre el seguimiento (`openStockTransfer`) con el total que calculó él (productos con descuentos; el envío se coordina aparte y no entra). La página de confirmación muestra arriba el total, el alias y el titular (con copiar) y la carga del comprobante; también se puede subir después desde «Mis consultas» o la misma página.
- El comprobante queda **en revisión** hasta que el dueño confirma el pago en `/admin/pedidos/{ref}` (pago total, con ese comprobante). Subirlo no confirma el pago.
- **Al subir el comprobante se descuenta el stock** (pedido del dueño, 02/12/2026): `takeStockOnReceipt` registra una venta con `registerSale` vinculada a la consulta (venta + stock + movimientos + vínculo en una transacción; clave `comprobante-<id>`). Un segundo comprobante no descuenta otra vez. Sin stock suficiente, el comprobante igual se guarda, queda un evento interno y el panel muestra «Stock sin descontar». Si el dueño rechaza el comprobante, el stock **no** vuelve solo: el panel lo avisa y, si el pedido no se concreta, se anula la venta (devuelve el stock una vez y cancela el seguimiento, como cualquier venta anulada).
- Carrito: con transferencia y solo productos de stock, el botón es «Finalizar compra» y no abre WhatsApp; la página de la compra muestra gracias, los 3 pasos (transferir, subir comprobante, confirmación), total, alias y carga del comprobante, y WhatsApp solo para dudas.
- La primera etapa se muestra como «Pedido recibido · pago por revisar» hasta que haya un pago confirmado.
- La página de la consulta encabeza según el pago (`stockTransferPhase`): «Falta tu transferencia», «Estamos revisando tu pago» (comprobante pendiente) o «Tu pago está confirmado». En estos pedidos WhatsApp **no se abre solo** al guardar (para que se vean primero el importe, el alias y la carga del comprobante); el botón de WhatsApp sigue disponible.
- El panel del pedido muestra arriba nombre, teléfono, entrega, medio de pago y cuántos comprobantes esperan revisión; el comprobante se abre desde «Comprobantes subidos».
- No cambia: efectivo, encargos, mayoristas (siguen con su circuito) ni la entrega minorista (Andreani, moto o retiro).
- **Sin definir (no se inventó):** qué pasa si alguien transfiere y el stock se agotó antes de la revisión (reintegro y plazo).

## Pedidos mayoristas: saldo del cliente y logística por separado (02/12/2026)

En `/admin/pedidos?tipo=mayorista` la lista se divide en dos pestañas **por saldo del cliente** y cada pedido lleva una **etiqueta de logística interna** (no la ve el cliente). Los dos ejes son independientes: un pedido puede estar Finalizado por saldo y seguir Sin despachar. Nada se guarda aparte: se recalcula al abrir el panel (`src/features/pedidos/estado-mayorista.ts` + `wholesaleLogisticsFacts` en `service.ts`), así cambia en cuanto se guarda un pago, el envío o el pago de impuestos (y vuelve atrás si se anula ese registro).

**Pestañas (saldo):**
- **Pendientes:** queda saldo por cobrar o falta definir algún importe del total (importe sin acordar o, en la landing directa con envío a domicilio, envío sin cotizar). Sin pago, con seña o con pagos parciales. Un comprobante en revisión no cuenta.
- **Finalizados:** los pagos **confirmados** cubren el total (importe acordado + envío al cliente si corresponde) y el saldo es cero.

**Etiqueta de logística (primera regla que se cumple):**
1. **Próxima entrega:** pago de impuestos registrado → costo «Aduana» vigente del pedido (un 0 vale: «no hubo cargo») o **fecha de pago de aduana** en un despacho que lo incluye. El importe de aduana del despacho es una estimación y **no** activa este estado.
2. **En camino:** precio del envío del proveedor cargado → costo «Envío» vigente del pedido o costo de envío cargado en un despacho que lo incluye.
3. **Sin despachar:** pago del producto registrado → costo «Producto» vigente, artículo del pedido asignado a una compra a proveedor, o etapa «Comprado al proveedor» o posterior.
4. **Sin pedir al proveedor:** nada de lo anterior.

Los pedidos cancelados siguen la regla del saldo (con la marca «Cancelado» a la vista); no hay una tercera pestaña.

## Pedido preparado y corrección de productos (10/12/2026)

**Pedido preparado** (`src/features/pedidos/preparado.ts`, acción `prepared`):
- Casilla en cada fila de `/admin/pedidos` (todos los tipos, salvo cancelados) y en el resumen del pedido mayorista.
- Es una marca del dueño, independiente del pago, de la entrega y de la etapa: un pedido puede estar preparado y sin pagar.
- Marcar guarda fecha, hora y quién; desmarcar pide confirmación y la borra. Cada cambio queda en el historial interno (sin texto para el cliente).
- No avisa al cliente, no cambia la etapa ni toca stock, pagos o costos.
- El destino es explícito (marcar o desmarcar), así que repetirlo no duplica nada.
- No se marca un pedido cancelado ni uno en Eliminados.

**Corregir productos del pedido** (`src/features/pedidos/correcciones.ts`, acción `fix_lines`, desplegable al final de «Productos del pedido»):
- Para «no llegó», «me equivoqué» o «faltó algo»: cambiar cantidad o precio unitario, quitar un producto (cantidad 0) o agregar productos del catálogo.
- Vale en cualquier etapa, también después de la llegada. «Agregar productos al pedido» (ampliación) se sigue usando antes de la salida hacia Argentina.
- **Mínimos por producto:** no se baja de las unidades entregadas al cliente, de las asignadas desde compras que llegaron o siguen en camino, ni de las de envíos del pedido. Las unidades marcadas como faltantes o dañadas al recibir **no** cuentan.
  - Si las unidades asignadas no van a llegar, primero se quita la asignación o se registran como faltantes al recibir.
  - Un producto con registros vinculados (asignaciones, envíos, entregas, pérdidas, sugerencias de compra o costo congelado) no se borra: queda con su mínimo.
- Un producto que ya está en el pedido no se agrega otra vez: se cambia su cantidad.
- **Total acordado**, a elección:
  - «Recalcular con la diferencia», en la moneda del pedido (USD si el total está en dólares); los pesos siguen la relación guardada del pedido. Exige precio en los productos tocados.
  - «Dejar el total como está».
  - «Fijar el total nuevo».
- Los pagos se conservan. Si lo cobrado supera el total nuevo, queda como excedente; no se devuelve ni se descuenta solo.
- Queda en el historial interno con el antes, el después y el motivo (obligatorio). No avisa al cliente ni mueve stock.
- Es idempotente por clave y exige la versión del pedido: si cambió en otra pestaña, se pide recargar.
- No se corrige un pedido cancelado, en Eliminados o con una venta vigente que descontó stock (hoy ningún pedido mayorista real tiene una).

Pruebas: `tests/pedido-preparado-correcciones.test.ts`.

## Plazo «preparado y pagado», pago arriba y entregas parciales por producto (11/12/2026)

Rama `feature/pedidos-entregas-y-pagos` (desde `origin/main`), local, sin push ni publicación. **Sin migraciones nuevas.**

**1. «Preparado y pagado en N días» (lista de pedidos mayoristas).** Etiqueta discreta debajo de la casilla «Pedido preparado».
- Días corridos (calendario de Buenos Aires) desde la creación del pedido hasta la fecha en que se cumplieron las dos condiciones: preparado (`order_tracks.prepared_at`) y saldo completo confirmado.
- La fecha del pago completo es la del pago confirmado que hizo llegar al total (`fullyPaidAt`, por fecha real del ingreso). La seña o un pago parcial no la completan.
- Si ocurrieron en días distintos, cuenta la más tardía. Mismo día: «Preparado y pagado en el día».
- Se recalcula al leer: si se anula un pago y reaparece saldo, la etiqueta desaparece; con un nuevo pago completo, vuelve con la nueva fecha. Desmarcar «preparado» también la quita.
- «Sin fecha registrada»: pagado por completo y entregado, pero sin marca de preparado (pedidos anteriores a la casilla del 10/12) o sin fecha de pago reconstruible.
- **«Finalizados» plegable** (28/12/2026): arranca cerrado y se abre con su encabezado, con el enlace de arriba o solo, si se buscó o filtró. Usa el mismo componente que «En camino».
- No cambia secciones ni orden («Finalizados» sigue igual). Reglas en `src/features/pedidos/estado-mayorista.ts`.

**2. Formulario de pago debajo del resumen (detalle mayorista).**
- El bloque «Registrar seña del 10%» / «Pagos» va justo después del resumen, antes de despachos y productos.
- Orden dentro del bloque: formulario (moneda, importe recibido, fecha y «Confirmar ingreso»); «Más datos» cerrado con medio, tipo, comprobante y nota, con sus valores a la vista; historial y correcciones de pagos (desplegable); editar total y cotización.
- En celular, el saldo pendiente del resumen tiene el botón «Registrar pago», que lleva directo al formulario (`#form-pago`).
- La lógica de seña, saldo, moneda, cotización acordada y comprobantes no cambió (mismo componente y la misma acción `payment`). Los pedidos de stock y los encargos conservan su orden.

**3. Entregas parciales por producto (sección «Entregas al cliente», `#entrega`).**
- Muestra, por producto, las unidades pedidas, entregadas y pendientes (pendientes = pedidas − entregadas − perdidas), el estado («Entrega parcial» o «Entregado») y el historial (fecha, contenido, nota, quién y cuándo se registró).
- «Registrar entrega parcial»: cantidad por producto, fecha y nota opcional (interna). Admite varias entregas por pedido.
- En el servidor (`recordWholesalePartialDelivery`, acción `wholesale_partial_delivery`), dentro de una transacción con el pedido bloqueado:
  - cantidades enteras y positivas, sin repetir producto y sin superar lo pendiente;
  - fecha posterior al pedido y no futura;
  - pedido mayorista no cancelado ni eliminado;
  - una clave por intento: un doble toque o un reintento devuelve «ya estaba registrado» y no suma unidades.
- Reutiliza `line_deliveries`, la tabla de entregas por artículo que ya usaban los encargos. Lo entregado ahí ya lo respetan «Corregir productos del pedido» (no deja bajar de lo entregado) y el seguimiento. El campo técnico `method` se guarda como `retiro`: en este formulario no se pregunta cómo se entregó.
- Cuando no queda nada pendiente, se marca «Pedido entregado al cliente» con la fecha de la última entrega. Si el pedido ya estaba marcado (pedidos antiguos), se conserva su fecha.
- **No** toca pagos, saldo, cobros ni stock: la venta mayorista es por encargo y no sale del stock minorista; la entrega existente tampoco descontaba. No avisa al cliente y no cambia la etapa (igual que la casilla del 09/12).
- La lista muestra «Entrega parcial · X/Y u.» mientras queden unidades y el pedido no esté marcado como entregado.
- Para mayoristas, el formulario anterior «Registrar una entrega» queda oculto. Ese formulario exigía que las unidades hubieran llegado y el pago completo, y movía la etapa. Encargos y compras de stock lo conservan.

Pruebas: `tests/pedidos-plazo-entregas.test.ts`. Capturas en `docs/capturas/pedidos-entregas-pagos/`.

## Grupo «En camino» y marcos de asignación (17/12/2026)

- **Lista mayorista:** los pedidos activos con un despacho del tramo a Argentina que ya salió (fecha de salida o estado «en tránsito») y todavía no llegó (ni «Recibido en Argentina» ni «En Argentina · por revisar») van al grupo **«En camino»**, arriba de todo. Es la misma condición con la que el despacho muestra «Salió hacia Argentina» (`travelingToArgentina` en `src/features/pedidos/estado-mayorista.ts`). El grupo arranca **plegado** y se despliega con su encabezado o con el enlace «En camino (N)». Solo ordena la lista: no cambia etapa, pagos, entrega ni stock. Con un filtro de saldo (`?saldo=activos`) no se separa.
- **Compras asignadas (detalle del pedido):** cada producto lleva marco **rojo** si faltan unidades por asignar y **verde** si está completo.

## Productos del stock propio en un pedido mayorista (25/12/2026)

- En el pedido, «Agregar productos de tu stock» suma unidades que ya están en Argentina, en cualquier etapa. En una sola transacción descuenta el stock, suma al total y deja las unidades listas para entregar. Reintentar no duplica.
- Esas líneas no entran en la lista de compra ni piden asignar compras. Corregir la cantidad o quitarlas mueve solo la diferencia; cancelar devuelve una vez lo que no se entregó.
- Mientras el stock esté descontado no se puede eliminar el pedido ni registrar otra venta sobre él. Si falta el costo, queda «Costo pendiente».
- Los singles no se agregan por acá: se venden desde «Registrar venta».
- Código: `src/features/pedidos/stock-lines.ts` y `wholesale-additions.ts`. Pruebas: `tests/stock-en-mayorista.test.ts`.

### Cubrir con stock lo que todavía no se compró

- En «Productos del pedido» y en «Compras asignadas», «Usar mi stock» aparece solo si faltan comprar unidades y hay stock inmediato de ese producto. Se elige cuántas y se descuentan en la misma transacción (`src/features/pedidos/stock-cover.ts`).
- La línea se divide: lo cubierto figura «Sale de tu stock · ya descontado» y no pide compra; el resto sigue pendiente. El precio, el total acordado y los pagos no cambian.
- «Devolver a mi stock y comprarlo» lo deshace una sola vez, mientras no esté entregado. No se puede cubrir lo ya asignado, despachado, entregado o perdido.

## Orden de los pedidos activos (31/12/2026)

Pedido del dueño; **reemplaza** el grupo «En camino» arriba de todo y plegado del 17/12/2026. En `/admin/pedidos?tipo=mayorista` los activos se agrupan por lo que falta hacer, en este orden: **Sin pedir al proveedor**, **Sin despachar**, En camino a Miami, En camino, En Argentina · por revisar, Por preparar, Por entregar y Entregados · revisar cobro. Después siguen Finalizados y Cancelados.

- Los dos primeros grupos arrancan abiertos y el resto plegado; al buscar o filtrar se abren todos. Dentro de cada grupo va primero el pedido más antiguo. Los grupos vacíos no aparecen.
- Un pedido figura una sola vez, en la tarea más atrasada: si falta comprar una unidad está en «Sin pedir», aunque el resto ya viaje.
- «FINALIZADO» solo sale con el pago completo **y** la entrega. Pagado sin entregar dice «Pagado · pendiente de entrega».
- Solo ordena: no cambia etapa, pagos, entrega ni stock. Reglas en `src/features/pedidos/grupos-activos.ts`.

## Pedidos mayoristas sin aprobar en la lista (02/01/2027)

- Los pedidos que llegan de la web y el dueño todavía no aprobó aparecen en **Mayorista → Pedidos**, arriba de los grupos de activos, con franja y fondo rojizos y la etiqueta «Sin aprobar». La fila es compacta (pedido del dueño): sin fotos, unos 65 px de alto en la compu y 105 en el celular. El buscador también los encuentra. No confundir con la solicitud de **cuenta** mayorista.
- «Sin aprobar» no es un estado nuevo: es la misma condición de «Solicitud de pedido» (`wholesaleRequestFilters`: pedido web en «Solicitud recibida», sin importe acordado y sin rechazar). Incluye los que esperan WhatsApp.
- La fila se abre y muestra el formulario de siempre (`AdminWholesaleReview`, compartido con la ficha): confirmar el WhatsApp si falta, aprobar con el total acordado o rechazar. No se aprueba sin confirmar el importe.
- Se cuentan aparte («N pedidos · M sin aprobar») y no suman en totales, «A cobrar», ganancia, lista de compra ni stock. «Solicitud de pedido», sus rechazadas y el contador del menú siguen igual.
- Pruebas: `tests/mayorista-directo.test.ts`, `tests/solicitud-mayorista-importe.test.ts` y el recorrido «checkout directo» de `tests/e2e/pedidos.spec.ts`.
