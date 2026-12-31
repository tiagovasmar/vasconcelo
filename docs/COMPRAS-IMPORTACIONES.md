# Compras e importaciones

## Registrar una compra desde cero

1. Entrá a **Compras e importaciones → Registrar compra**. Cargá proveedor, referencia, fecha, moneda y cotización histórica. Elegí los productos del catálogo y guardá el borrador. Adjuntá facturas y comprobantes en **Adjuntos privados**.
2. En **Destinos y publicación**, distribuí cada artículo entre reventa, encargo, vendido y personal. Si elegís encargo o vendido, vinculá la línea de un pedido o de una venta vigente. Para un encargo, confirmá la seña y marcá la compra al proveedor en **Pedidos** antes de asignarlo al envío.
3. Marcá la fecha real de compra al proveedor. Creá el envío en **Envíos** y asigná cantidades de cada destino desde la compra. Podés repartir un destino entre envíos y agrupar varias compras en un envío. Cargá las etapas del viaje con su fecha real.
4. Cuando el envío figure recibido en Argentina, abrí **Revisar recepción** en cada tramo. Ingresá las cantidades acumuladas de buenas, faltantes y dañadas. Las demás siguen pendientes. Una corrección conserva la revisión anterior y registra la diferencia en el historial. Si el stock de reventa todavía figura pendiente o el producto está marcado solo por encargo, regularizá el conteo o el modo de venta en **Productos** antes de acreditar entradas.
5. Completá el envío, la aduana y los demás gastos en **Editar compra y gastos**, incluso después de recibir. Para un gasto real de cero, elegí **Definitivo** y escribí 0. El costo por unidad del borrador es provisional. Al cerrar costos se guardan el reparto por artículo y el costo final. Las unidades personales participan del reparto y su parte queda fuera del promedio comercial. Los costos ya aplicados a ventas permanecen congelados.
6. En **Egresos pagados**, vinculá un egreso ya registrado en Contabilidad o ingresá uno nuevo cuando efectivamente pagues. Los costos de la compra y el dinero pagado se consultan por separado.

Una recepción de reventa registra una entrada por las unidades buenas. Las unidades de pedidos, ventas previas y uso personal se registran en la recepción y conservan su destino. Una venta ya descontada conserva su movimiento original. Si una corrección contradice una entrega o una llegada ya confirmada de un encargo, usá **Incidencias** del pedido para registrar la novedad.

## Lista de compra, asignaciones y reparto del despacho (06/12/2026)

- **Cambiar la cantidad de una compra abierta.** El renglón se actualiza en su lugar y conserva sus asignaciones: 6 cajas asignadas y la compra sube a 7 → las 6 siguen con su pedido y queda 1 libre. Bajar se permite mientras cubra lo comprometido (unidades de pedidos, ventas, uso personal o stock propio que ya viaja). Si no alcanza, el aviso dice cuántas unidades están comprometidas y con qué pedido, venta o despacho. Quitar un renglón con asignaciones se rechaza con el mismo detalle.
- **Armar lista de compra** (`/admin/mayoristas/lista-de-compra`, en Mayorista desde el 24/12/2026; el enlace viejo redirige). Se eligen pedidos mayoristas aprobados y encargos **sin entregar** con mercadería pendiente. No aparecen los entregados (por etapa o por la casilla «Pedido entregado al cliente»), los cancelados, los rechazados, los eliminados ni las solicitudes sin aprobar. La lista agrupa por producto y SKU, muestra solo el faltante, con el total y el desglose por pedido. «Ya compré: crear la compra con esta lista» abre un único borrador precargado; se pueden sumar artículos para stock propio. Ni la lista ni el borrador marcan nada como comprado. Al guardar, cada pedido muestra la asignación sugerida (`import_purchase_suggestions`) para revisarla y confirmarla.
- **Cómo se ve la lista** (31/12/2026, pedido del dueño). Las dos partes son planillas (`Sheet`), con una banda por pedido o por idioma y el total abajo. Primero lo japonés, después lo chino (simplificado y tradicional) y al final otros idiomas y artículos internos, cada grupo con su color y etiqueta. Cada producto muestra su foto y el **proveedor habitual**: el que aparece en más compras no eliminadas de ese producto; si hay empate, el más reciente. Sin compras dice «Sin historial de compra». Los pedidos con **más de 7 días** desde que se crearon o desde su última compra van plegados en «Más de 7 días sin compras» y se pueden abrir y elegir igual. Una compra del mismo producto para otro pedido no reinicia ese plazo. Solo lectura: `src/features/importaciones/shopping-guide.ts`.
- **Asignar desde el pedido** (bloque «Compras asignadas y costo de mercadería» del pedido). Se elige la compra, el renglón y la cantidad. Se admiten asignaciones parciales y de varias compras. El servidor exige el mismo producto y no deja asignar una unidad dos veces. Las unidades salen primero de las que no tienen destino, después del stock propio sin despachar y por último del stock propio que viaja sin recibir (se mueven dentro del mismo despacho). Repetir la operación con la misma clave no duplica nada. «Quitar» devuelve las unidades a la compra; lo ya recibido no se mueve.
- **Costo del pedido desde las compras.** Mercadería = precio × cotización de la compra + su parte de los gastos de la compra, por cada unidad asignada, con la referencia de la compra y la cantidad. Envío e impuestos = la parte de cada despacho por las unidades que viajaron. Si falta el importe, o quedan unidades sin despachar, figura «Pendiente» (con lo ya repartido por las que viajaron). El costo de compras entra al margen solo con todas las unidades del pedido cubiertas. Un costo manual anterior sigue vigente y consultable: si coexiste con el de compras, el pedido avisa y no los suma. «Usar el costo de las compras» reconcilia esa categoría para el margen, sin anular el manual (sigue en Contabilidad como egreso pagado).
- **Despacho con reparto.** En «Despachos agrupados» se eligen compras y cantidades. «Revisar despacho» ya no queda gris sin explicación: si falta un dato, marca el campo y dice qué completar. El envío total y el total de impuestos y aduana se reparten entre **todas** las unidades del despacho, stock propio incluido, en centavos exactos. Cada pedido toma la parte de sus unidades (por ejemplo, 6/14). Se ven las tablas por destino y por producto y la verificación de que la suma da exacta. El costo interno es independiente de lo que se cobra al cliente.
- **Viaje parcial.** Al marcar «Despachado» o «En camino» con la fecha real se actualizan los pedidos vinculados. Si viajó solo una parte, el pedido muestra «En camino parcial» y lo que falta despachar.
- **Recepción.** Solo las unidades libres en buen estado entran al stock disponible; las reservadas quedan apartadas para su cliente.
- **Eliminar compra.** Sin movimientos va a «Eliminadas» y se restaura. Con reservas, ventas, asignaciones, costos cerrados, pagos, despachos o stock recibido, se muestran esas dependencias y solo se ofrece **archivarla**: sale de la lista principal y conserva todos los movimientos.
- **Aviso de costo pendiente.** El inicio del panel ya no muestra el aviso general. Avisa solo si hay ventas con costo pendiente hace **más de 12 días** desde la fecha de la venta (una de 12 días no avisa; una de 13 sí). El aviso abre `/admin/costos?todo=1&costo=pendiente&dias=12`, que se recalcula en cada visita: al completar el costo, la venta sale de la lista y del aviso.

Migración `0031_compras_listas_asignaciones` (solo aditiva): tabla `import_purchase_suggestions` con protección de filas y columna `mode` en `admin_record_archives`. Aplicada en Supabase el 06/12/2026.

Vista previa ficticia con este escenario: `PREVIEW_COMPRAS_ESCENARIO=1` en `scripts/preview-pedidos.ts` (configuración local «vista-compras-3164-dev»; datos en `scripts/dev-compras-escenario.ts`).

## Yenes y ruta Japón → Miami → Argentina (06/12/2026, segunda tanda)

- **Compras en yenes.** La moneda del precio original admite JPY además de RMB, USD y ARS. Como con el yuan, se cargan los yenes por dólar (referencia diaria del BCE o la del agente) y los pesos por dólar; los pesos por yen salen de ahí. La comisión pagada en USD funciona igual. Los yenes se muestran sin decimales.
- **Envíos Japón → Miami** (`/admin/compras?vista=miami`). Se arma un envío eligiendo compras y cantidades, igual que un despacho. Solo tiene dos etapas, con fecha real: «Salió de Japón» y «Llegó a Miami». Los pedidos con unidades en el envío ven el hecho en su línea de tiempo y el artículo «En camino»; su etapa no pasa de «enviado por el proveedor» hasta el despacho a Argentina. Mientras se arma se puede corregir o quitar cada renglón. Un envío a Miami no se recibe en Argentina ni admite «En tránsito».
- **Costos por tramo, en la moneda en que se pagaron.** Cada envío o despacho guarda la moneda (USD, JPY o ARS), el importe original y la cotización en pesos por unidad. Lo que se reparte por unidad son siempre los pesos. Japón → Miami: envío (yenes o dólares) e impuestos. Miami → Argentina: envío en dólares; los impuestos son opcionales (0 = sin impuestos; vacío = «Pendiente»).
- **Despacho a Argentina que junta varias cosas** (`/admin/compras?vista=despachos`). Se pueden sumar en el mismo despacho:
  - unidades que ya llegaron a Miami, de uno o varios envíos;
  - compras hechas en Miami;
  - compras que viajan directo (por ejemplo, desde China).

  Lo que llegó a Miami sale primero. Lo que todavía viaja a Miami no se puede despachar: el selector lo muestra como «viajando a Miami» y el servidor lo rechaza.
- **Costo de cada unidad.** Suma su parte de los dos tramos. Las unidades de un envío a Miami se cuentan por renglón de compra y se atribuyen a los destinos en este orden: ventas, pedidos, stock propio, uso personal. Así un pedido toma su parte del envío a Miami aunque sus unidades se hayan asignado mientras viajaban. Al cerrar los costos de la compra, cada tramo a Miami tiene que haber salido y tener el envío cargado.
- **Lo que no se puede quitar.** Las unidades que viajan o esperan en Miami no se pueden quitar de la compra. Una compra con envíos a Miami muestra esa dependencia al eliminarla.
- **Límite conocido.** Los daños o faltantes se registran al recibir en Argentina: no hay una revisión de mercadería en Miami.
- **Pestañas en lugar de desplegables apilados.**
  - Cada despacho y cada envío a Miami: contenido, costos y reparto, seguimiento.
  - El detalle de la compra: despacho y stock, resumen y costos, destinos, recepción, pagos y adjuntos.
  - Un enlace con ancla (por ejemplo `#recepcion`) abre la pestaña que la contiene.
- **Menú del panel reorganizado.** Secciones: Inicio · Ventas · Pedidos y entregas · Mayorista · Compras e importaciones (Compras, Armar lista, Despacho a Miami, Despacho a Argentina, Proveedores, Reposición) · Productos y stock · Clientes · Cobros y facturación · Contabilidad · Promociones · Configuración.

Migración `0032_compras_yen_miami` (solo aditiva):
- en `shipments`, las columnas `leg`, `freight_currency`, `freight_original_minor`, `customs_currency`, `customs_original_minor` y `customs_rate_10k`;
- la tabla `import_transit_parcels`, con protección de filas.

Aplicada en Supabase el 06/12/2026, junto con la `0031`.

## Factura de Samurai y moneda de los gastos (06/12/2026, tercera tanda)

- **Cargar desde la factura PDF** (solo facturas de Samurai Sword Tokyo con texto, como las que manda su tienda). En «Registrar compra», «Cargar desde la factura de Samurai (PDF)»:
  - lee número de pedido, fecha, renglones (nombre en una o dos líneas y JAN si lo trae), cantidades, precio unitario y total, y el resumen (Products, Shipping, US import duties and taxes (DDP), Merchandise Processing Fee (MPF), Payment processing fee, Points, Amount Due);
  - completa proveedor «Samurai Sword Tokyo» (o el nombre guardado que contenga «Samurai»), fecha, referencia «Pedido #…», moneda JPY con la cotización automática, productos y precios;
  - los cargos quedan como gastos **en yenes**: envío (por unidades), DDP y MPF como impuestos (por valor), comisión de pago como «Otros» (por valor);
  - propone el producto del catálogo por código (FB-02, M6, OP-18…) y palabras del nombre, solo entre productos japoneses del formato que dice la factura y solo con un ganador claro; si no, pide elegirlo. Lo elegido al guardar se recuerda por nombre (`admin_settings`, `invoice_product_map_samurai`);
  - controla sumas y avisa si ya existe una compra de Samurai con ese número; los puntos descontados se avisan para restarlos a mano;
  - **nada se guarda hasta «Guardar compra»**; entonces el PDF queda como adjunto privado de la compra;
  - sin OCR ni IA: un PDF escaneado (imagen) no se puede leer y se carga a mano.
- **Envío Japón → Miami sugerido:** si un envío a Miami lleva **todas** las unidades de una sola compra y esa compra tiene envío o impuestos cargados, el formulario de costos del tramo los propone con la cotización de la compra (solo completa; el dueño guarda). Recordatorio: con despacho, el envío y los impuestos de la compra no se cuentan (se usan los del tramo); los «Otros» (comisiones) se suman siempre.
- **Moneda de los gastos de la compra:** pesos, dólares o la moneda de la compra. Se guarda moneda, importe original y (en reparto manual) el reparto tal como se escribió; se reparte en pesos convertidos con la cotización de la compra (dólares: la de pesos por USD). Un gasto en una moneda que la compra no tiene se rechaza.
- **Gastos de Contabilidad** (manual, plantillas, resumen, publicidad y egresos pagados de una compra): pesos o dólares; en dólares se guarda importe USD y cotización (escrita o la vigente) en `expense_details` y el gasto suma en pesos. Un reintento con la misma clave no duplica aunque cambie la cotización.

## Publicación y preventa

- **No mostrar** deja el destino privado. **Próximamente** anuncia la cantidad entrante de reventa. **Preventa** guarda el precio confirmado del destino y habilita la solicitud por tramo cuando el envío ya salió y la configuración comercial está activa. Las cantidades disponibles para entrega inmediata siguen el stock físico.
- Al solicitar la reserva con una cuenta verificada, se toma el cupo de un tramo concreto en una transacción. El pedido registra la solicitud y la retención. La seña del 20% se paga con los datos de transferencia del seguimiento y el comprobante queda en revisión. La reserva se confirma cuando la tienda registra la seña. El seguimiento solicita el 80% restante al llegar las unidades revisadas a Argentina, antes del despacho o al retirar.
- Si vence el plazo sin comprobante en revisión ni pago confirmado, el seguimiento deja de pedir transferencias y el cupo se recupera al procesar otra solicitud del tramo. El administrador también puede usar **Liberar unidades** en Compras. Un comprobante en revisión conserva el cupo hasta que el administrador lo revise. Si se rechaza tras el vencimiento y no hay un pago confirmado, las unidades pueden liberarse. Ante una transferencia tardía, la persona debe contactar a la tienda con su referencia.
- Para cancelar, usá el flujo de Pedidos y, si corresponde, su registro de reintegro. En Compras se pueden devolver las unidades del pedido cancelado al tramo de reventa antes de que se revise su recepción. Una vez revisadas, cualquier reclasificación de mercadería requiere revisar el caso en Pedidos y registrar el ajuste explícito de stock que corresponda.
- La preventa viene deshabilitada. Antes de habilitarla, definí el plazo de retención y cómo atender transferencias tardías y comprobantes en revisión. Configurá `IMPORT_PREORDERS_ENABLED=1` y `IMPORT_PREORDER_HOLD_HOURS` con el plazo elegido en horas enteras (entre 1 y 168). El precio confirmado debe ser de al menos $500 y múltiplo de $5 para que la seña sea un importe entero aceptado por el sistema de pagos.

Los adjuntos de compra y los comprobantes de clientes usan el almacén privado de comprobantes. Conservá el respaldo del almacén privado junto con el de PostgreSQL. La descarga de adjuntos de compra exige sesión de administrador.

## Vista previa local en Windows

Desde la raíz del proyecto, ejecutá `./scripts/preview-compras.ps1`. Usa el PostgreSQL aislado de `.local/dev-pg-compras`, puerto 54571, y el sitio en `http://127.0.0.1:3127`. Si la vista previa ya está abierta, podés usar la misma URL. La configuración de prueba habilita una retención de 24 horas y guarda adjuntos y correos localmente.

- Administrador: `admin.compras@example.test`
- Cliente: `cliente.compras@example.test`
- Segunda cuenta: `otra.compras@example.test`
- Contraseña de las tres cuentas: `Demo-Compras-2026!`

Entrá a `/admin/compras` para comenzar. En `/proximamente` podés recorrer las publicaciones creadas desde el panel. Usá importes y archivos ficticios para la prueba.


## Lista pegada del proveedor (06/12/2026)

- En «Registrar compra» → «Pegar lista del proveedor» se pega el texto tal como lo manda el proveedor, un producto por renglón: «2x m6a 560», «op14 x3 95 c/u», «1 caja sv8a 72», «m6 4 81,50».
- Cantidad: «2x», «x2», «2 cajas», «2 u»; sin marca y con dos números, el primero es la cantidad. Precio: el último número, en la moneda elegida en la compra. El dueño indica si es por unidad o total del renglón; «c/u» o «total» en el renglón mandan sobre esa opción.
- Código: se compara con el código que lleva el SKU del producto (M6A-JP-BOX → m6a, ONE-PIECE-OP-14-JP → op14, DRAGON-BALL-FB02-JP → fb2 = fb02). Por defecto propone la caja; si el renglón dice sobre/pack, el sobre; si dice jp/cn, ese idioma. Productos retirados no se proponen.
- Si no hay coincidencia o hay más de una, el renglón queda para elegir el producto (con botones de los candidatos). Lo elegido se recuerda por código al guardar la compra (misma tabla de asociaciones que la factura de Samurai).
- Se ignoran saludos y renglones de «Total», «Envío» o «Shipping». Si el formulario ya tenía productos, la lista se agrega al final. Nada se guarda hasta «Guardar compra».

## Armar lista sin tachados y despachos por destino (06/12/2026)

- En «Armar lista», un producto marcado «Pedido al proveedor» en la ficha del pedido mayorista (se ve tachado) no suma faltante; si todo el pedido está tachado, el pedido no aparece.
- Los despachos se nombran por destino: «Despacho a Miami» (primer tramo, sale de Japón o de China hacia la casilla) y «Despacho a Argentina». La ficha de la compra pregunta «¿A dónde mandás esta compra?» con los dos botones. El aviso al cliente del primer tramo dice «Salió hacia Miami».
- **«Pedido al proveedor» automático (pedido del dueño):** se quitó la casilla manual. Un producto del pedido mayorista queda tachado como pedido cuando se le asignan todas sus unidades desde una compra; con parte asignada muestra «2/3 u. asignadas · Falta asignar 1». La lista de pedidos sigue mostrando el avance por producto («2/3 pedidos»). El servidor rechaza marcar a mano. Las marcas manuales anteriores se respetan como «Marcado a mano antes» (siguen fuera de «Armar lista») y se pueden quitar con «Quitar marca». La nota interna sigue igual.

## Entrega al cliente, checklist automático, seguimiento por despacho, vista compacta y número de compra (09/12/2026)

Rama `codex/compras-importaciones`, local, sin publicar. Requiere la migración `0034_pedidos_entrega_compras_numero` (sin aplicar en Supabase).

- **Pago y entrega por separado (mayoristas).** En la ficha, debajo del resumen, la casilla «Pedido entregado al cliente» guarda fecha y hora (`order_tracks.customer_delivered_at` y quién lo marcó). La fecha se puede corregir y la casilla se puede desmarcar. Cada cambio queda en el historial interno (`order_events`, tipo `delivery`, sin texto para el cliente). No cambia la etapa, no avisa al cliente y no mueve stock. La migración marca como entregados los pedidos que ya estaban en etapa «Entregado», con la fecha de esa etapa. Llegar a la etapa «Entregado» también completa la casilla si estaba vacía.
- **Lista mayorista en tres secciones.**
  - **Activos:** saldo pendiente, entrega pendiente o las dos cosas.
  - **Finalizados:** pago completo y entrega marcada. Va al final, separado y en verde.
  - **Cancelados y cerrados por pérdida:** conservan su trato propio y aparecen solo si hay alguno.
  - Un pedido vuelve solo a Activos si se anula un pago, aparece saldo o se desmarca la entrega.
  - En «Logística», un pedido pagado del todo muestra la etiqueta verde **FINALIZADO** y debajo «Pendiente de entrega» o «Entregado dd/mm». Si se entregó con saldo, dice «Entregado … · saldo pendiente».
- **Checklist de compra automático.** Cada producto del pedido muestra ✅ comprado (tachado), 🟡 parcial o ⬜ sin comprar, con «3/5». Las unidades salen de las asignadas desde compras (pueden venir de varias) y bajan si se quita una asignación. Arriba aparece «7 de 11 unidades compradas — 64%». Una marca manual vieja cuenta como el producto completo, sin sumar además lo asignado. Las notas por producto siguen igual.
- **Seguimiento por despacho** (interno del panel). La cadena es compra → asignación → despacho.
  - Por cada despacho donde viajan unidades del pedido se ve:
    - origen → destino, estado, empresa y unidades de este pedido;
    - fecha de salida y número de guía con «Copiar»;
    - «Seguir envío», solo para FedEx, DHL, UPS, USPS y Japan Post/EMS, o si la guía ya es un enlace.
  - En la lista se ven dos despachos y «+N despachos más». En la ficha, la sección «Despachos vinculados» detalla qué productos y cuántas unidades van en cada uno.
  - El tramo Japón → Miami queda como historial junto al Miami → Argentina.
  - Los datos se leen en vivo de `shipments`: cambiar la guía en Despachos cambia todos los pedidos vinculados.
  - El tramo a Argentina se atribuye por unidades concretas (`import_parcels` por asignación). Dos clientes con el mismo producto no ven despachos ajenos.
  - Origen: China (compra en RMB), Japón (JPY), Miami (si pasó por Miami) o «Exterior» (compras en dólares, que pueden venir de cualquier país).
  - **Límite conocido:** el tramo a Miami se registra por renglón de compra, no por unidad. Su reparto entre pedidos usa el orden fijo ya existente (`transitShares`: ventas, encargos, reventa, personal). Si dos pedidos comparten un renglón que viajó en parte, la división entre ellos sigue ese orden.
- **Vista compacta de cada compra** (lista de Compras). Cada compra muestra:
  - hasta 6 miniaturas con su cantidad y nombre corto, más «+X más»;
  - unidades y productos distintos;
  - proveedor, fecha, total en la moneda original y ≈ USD (si la compra está en otra moneda y hay cotización);
  - estado, asignadas/stock/sin asignar y despachadas/faltan despachar.
- **Número de compra #N.**
  - Las compras existentes se numeran por fecha de creación (desempate por id) y las nuevas toman el siguiente número.
  - La secuencia de PostgreSQL es segura con altas simultáneas. Los números no se reutilizan aunque se elimine la compra.
  - Se conservan el id interno (`CO-…`) y la referencia del proveedor.
  - El número se ve en la lista, la ficha, el selector de despachos, las asignaciones, el historial de movimientos y los costos vinculados.
  - Escribir «#24» en el buscador de Compras o del panel encuentra la compra 24.
- **Factura con un producto desconocido** (por ejemplo, Magikarp de la factura #131149).
  - El renglón queda en rojo con lo que falta: producto, cantidad o precio. El resto de lo leído se conserva.
  - Se puede buscar y elegir un producto existente o «Crear como artículo interno». El artículo interno (`internal_articles`, id `interno-…`) existe solo para compras y costos. No se publica, no tiene precio de venta y al recibirlo no suma stock de la tienda.
  - La asociación se recuerda para las próximas facturas, como las demás.
  - El servidor también rechaza un renglón con producto inexistente e indica el número de renglón.
- **Correcciones de integridad en el informe de gastos** (`spending.ts`):
  - una compra **eliminada** ya no suma gastos (una archivada con movimientos sí, porque se pagó);
  - el envío y los impuestos del tramo a Miami ahora se cuentan;
  - cuando el despacho a Argentina tenía envío, el envío propio de la compra ya no desaparece.
- Pruebas: `tests/pedidos-entrega-despachos.test.ts` cubre los 13 escenarios pedidos en una base descartable.
- Vista ficticia: `PREVIEW_COMPRAS_ESCENARIO=1` suma, además del escenario anterior:
  - guías de seguimiento y el tramo Miami → Argentina;
  - Andrea, cobrada y entregada; Diego, cobrado sin entregar; Eva, entregada con saldo;
  - una compra de Samurai con un artículo interno.
- Capturas: `node scripts/capturas-entrega-despachos.mjs` → `docs/capturas/entrega-despachos/`.

### «Próximamente» solo con lo que no es de nadie (corrección del dueño, 09/12/2026)

- **Problema:** la sección mostraba productos que en realidad ya eran de alguien.
  - **Compras eliminadas:** sus unidades seguían contando. Así aparecían Inferno X, Mega Brave, 30th Celebration, Abyss Eye, Ruler of the Black Flame y las 151.
  - **Unidades sin vincular:** las que se compraron para pedidos abiertos, pero todavía no se vincularon a esos pedidos, contaban como libres. Por ejemplo, 14 Aura Seeker sin asignar, mientras los pedidos piden 15 y solo hay 3 vinculadas.
- **Regla nueva** (`src/features/importaciones/free-incoming.ts`): lo libre se calcula como
  - lo que viene en compras no eliminadas (stock propio marcado «Próximamente» más las unidades sin asignar);
  - menos lo que todavía necesitan los pedidos abiertos (mayoristas aprobados y encargos), que es la cantidad menos lo cubierto, con el mismo criterio que «Armar lista».
- Un producto aparece solo si le queda alguna unidad libre. «Ocultar» y «Mostrar» del panel siguen igual.
- El panel (`/admin/productos`) sigue mostrando todo lo que viene, sin descontar pedidos. Solo deja de contar las compras eliminadas, igual que el informe de gastos; una compra archivada con movimientos sigue contando.
- Con los datos reales del 09/12 (solo lectura), quedarían Aura Seeker (2 libres), Dragon Ball FB01, FB02, FB09, FB10 y One Piece OP-18. Storm también tendría 3 libres, pero está oculto desde el panel.


### «Próximamente»: las unidades sin destino ya no se publican solas (corrección del dueño, 11/12/2026)

- **Problema:** seguían apareciendo cajas compradas para mayoristas: Aura Seeker, Dragon Ball FB01/FB02/FB09/FB10, One Piece OP-18, Inferno X y Abyss Eye.
  - Salían de unidades **sin asignar** de compras en borrador (#1, #6, #8, #9, #11, #13 y #14).
  - La regla del 09/12 las tomaba como libres siempre que no hubiera un pedido abierto que las reclamara. Una compra para mayoristas sin pedido cargado (o con pedidos ya cerrados) quedaba publicada.
- **Regla nueva:** la tienda solo publica las unidades destinadas a **stock propio (reventa)** con visibilidad «Próximamente» o «Preventa». Después descuenta lo que piden los pedidos abiertos, como antes.
  - Una unidad sin destino puede ser para un mayorista: no se publica.
  - Para anunciar algo, se destina a stock propio en la compra, o se fuerza con «Mostrar» en Configuración → Tienda.
- El panel (`/admin/productos`) sigue viendo todo lo que viene, incluidas las unidades sin destino.
- Con los datos reales del 11/12 (solo lectura), solo quedaría como candidata la caja china 30th (compras #3 y #4, destinadas a reventa). Hoy no aparece porque la cubren pedidos o porque está oculta.
- Código: `incomingProducts(…, { includeUnassigned: false })` en `src/features/importaciones/free-incoming.ts`. Pruebas: `tests/proximamente-libres.test.ts`, `tests/pedidos-entrega-despachos.test.ts`.

## Asignar compras a un pedido: recientes primero (16/12/2026)

En el pedido (mayorista o encargo), «Asignar unidades de una compra» dejó de ser un desplegable con todas las compras. Ahora, por cada línea con unidades pendientes:

- **Fecha efectiva de la compra:** la fecha real de compra al proveedor (`ordered_at`) si está cargada; si no, la fecha de la compra (`purchased_at`). Es la misma regla que ya usan los despachos y la contabilidad (`coalesce(ordered_at, purchased_at)`).
- **Recientes:** se muestran solo las compras con unidades libres del MISMO producto de hasta **10 días** de antigüedad, contadas en **días calendario de Argentina** (America/Argentina/Buenos_Aires; la compra del 07/12 a las 00:01 tiene 10 días el 17/12 y entra; la del 06/12 a las 23:59 tiene 11 y no). Orden: la más reciente primero (a igual fecha, el número de compra más alto).
- **Sin recientes:** se muestra igual la compra más reciente con unidades libres, con un aviso.
- **Anteriores:** botón «Ver compras anteriores (N)» (N = compras compatibles que quedaron fuera); se vuelven a ocultar con «Mostrar solo compras recientes».
- **Buscador:** recorre TODAS las compras compatibles con unidades libres, también las de más de 10 días: «#24» o «24» por número (el número exacto va primero; un número también encuentra nombres o referencias que lo contengan), o texto por nombre de la compra, proveedor, referencia o id interno, sin distinguir mayúsculas ni tildes.
- **Tarjeta compacta:** número, proveedor y nombre personalizado (o referencia), fecha y antigüedad («Hoy», «Ayer», «Hace N días»), producto, disponibles de total, unidades ya en este pedido y asignadas a otros, costo unitario en la moneda de la compra (y el costo puesto en pesos si la compra está confirmada), estado del despacho y miniatura del catálogo. Cantidad con [−] [+] (botones de 44 px) y «Asignar».
- **Propuesta:** si hay una única compra compatible, queda resaltada con la cantidad sugerida (lo que falta, sin superar lo disponible). No se asigna nada hasta tocar «Asignar».
- **Asignaciones ya hechas:** se muestran siempre arriba (en tarjetas, sin tabla ancha), aunque sean de compras antiguas, con costo, viaje y «Quitar».

Reglas que no cambiaron: el servidor (`assignPurchaseUnits`) sigue siendo la fuente de verdad de lo disponible y lo recalcula bajo los candados de la compra y de compromisos (`cost-purchase:…`, `import-commitments`), así dos pedidos a la vez no pueden tomar la misma unidad; exige el mismo producto; no supera lo que falta de la línea; se puede dividir una línea entre varias compras y asignar en partes. No se tocan registros históricos ni costos, seguimiento o logística. Sin migración.

Código: reglas puras en `src/features/importaciones/assignment-candidates.ts` (ventana, orden, conteo, búsqueda, propuesta), datos en `orderAssignmentView` y pantalla en `src/components/admin-assignment-picker.tsx`. Pruebas: `tests/asignacion-compras-recientes.test.ts`. Vista ficticia: `PREVIEW_ASIGNACION=1` (escenario `scripts/dev-asignacion-escenario.ts`).

### Cargar compra con IA y comisión de Taobao (16/12/2026, rama `feature/ia-compras`)

**Qué hace.** En Compras e importaciones → Registrar compra, arriba de todo, «Cargar compra con IA» (también un botón verde en el encabezado). Se sueltan, pegan (Ctrl+V) o eligen capturas (en el celular abre la galería), se ven miniaturas, se quitan o agregan, y recién al tocar **«Analizar compra»** se envían al proveedor de IA (aviso discreto en el panel). La carga manual, la lista del proveedor y la factura PDF de Samurai siguen igual.

- **En el navegador:** las capturas idénticas se descartan (sha256); las grandes se reducen (ancho ≤ 1400 px, JPEG 0,9) y las muy largas (scroll de un pedido) se parten en tramos con solapamiento, porque el servidor reduce cada imagen a 1568 px de lado mayor (`src/lib/image-compress.ts`).
- **Tandas:** hasta 3 capturas (≤ 3,8 MB) por llamada para no pasar los ~26 s de Netlify; progreso «Analizando 2 de 4…» con `aria-live`. Cada tanda le pasa a la siguiente el último número de pedido para continuar pedidos cortados.
- **Lector** (`src/features/importaciones/fotos-ia.ts`): usa la integración compartida (`visionModel()`, `prepareAiImage`, `readingKey`, `cachedReading`/`saveReading`, `recordAiUsage` con `feature = compras_fotos`). Una tanda ya leída (mismas imágenes, mismo orden, mismo prompt y contexto) se reutiliza sin costo; «Reanalizar» la vuelve a leer. El prompt dice que el texto de las capturas es dato y nunca instrucción, y que no copie datos personales. Con `LECTOR_IA_SIMULADO=1` (solo vista local) devuelve una compra ficticia de Taobao en RMB.
- **Normalización** (`src/features/importaciones/fotos.ts`, pura): importes como texto → centavos enteros; números de pedido **siempre texto** (Taobao pasa los 19 dígitos); yen/yuan con la evidencia (元/円/CNY/JPY) y la plataforma (¥ en Taobao = RMB, en tiendas japonesas = JPY; si no se puede saber, «moneda desconocida» y no se guarda hasta elegirla); precio tachado ignorado (se usa el subtotal cobrado); sobres por caja ≠ cantidad; total del pedido ≠ precio unitario; cancelados, reembolsados, recomendados y repetidos por capturas superpuestas quedan **fuera pero visibles** («Incluir renglón»); el mismo producto en otro pedido se conserva.
- **Revisión** (tabla tipo planilla, `src/components/purchase-ai-review.tsx`): Foto (recorte de la captura) · Producto · Cantidad · Precio unitario · Subtotal · Estado (verde identificado, amarillo para revisar, rojo con faltantes, gris fuera). Acciones masivas: confirmar productos propuestos, marcar dudosos revisados, crear artículos internos para los que no tienen producto. Por renglón: crear artículo interno, **«Crear producto para la tienda»** (la tienda no da de alta productos desde la web: se guarda como artículo interno con la nota `[pendiente-producto-tienda]` y se explica en pantalla), **«Crear single»** (artículo interno de carta con la nota `[single]` e `intent: "single"` en `ai_data`; las publicaciones las crea el trabajo de singles) e «Ignorar renglón».
- **Controles de suma por pedido:** productos contra lo pagado (total − envío − cargos − impuestos). Si suman de más, «Repartir descuento por valor» baja los precios en proporción y la suma queda **exacta** (BigInt; si sobra un centavo que no se puede expresar con precios enteros, separa unidades del renglón con 1 centavo de diferencia). Si suman de menos, «Agregar como cargo» (gasto «Otros»). Nada se corrige en silencio.
- **Compra posiblemente duplicada:** misma referencia, o mismo proveedor + fecha (±36 h) + importe de mercadería en la misma moneda → aviso con enlace a la compra existente (`POST /api/admin/compras/fotos/duplicados`). No bloquea.
- **Varios pedidos o tiendas:** «Registrar todo como una sola compra agrupada» o «Separar una compra por proveedor o número de pedido». Separar crea una compra por pedido en un paso, cada una con su referencia, sus renglones y sus cargos leídos; la clave de cada una es `clave-base-pN`, así que reintentar después de un error no duplica. Los gastos agregados a mano y el total en USD solo se permiten con la compra agrupada.
- **Cargos del vendedor leídos** (envío del vendedor, comisión de la plataforma, impuestos cobrados): van como gastos «Otros» (no «Envío»/«Aduana», que el despacho reemplaza). Si la captura muestra un cargo de la plataforma, la comisión de Taobao arranca desactivada con aviso.
- **Memoria:** al guardar, cada nombre leído (`foto:<nombre original>`) queda asociado al producto elegido con el mismo mecanismo de la factura y la lista (`rememberedMap`, `PUT /api/admin/compras/factura`); la próxima lectura lo propone como «recordado».

**Comisión de Taobao.** Compra Taobao/Tmall en RMB → «Aplicar comisión de Taobao» marcada sola con el porcentaje predeterminado (Configuración → Cotizaciones, `admin_settings` clave `compras.taobao_fee_bps`, 300 = 3 %), editable en cada compra. Resumen: Mercadería · Comisión Taobao N % · Total de compra · equivalente USD · equivalente ARS.
- Se calcula sobre la mercadería neta (los precios ya llevan el descuento repartido), con un solo redondeo; es **una** fila `cost_expenses` `comisiones_compra`, `Taobao · N%`, repartida por valor, que entra en el costo por unidad al cerrar.
- Se recalcula en el navegador al cambiar cantidades, precios o porcentaje, y en el servidor en cada guardado: al editar, los gastos se borran y se recalculan, así que **nunca se duplica**. Se puede desactivar y «Confirmar comisión como definitiva»; mientras sea estimada, la compra no se puede cerrar.
- Con el total real pagado en USD, la comisión es la diferencia real y el porcentaje se desactiva (el servidor rechaza los dos juntos). También rechaza el porcentaje si ya hay un gasto «Otros» de comisión de la plataforma o de Taobao.
- **Contabilidad:** la comisión aparece en «Comisiones»: como estimada mientras no se confirme y como registrada después, una sola vez (probado con `spendingReport`).

**Fotos por renglón** (contrato con singles, `docs/CONTRATOS-IA-SINGLES.md` §3). Tabla `cost_purchase_item_media` (migración `0038_compras_ia.sql`, RLS y REVOKE; **sin aplicar en `.local/dev-pg` ni en Supabase**).
- Al guardar la compra, cada captura sube una vez (una por pedido HTTP, `POST /api/admin/compras/fotos/guardar`) al almacén **privado** de comprobantes. Se crea una fila `captura` por renglón que aparece en ella, y una fila `producto` por recorte (sharp, con el recuadro de la IA). Las cartas gradeadas llevan una foto por ejemplar (`unit_index` 1…cantidad) cuando hay tantas fotos como unidades.
- Es idempotente por renglón + rol + sha256 + unidad. `ai_data` guarda lo leído (nombres, código, variante, idioma, juego, tipo, calificación, empresa, certificado, pedido, tienda, precio original, moneda, `intent`), sin datos personales.
- En el detalle de la compra, «Fotos de los productos» muestra las miniaturas y las capturas por renglón, y permite agregar o reemplazar la foto del renglón o de un ejemplar (`POST /api/admin/compras/fotos/renglon`, `source = foto_propia`, conserva `ai_data`).
- Las imágenes solo salen por `GET /api/admin/compras/fotos/[mediaId]` (administrador, `private, no-store`). Las capturas completas nunca se publican.
- Helpers: `listItemMedia(db, purchaseId)`, `readItemMedia(db, mediaId)`, `readItemMediaWithRow`, `saveCaptureMedia`, `replaceItemPhoto` en `src/features/importaciones/item-media.ts`.

**Límites.**
- No se probó contra el proveedor real (no hay clave en el entorno de desarrollo): las pruebas simulan el SDK y la vista local usa el lector simulado. La precisión real de Haiku con recuadros de fotos y capturas en chino o japonés hay que comprobarla con capturas reales del dueño.
- Si falla la subida de una captura después de guardar, la compra queda guardada y se avisa: las fotos se agregan desde el detalle.
- No se leen totales en USD de la tarjeta. «Crear producto para la tienda» no crea un producto publicable.

## Pantalla de despachos simplificada (22/12/2026)

Las vistas a Miami y a Argentina muestran cada despacho con su estado, su recorrido y un próximo paso. «Llegó todo bien» recibe todo lo pendiente; «Llegó una parte, o hay faltantes o daños» abre la recepción por producto; «Llegó, lo reviso después» solo registra la llegada. Productos, costos, fechas y seguimiento están en «Ver detalle». El armador se abre con «+ Nuevo despacho» y se guarda en un paso. Las reglas de reparto, stock y asignación no cambiaron.

## Stock en camino: singles (24/12/2026)

- Las cartas se compran como artículos internos y por eso no aparecían. Ahora cada ejemplar es una fila en la sección «Singles», con su foto, costo, precio, ganancia y despacho.
- No se cuentan los vendidos, excluidos ni recibidos. Una carta comprada sin publicación aparece con el nombre de la compra y «sin publicación». Los demás artículos internos (accesorios, otros) siguen afuera.
- El estimado de envío e impuestos por unidad es distinto para singles y para sellados.
- Valen la misma fecha «Contar compras desde» y las compras quitadas a mano.
- En «Cómo va el negocio», un single publicado que todavía no llegó cuenta solo en camino, ya no también «en la tienda».

## Stock en camino: contar desde una fecha (24/12/2026)

- `/admin/productos/en-camino` y «Cómo va el negocio» solo suman compras con fecha desde `stock_en_camino.desde` (`admin_settings`, editable en la pantalla; inicial 12/12/2026). Código: `src/features/importaciones/incoming-since.ts`.
- Motivo: antes de esa fecha no se separaba el stock propio de lo de los pedidos, y mercadería ya entregada figuraba libre. Las compras anteriores se muestran en un desplegable; no se borran ni se modifican.
- **Quitar compras a mano:** en «Elegir compras» se destilda la compra entera, o con «Quitar compra» dentro del producto. Es reversible y no borra ni modifica la compra. Se guarda una fila por compra en `admin_settings` (`stock_en_camino.quitada:<id>`).
- No cambia «Stock propio» de Compras ni «Próximamente» de la tienda.

## Planilla de costos (24/12/2026)

- `src/features/costos/unit-costs.ts` calcula el costo por unidad desglosado de cada renglón de compra según su despacho; lo usan **Stock en camino** y **Productos → Costos**. Solo lee.
- **Dólares:** cada importe se pasa a USD con la cotización con la que se pagó (la de la compra; en el despacho, la del envío o la de los impuestos). El precio de venta usa la de hoy. Por eso la ganancia en pesos no es siempre la de dólares por la cotización actual. El margen se calcula en dólares.
- **Comisión de compra:** la de Taobao o la diferencia con lo pagado. Las comisiones de venta (medios de pago) no se restan.
- **Costo promedio** (`average-sheet.ts`): todas las compras no archivadas, ponderado por unidades. Si hay unidades con todos los importes, usa solo esas; si no hay ninguna, muestra lo cargado como «hasta ahora» y no calcula ganancia. El costo cargado a mano se ve aparte y no entra. En una compra cerrada, el desglose siempre suma el total congelado.
- **Historial de costo (24/12/2026, `cost-history.ts`):** al abrir un producto, una fila por compra con el cambio en dólares contra la anterior. Compara el costo final solo si las dos compras tienen todos los importes; si no, el precio de compra. Menos de 1 % cuenta como sin cambios. «Precio para revisar» = la última compra subió y el precio de hoy no llega al 57 % con ese costo. Las cartas no se comparan entre sí.
- **Descargar Excel** en Stock en camino, Costos y Precios y rentabilidad (`/api/admin/productos/excel`, solo administrador): usa los mismos filtros y estimados que la pantalla (`sheet-views.ts`), importes numéricos en USD y pesos, y el historial en otra hoja. Solo lee.
- «Precios y rentabilidad» usa este mismo promedio cuando está completo y, si no, el costo a mano. «En qué invertir» conserva su propia regla.

## Impuestos pagos → stock, y conteo al llegar (25/12/2026)

- Al guardar los impuestos de un despacho a Argentina (importe mayor a 0) con la casilla marcada, lo propio pasa a stock disponible. Lo de los clientes queda para su pedido. El tramo a Miami nunca suma stock.
- Desde ese momento el **Inicio** muestra el recuadro «Contá lo que llegó»: por producto, cuánto se pidió y cuánto llegó. Al confirmar se corrige el stock y el recuadro desaparece. También aparece si un despacho figura recibido y quedó algo sin revisar.
- Lo que falta sale primero del stock propio y recién después de lo asignado a clientes. Lo que sobra se suma al stock. Una corrección que dejaría el stock en negativo, o por debajo de lo entregado, se rechaza entera.
- Unidades dañadas u otro producto: «Corregir lo que llegó», en el despacho.
- Un despacho sin impuestos (por kilo) no pide el conteo al cargar costos: se recibe con «Llegó todo bien».
- El aviso se guarda en `admin_settings` (`conteo_despacho:<id>`), sin migración. Código: `src/features/importaciones/ingreso-stock.ts` y `src/components/arrival-count.tsx`.

## «Stock propio» retirado (25/12/2026)

Se sacó del menú de Compras por pedido del dueño. Asignar stock y vender una preventa se hacen dentro de cada compra. El enlace viejo lleva a «Stock en camino». No se borró ningún dato.

## Costos y rentabilidad, una sola pantalla (25/12/2026)

- `/admin/productos/costos` reúne «Costos» y «Precios y rentabilidad»: desglose del costo, costo promedio, precio, ganancia, margen y sugerido. «+» abre el historial por compra. Probar un margen o un descuento no cambia precios. El enlace viejo redirige.
- El Excel trae tres hojas: rentabilidad, costos e historial de compras.
- **Calculadora:** se elige un producto y su precio de compra, y estima comisión, envío e impuestos con las compras completas ya cargadas. No guarda nada. Código: `src/features/costos/estimador.ts`.

## Costos: Samurai aparte del resto (31/12/2026)

- **Regla del dueño:** lo pagado a Samurai ya incluye el producto, el envío y los impuestos hasta Estados Unidos. Después solo se paga el envío a Argentina, con una tarifa única por kilo y sin impuestos aparte.
- `/admin/productos/costos` tiene dos planillas. **Comprado en Samurai:** «Pagado a Samurai (hasta EE. UU.)» + «Envío a Argentina (por kilo)» = costo. **El resto:** las columnas de siempre. Se reconoce por el proveedor («Samurai…» o «SAMURASWORDSHOP», `src/features/costos/samurai.ts`).
- Un producto comprado en los dos lados figura en ambas, cada una con el costo de sus compras y el aviso «También comprado en…». Los totales de arriba lo cuentan una sola vez, con el promedio de todas.
- **El envío del despacho se suma al de la factura, no lo reemplaza** (en las demás compras sí lo reemplaza). Si el tramo a Miami repite el envío de la factura (hasta 5 % de diferencia) no se suma dos veces; si es otro importe, es el envío por kilo a Argentina cargado en ese tramo.
- **Envío a Argentina sin pagar:** se estima con la tarifa por kilo (USD 38, dato del dueño; se edita en la misma pantalla) × un peso aproximado según el tamaño: 2,5 g por carta con embalaje, unos 0,38 kg por caja de 30 sobres. El peso sale del único envío real cargado (15 cajas, USD 210), suponiendo que se pagó a USD 38. Dice «aprox.» y no cuenta como costo completo. Al cargar el importe del despacho pasa a ser el exacto.
- El Excel suma la hoja «Samurai». Stock en camino usa el mismo cálculo. Solo lee: no cambia compras, despachos ni precios.
- **Pedido mayorista y cierre de la compra** (`orderLinkedCosts`, `dispatchedCosts`): en Samurai suman la factura (producto, envío e impuestos hasta EE. UU.) más el envío a Argentina del despacho, igual que la pantalla de Costos. Los demás proveedores siguen igual: el despacho reemplaza al envío y los impuestos de la compra.
  - Mientras falta el envío a Argentina, el del pedido queda «Pendiente» y la compra no se puede cerrar. Ahí no se usa el estimado por kilo.
  - Tramo a Miami (`samurai-legs.ts`, regla única): se compara el total del tramo con lo facturado por todas las unidades de Samurai que viajan en él. Si repite la factura (hasta 5 % de diferencia) o está en 0, no se suma; otro importe es el envío por kilo. Varios tramos parciales pesan por sus unidades.
  - Contabilidad («Costos por compra») y la tarjeta del despacho usan la misma regla: cuentan la factura y el envío a Argentina. Si todo el despacho es de Samurai, no pide impuestos.
  - Las compras ya cerradas no se recalculan.

## Link de compra en «Armar lista» (31/12/2026)

- Cada producto tiene una columna «Link de compra»: «Poner link», y una vez guardado «Comprar» (abre otra pestaña) y «Editar». Es un link por producto: se ve en todos los pedidos que lo incluyen. Vacío lo borra.
- Acepta el texto que copian Taobao y Tmall y toma la dirección de adentro. Solo http y https. Se guarda en `admin_settings` (`link_compra:<producto>`), sin migración; es privado del panel. Código: `src/features/importaciones/buy-links.ts`.
