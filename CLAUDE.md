# Instrucciones permanentes para Claude Code

## Encargo y prioridad

Construí una tienda Pokémon de un solo vendedor según `PROYECTO.md` y `DISENO.md`. Leé ambos y mirá las cuatro imágenes de `referencias/` antes de implementar. Los mensajes posteriores del dueño prevalecen sobre estos documentos. Registrá los cambios de alcance acordados para no perderlos entre sesiones.

La dirección visual ya fue aprobada. No vuelvas a preguntar si se quiere una tienda o marketplace, país, moneda, estilo, panel administrativo o pagos en línea. No vuelvas a proponer las versiones básicas descartadas.

Respondé en español rioplatense claro. El dueño no necesita supervisar tus decisiones técnicas ni cada línea de código.

## Forma de trabajar

1. Inspeccioná la carpeta y preservá cualquier trabajo existente. No sobrescribas un proyecto ajeno con un scaffold.
2. Ejecutá el hito actual de principio a fin: implementar, probar, corregir, revisar visualmente y preparar la entrega.
3. No preguntes `¿sigo?`, `¿instalo?`, `¿hago el commit?` o `¿corrijo este error?` dentro del alcance autorizado.
4. Resolvé decisiones técnicas normales por tu cuenta; documentá las importantes en `docs/DECISIONES.md`.
5. Enviá actualizaciones breves cuando haya un avance significativo o un bloqueo real, sin narrar cada comando.
6. Pedí revisión humana únicamente al completar un hito. Mostrá una URL local y capturas de escritorio/móvil si las herramientas lo permiten, resumen de lo que funciona, pruebas y limitaciones reales.
7. Esperá la aprobación de ese hito antes de comenzar el siguiente. No confundas este punto de revisión con permisos por cambios menores.
8. Si recibís correcciones, aplicalas juntas, verificá y volvé a mostrar el hito. No rehagas partes ya aprobadas sin necesidad.
9. Si faltan nombre, WhatsApp, fotos o catálogo real, usá configuración/demo explícita y seguí. No inventes esos datos.
10. Preguntá solo si la respuesta cambia el negocio y no está decidida, si falta una credencial indispensable o si una acción exige una autorización que no existe. Agrupá las preguntas.

## Autorización para desarrollo y Git

Están autorizados los cambios locales del proyecto, instalación de sus dependencias, migraciones de la base local de desarrollo, ejecución de pruebas, correcciones y commits de tu trabajo. Inspeccioná los scripts antes de ejecutarlos. No cambies configuración global de la computadora.

Si no hay repositorio propio en esta carpeta, inicializalo localmente; primero verificá que no estés usando accidentalmente un repositorio de una carpeta superior. Si Git no tiene identidad, no inventes un nombre/correo: seguí desarrollando y reportá ese pendiente una vez.

Usá una rama `feature/tienda-pokemon` para el desarrollo inicial, o conservá la rama de trabajo que el dueño haya elegido. Prepará commits lógicos, normalmente uno por hito validado técnicamente. Agregá solo archivos de este trabajo; inspeccioná el diff antes de commitear.

Si el dueño ya conectó `origin` para este proyecto, su destino es inequívoco y hay autenticación, hacé un push normal con `git push origin HEAD` al terminar un hito probado, sin reconfirmación. Publicar código en esa rama no equivale a aprobar el diseño ni a publicar el sitio. Si ese push dispara un despliegue público conocido, primero acordá una rama de preview o esperá autorización de publicación.

Sin remoto, conservá commits locales y no bloquees el desarrollo. No crees repositorios públicos ni configures un remoto supuesto. Un rechazo de autenticación o de protección de rama no autoriza a cambiar políticas ni a forzar el push.

No uses force-push, borrado de ramas ajenas, reset destructivo, reescritura de historia compartida ni cambios de visibilidad. No subas `.env`, bases de datos, usuarios, tokens o credenciales. No hagas merge a una rama protegida ni despliegues producción sin instrucción del dueño.

La configuración `.claude/settings.json` reduce confirmaciones rutinarias; no reemplaza los controles del entorno. No intentes evadir una denegación usando otro shell o cambiando la sintaxis. Ante un bloqueo, explicá qué falta y continuá las tareas independientes.

## Calidad obligatoria

- Una tienda utilizable, no una maqueta de enlaces vacíos ni una captura puesta como fondo.
- Conservá la fuerza visual de las referencias: composición japonesa, ilustración grande, tipografía con carácter y producto protagonista.
- La imagen de una carta en la ficha informa sobre la expansión; no crea una venta de cartas sueltas.
- Precios y cantidades se validan en servidor al preparar una consulta. El cliente no determina el total confiable.
- Abrir WhatsApp no acredita envío de mensaje, pago, reserva ni venta.
- Ninguna tasa de aparición se inventa. Toda garantía corresponde al SKU, idioma y región documentados.
- Cuentas y consultas se guardan en una base real. No simules autenticación con localStorage.
- Todas las acciones visibles deben funcionar o mostrar honestamente la limitación de demo.
- No agregues pagos, multivendedor, alta de productos desde la web, suscripciones, chat interno ni otras funciones fuera del alcance. **Cambio de alcance del dueño (13/10/2026):** existe un panel privado `/admin` solo para precio, stock, máximo por pedido y visibilidad (ver `docs/ADMIN.md`); el administrador es únicamente el correo de `ADMIN_EMAIL`, sin configuración el panel está cerrado.

## Continuidad

Creá y mantené `docs/ESTADO.md` con hito actual, aprobado/pendiente, decisiones, comandos útiles, pruebas ejecutadas, fallas pendientes y próximos pasos. Antes de terminar una sesión, dejalo actualizado. Al retomar, continuá desde ese estado en lugar de reiniciar el proyecto.

No marques como probado algo que no ejecutaste. Si faltan herramientas para una verificación visual o una integración, documentá exactamente ese límite. No ocultes errores ni reemplaces una integración real por una simulación sin identificarla.

## Entrega de cada hito

Respuesta breve: qué quedó listo, dónde verlo, qué comprobaste y qué necesita revisión del dueño. Las credenciales de prueba son solo locales y se entregan por un mecanismo local documentado, nunca como secretos reales en el repositorio.

La implementación empieza ahora con el hito 1. La revisión técnica es tu responsabilidad; la aprobación del dueño es sobre una sección completa y su experiencia.
# Cambios recientes que deben conservarse

Antes de continuar, leer la última revisión en `docs/CAMBIOS-HOME-Y-PAGOS.md` y el comienzo de `DISENO.md`. El dueño restauró la paleta original esmeralda/lima/crema/tinta, conservando el inicio tranquilo, productos protagonistas y condiciones de pago discretas. No restaurar el exceso de protagonismo de pagos ni banners antiguos. Estas correcciones prevalecen sobre las referencias anteriores. Mantener el cobro coordinado por WhatsApp y la búsqueda de cartas actual.

# Cambios de alcance del dueño (13/10/2026, segundo lote)

- La marca pública es **Vasconcelo** (`src/content/store.ts`). No inventar dominio, redes, teléfono ni identidad legal.
- El catálogo incluye **ediciones chinas (chino simplificado)** importadas desde las 16 carpetas locales del dueño: informe por ID en `docs/IMPORTACION-CHINA.md`, datos en `src/content/colecciones/origen/china/productos.json`. Siguen sin precio ni stock («Precio a confirmar», compra deshabilitada). Las fotos son de proveedores (`source: "supplier"`): no afirmar permiso de uso ni que sean del fabricante o del stock. El artículo 1027185914261 sigue pendiente (sin carpeta).
- El carrusel del inicio avanza solo cada 6 s (con pausa por mouse, foco, pestaña oculta y botón; arranca detenido con movimiento reducido).

# Cambios de alcance del dueño (13/10/2026, tercer lote)

- Banner móvil más corto; ficha de producto simplificada (nombre e idioma antes de la galería en celular; fuentes, probabilidades y detalle de garantías en desplegables cerrados).
- Cada caja/caja especial/kit muestra «Qué garantiza…» con tres cosas separadas: contenido físico confirmado, rarezas garantizadas **documentadas** (hoy ninguna: «sin confirmación documental») y, si existiera, composición observada (estimación, nunca garantía). Ver `docs/GARANTIAS.md`. No trasladar garantías entre cajas, sobres, ediciones o regiones.
- Las cajas de White Flare y Black Bolt van sin fondo blanco (derivados `*-sin-fondo.webp`, `scripts/colecciones/separar-caja.mjs`); no volver a una placa blanca.
- No hay fotos del stock real: no simular ninguna. Lo que falta aportar el dueño está en `docs/PENDIENTES-DEL-DUENO.md`. Los avisos «borrador» y «en preparación» se retiran solo cuando la sección esté realmente terminada.

# Cambios de alcance del dueño (13/10/2026, cuarto lote)

- Existen **mayoristas**: `/mayoristas` (30% sobre el precio minorista de catálogo, sujeto a condiciones por definir) y solicitud de cuenta mayorista (`/mayoristas/solicitar`, tabla `wholesale_requests`, estado en Mi cuenta, vista de solo lectura en `/admin/mayoristas`). **Siguen sin definir y no se deben inventar:** compra mínima, si el 30% se acumula con el 10% por transferencia y si la aprobación es manual o automática. Con `mayorista.activationEnabled = false` toda solicitud queda pendiente y nadie tiene precio mayorista. Ver `docs/POLITICAS.md`.
- **Consultar por encargo** (producto sin precio/stock o agotado) con **seña del 20%** sobre el importe cotizado y confirmado (saldo 80%). No es una compra ni una reserva; no se calcula seña sobre un precio inexistente ni sobre el carrito completo. Plazos, devolución de la seña, vigencia de la cotización y si aplican otros descuentos siguen sin definir.
- **Promociones:** «3 cuotas sin interés o 10% OFF por transferencia» valen para compras que incluyan **al menos una caja** (solo `kind: "box"`; no kits, bundles ni cajas especiales). Sobres solos no califican. El 10% no se extendió al efectivo. Regla única en `src/features/politicas/promociones.ts`.
- Los productos chinos tienen **título principal en español** (traducción descriptiva de la tienda, no oficial) y el nombre chino como dato secundario (`originalTitle`/`originalName`). No se cambiaron slugs.
- «Las cartas que querés encontrar» va justo después de los formatos del inicio.

# Cambios de alcance del dueño (13/10/2026, quinto lote)

- **Reemplaza** la instrucción del cuarto lote sobre títulos chinos en español: el nombre principal de las colecciones y productos chinos es **en inglés** (contrastado entre fuentes y rotulado como oficial, comunitario o descriptivo; ver `docs/NOMBRES-INGLES.md`). El sitio sigue en español: formato, contenido, botones y descripciones. El chino original, los nombres españoles de la tanda 4, las romanizaciones y las variantes en inglés son alias buscables. No se renombra una colección china con el nombre de una expansión inglesa distinta; «sparking» sigue sin asignar (pendiente del dueño).
- **Retirados:** los 8 sobres individuales de 20 cartas (`retired` en el catálogo, `active: false`; ficha directa «producto retirado», carrito viejo avisa, sin compra ni encargo). No se retiran cajas de 20 sobres, kits ni cajas especiales con sobres de 20 cartas. Una colección sin productos publicados deja de listarse.
- **Inicio:** se quitó la sección exclusiva «Ediciones chinas»; las colecciones chinas seleccionadas van en «Elegí tu colección» junto a las japonesas, con su idioma a la vista. Se conservan las cartas destacadas arriba y la franja de promociones.


# Cambios de alcance del dueño (14/10/2026, sexto lote)

- **Precios base en USD** (se cargan en `/admin`); la tienda muestra **pesos** como precio principal y USD en tamaño menor. Conversión con el **dólar blue, valor de venta** (DolarAPI, no oficial), precio unitario redondeado a **múltiplos de $100** (más cercano, mitades hacia arriba: interpretación de trabajo). Un solo servicio de conversión (`src/features/fx/convert.ts`); sin cotización utilizable el precio en pesos queda pendiente, nunca $0. Ver `docs/COTIZACION.md`. No se convirtieron precios ARS anteriores.
- El panel `/admin` ahora también edita **título, descripción, publicación, estado de stock (cantidad, desconocida, por encargo), fotos y cotización**; sigue sin alta de productos nuevos ni pagos. Seeds e importadores nunca pisan lo cargado en el panel. Ver `docs/ADMIN.md`.
- Cada consulta guarda una **instantánea de cotización** y precio USD; esta tanda **no** implementa cotización de encargos (solo precios de catálogo).
- **Portadas del aniversario** (solo fichas Vol.2 y Vol.3) y **ficha nueva de Bulbasaur como borrador sin confirmar**: el envase indica 9 tipos y 1 carta al azar; no se promete Bulbasaur hasta confirmarlo con el proveedor. No cambiar el banner ni las cartas destacadas del inicio.


# Cambios de alcance del dueño (15/10/2026, séptimo lote; rama `feature/carrito-ventas-rendimiento`, NO publicada)

- **Carrito lateral** (panel desde la derecha): se abre con el ícono y automáticamente al agregar (tarjetas y fichas); mismo estado que `/carrito`, una sola validación con el servidor (`src/features/cart/validation.ts`), foco/Escape/teclado, fondo bloqueado. Se retiró el aviso flotante «Agregaste…».
- **Pedido:** «Nombre y apellido» obligatorio en todos los pedidos (también retiro), validado en el servidor. **Retiro único** en Av. Rivadavia 14600 con el aviso «Consultá por WhatsApp el horario…» (no inventar horarios ni afirmar que se puede retirar sin confirmación). **Se eliminó «Coordinar por WhatsApp»** como método de pago; quedan tarjeta 3 cuotas, transferencia y efectivo con las mismas reglas (caja mínima, 10% solo por transferencia, no acumulables). Un carrito viejo debe elegir un método vigente.
- **WhatsApp:** subtotal y total en negrita (`*…*`), con nombre, entrega y método de pago; el envío sigue «a coordinar».
- **Admin → Ventas** (`docs/VENTAS-Y-STOCK.md`): ventas manuales con descuento atómico de stock, anulaciones, historial inmutable de movimientos (entradas/ventas/ajustes/anulaciones). Una consulta o un carrito nunca descuentan stock. **Requiere aplicar la migración 0001 en la base real antes de publicar.**
- **Mi cuenta:** avatar original (persona + rayo) hecho para la tienda; no hay imagen de Pikachu con permiso en el proyecto: no se reprodujo el personaje.
- **Mayoristas: PENDIENTE.** El dueño quiere cambiar esa sección pero todavía no definió qué. No tocarla ni resolver compra mínima, acumulación de descuentos ni aprobación de cuentas hasta recibir instrucciones.
- **Entornos:** `.env.local` apunta a la base de desarrollo local (`npm run dev:db`, PostgreSQL embebido en `.local/dev-pg`, con `ENTORNO_LOCAL=1`, que impide conectarse a servidores remotos). Las credenciales reales están respaldadas en `.local/backups/env.local.produccion` (ignorado por Git) y como variables de Netlify. En Netlify se conserva la conexión de sesión (5432) y `DATABASE_POOL_MAX=1`. Nada de esta tanda se publicó ni se hizo push.

# Cambios de alcance del dueño (17/10/2026, séptimo lote)

- **Consultas conectadas con ventas y stock:** `/admin/consultas` (ver `docs/CONSULTAS.md`). Reglas que no se rompen: «Consulta generada» (guardada antes de abrir WhatsApp) ≠ «Contacto confirmado» (lo marca el dueño); cambiar de estado o generar una consulta **no reserva ni descuenta stock**; solo una venta confirmada descuenta, y la conversión (venta + descuento + vínculo) es **una transacción** que reutiliza `registerSale`; vincular una venta existente **no** descuenta; anular devuelve el stock **una sola vez** y cierra el vínculo (queda como historia) para poder reconvertir; la consulta original no se reescribe; nunca dos ventas vigentes por consulta. Las métricas de consultas son de las **creadas** en el período; ventas e ingresos van por fecha de la venta y una venta anulada no cuenta. El teléfono del carrito es opcional.

# Cambios de alcance del dueño (22/10/2026, octavo lote)

- **Promoción caja + sobres, accesorios y recomendaciones:** ver `docs/PROMOCION-COMBO-Y-ACCESORIOS.md`. La promoción (10% en hasta 5 sobres por caja) la configura el dueño en `/admin/promociones`; **no inventar qué cajas y sobres participan**. Sleeves y top loaders se venden en packs de 5, a precio fijo en pesos ($1.000 y $3.500), con stock inicial 0 e imágenes ilustrativas (no fotos del stock real). No se acumula con el 10% por transferencia sobre el mismo sobre ni se extiende a mayoristas. La migración `0003` no se aplica a Supabase sin aprobación expresa.

# Cambios de alcance del dueño (22/10/2026, noveno lote)

- **Adicionales en la ficha de cada caja** (sobres con 10% OFF y protección) con validación del conjunto en el servidor; «Completá tu compra» del carrito queda secundario. Ver `docs/PROMOCION-COMBO-Y-ACCESORIOS.md`, sección 7. Confirmado por el dueño: los sobres reciben el descuento más favorable (sin acumular combo y transferencia) y los accesorios quedan fuera del descuento por transferencia. Sin selección real de participantes cargada por mi cuenta.

# Cambios de alcance del dueño (02/11/2026, octavo lote)

- **Cuentas, pedidos y mayoristas ampliados** (rama `feature/cuentas-pedidos-mayorista`, ver `docs/PEDIDOS.md`, `docs/GOOGLE.md`, `docs/DECISIONES-PENDIENTES-PEDIDOS.md` y `docs/PUBLICACION-PEDIDOS.md`): «Continuar con Google»; «Avisame cuando vuelva» (consentimiento, sin duplicados, cancelable, conteo en el panel; no reserva stock ni garantiza precio); «Mi pedido» con seguimiento y fechas reales sobre las consultas y ventas existentes (pago separado de la logística, sin tablero de deuda, notas internas jamás visibles); encargos con seña del 20%, 80% al llegar a Argentina antes del despacho o retiro, y reintegro de la seña si se pierde el paquete o un problema impide cumplir; comprobantes de transferencia en almacén **privado** (subirlos no confirma el pago); incidentes y reintegros como constancias (el sistema no transfiere dinero; cancelar ≠ reintegrar); envíos internacionales agrupados y entregas parciales; avisos por correo con cola, reintento y sin duplicados (sin WhatsApp automático); costos privados con reparto de gastos verificable, costo histórico por venta y «Costo pendiente»; catálogo mayorista por tramos de cantidad.
- **Reemplaza** el «30% sobre el precio minorista» mayorista: los precios son por tramo de cantidad que fija el dueño; la referencia interna es **costo final × 1,5** (recargo del 50% sobre costo, no un margen sobre la venta ni un descuento). La cuenta mayorista se **solicita y el dueño la aprueba manualmente**; es exclusivamente por pedido (el stock minorista no cuenta); pago por transferencia o efectivo **sin** descuento adicional (ni el 10% por transferencia ni las cuotas sin interés); seña del 20% tras confirmar disponibilidad e importe y resto al retirar o antes del despacho; financiación a 3 o 6 meses solo como consulta. **Siguen sin definir y no se deben inventar:** compra mínima, si se combinan productos para el mínimo y cada tramo, escalas de cantidad y precio, y demoras estimadas. El catálogo mayorista **no se puede abrir** (el servidor lo rechaza) hasta que estén definidas y haya un tramo publicado.
- Tampoco están definidos y no se inventan: plazo de reintegro de la seña y reglas de cancelación voluntaria. No hay solicitudes por foto o enlace, cotizaciones con vencimiento ni chat dentro del pedido.
- Los archivos `src/app/apple-icon.png`, `favicon.ico` e `icon.svg` son del dueño y están pendientes: no se incluyen en commits de esta tanda.

# Cambios de alcance del dueño (02/12/2026, landing mayorista directa)

- Existe `/mayorista-directo`: landing mayorista **pública por enlace y sin cuenta** (fuera de menú, pie y buscadores) para tráfico de Instagram. Usa solo tramos publicados y el mismo interruptor de apertura; el catálogo de cuentas aprobadas no cambia. Consulta sin mínimo; pedido con mínimo de cajas del panel, total y seña del 10% estimados hasta que el dueño confirma importe y etapa; transferencia y comprobante por el circuito existente. Seguimiento privado por cookie o enlace firmado. UTM guardados sin datos personales. Ver `docs/MAYORISTA-DIRECTO.md`. Publicar y aplicar la migración `0026` requiere instrucción aparte.
- Corrección del dueño (misma fecha): en la landing los precios van **en USD** (pesos solo como referencia; la seña se transfiere en pesos con la cotización del día de la confirmación), catálogo dividido por juego, categoría, colección y serie, preguntas frecuentes y explicación clara de la seña. No volver al banner ni a las fichas anteriores.

# Cambios de alcance del dueño (02/12/2026, compra minorista tipo tienda)

- **Compra minorista de stock propio por transferencia, estilo Tienda Nube/Shopify:** ficha con cantidad, «Agregar al carrito» y «Comprar ya» apilados; en el carrito, con transferencia y solo stock propio, el botón es «Finalizar compra» (no abre WhatsApp); la página de la compra muestra gracias, pasos, total, alias y carga del comprobante; WhatsApp queda solo para dudas. Efectivo y encargos siguen con WhatsApp.
- **Reemplaza** para este caso la regla «solo una venta confirmada descuenta stock»: **subir el comprobante descuenta el stock en el acto** registrando una venta con el circuito existente (`takeStockOnReceipt` → `registerSale` con `inquiryId`, una transacción, una sola vez por pedido). El pago sigue sin confirmarse hasta que el dueño lo verifica. Si no alcanza el stock, el comprobante se guarda y el panel avisa «stock sin descontar». Rechazar el comprobante **no** devuelve el stock solo: el panel avisa y se anula la venta (eso devuelve el stock una vez). Sigue sin definirse el reintegro si se agotó el stock.
- **Mayorista directo** mantiene el circuito viejo de pago; «Hacer pedido» queda deshabilitado hasta el mínimo de cajas; 3 fichas por fila en celular; barra del carrito rediseñada; botón «Volver al inicio».

# Cambios de alcance del dueño (05/12/2026, operaciones del panel)

- Despachos por producto y cantidad; contenido editable de la tienda con vista previa (sin editar la dirección de retiro); cobros en partes y comprobante externo o **documento interno sin validez fiscal** (sin CAE ni numeración fiscal: no hay integración fiscal autorizada); libro de movimientos con cuentas, transferencias y CSV; margen solo con costo completo («Costo pendiente», nunca cero); conciliación de tarjeta por ciclo en la que importar o vincular no toca la contabilidad y solo «Registrar este gasto» (idempotente) crea un gasto. Sin OCR/IA. No guardar números de tarjeta completos. Migración `0030` sin aplicar en Supabase. Ver `docs/OPERACIONES-DIC-2026.md`.

# Cambios de alcance del dueño (06/12/2026, ventas y panel)

- Sección **Ventas → Todas las ventas** (`/admin/ventas/todas`): arriba «A cobrar» (ventas organizadas sin cobrar del todo, cualquier mes), ventas por mayor con color dorado propio, día y subtotal en la moneda de la venta (USD o pesos, sin mezclar totales). Cobro rápido desde la lista y la bandeja de Facturación con el circuito existente; avisos de pendientes en el inicio; gastos mensuales por plantilla (un clic por mes, idempotente); buscador del panel; en `/admin/productos` los productos con stock van siempre arriba. Ver `docs/VENTAS-Y-PANEL-DIC-2026.md`.
- **Saldo por cliente** (misma fecha): en `/admin/clientes` se ve la deuda por cliente, con las mismas filas de «A cobrar» y pesos y dólares sin mezclar. El saldo a favor no se descuenta solo. Las operaciones sin cliente no se atribuyen a nadie.

# Cambios de alcance del dueño (06/12/2026, compras y despachos)

- Compras: una compra abierta con asignaciones admite cambiar cantidades mientras cubra lo comprometido; «Armar lista de compra» (solo faltante, sin cancelados; generar la lista o el borrador **no** marca nada como comprado); asignación de unidades de compras desde el pedido (mismo producto, sin asignar dos veces, parciales y de varias compras) con costo real; reparto del envío y de los impuestos del despacho por unidad, stock propio incluido, con verificación exacta y «Pendiente» si falta el importe; «En camino parcial»; eliminar compra o archivarla si tiene movimientos. Los costos manuales históricos no se anulan: si coexisten con los de compras, se avisa y el dueño reconcilia. El aviso del inicio de costo pendiente es solo para ventas de más de 12 días. Migración `0031` aplicada en Supabase el 06/12/2026. Ver `docs/COMPRAS-IMPORTACIONES.md`.

# Cambios de alcance del dueño (06/12/2026, yenes y Miami)

- Compras en **yenes (JPY)** y ruta **Japón → Miami → Argentina**: envíos Japón → Miami (`/admin/compras?vista=miami`, solo «Salió de Japón» y «Llegó a Miami») con envío e impuestos propios. El despacho a Argentina puede **juntar varios envíos a Miami, compras hechas en Miami y compras directas**. Miami → Argentina tiene envío; los impuestos son opcionales (0 = sin impuestos). Cada tramo guarda moneda (USD/JPY/ARS), importe original y cotización; se reparten los pesos por unidad, y el costo del pedido suma los dos tramos.
- Menú del panel reorganizado en 11 secciones, con pestañas en despachos y en el detalle de la compra. Ver `docs/COMPRAS-IMPORTACIONES.md`. Migraciones `0031` y `0032` aplicadas en Supabase y publicado el 06/12/2026 con autorización del dueño.

# Cambios de alcance del dueño (06/12/2026, factura, monedas y mayorista)

- **Compra desde la factura PDF de Samurai:** completa el formulario (productos asociados al catálogo, precios y cargos en yenes); guardar sigue siendo explícito y el PDF queda adjunto. Sin OCR ni IA. Cualquier gasto del panel se puede cargar en otra moneda (compras: pesos, dólares o la moneda de la compra; Contabilidad: pesos o dólares). Migración `0033` sin aplicar en Supabase. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- **Mayorista directo:** sin opción de consulta ni sus botones; globo de WhatsApp en la esquina derecha; el pedido se envía con un botón y se cierra por WhatsApp. El menú «Mayorista» del panel muestra el número de solicitudes nuevas. Ver `docs/MAYORISTA-DIRECTO.md`.

# Cambios de alcance del dueño (09/12/2026, entrega, seguimiento y número de compra)

- Pedidos mayoristas: pago y entrega son condiciones separadas. La casilla «Pedido entregado al cliente» (fecha editable, desmarcable, con historial) no avisa ni cambia la etapa. «Finalizados» exige pago completo y entrega; los cancelados o perdidos conservan su sección.
- Checklist de compra automático por unidades asignadas (✅/🟡/⬜ y porcentaje). Seguimiento interno por despacho desde las asignaciones (compra → producto → asignación → despacho → seguimiento), sin mostrar despachos de otro cliente.
- Compras con número #N permanente (secuencia), vista compacta con miniaturas y artículos internos (`interno-…`, nunca publicados) para productos de facturas que no están en el catálogo. Migración `0034` sin aplicar en Supabase. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- Ante posibles duplicados históricos: informar al dueño antes de modificar registros reales.

# Cambios de alcance del dueño (10/12/2026, pedido preparado, corrección y stock)

- Casilla «Pedido preparado» en la lista de pedidos y en el pedido: independiente del pago, de la entrega y de la etapa; no avisa ni mueve nada.
- «Corregir productos del pedido» (mayorista) en cualquier etapa:
  - cantidades, precios, quitar y agregar;
  - sin bajar de lo entregado ni de lo asignado desde compras (las faltantes al recibir no cuentan);
  - total recalculado, igual o fijado a mano; pagos conservados; historial interno.
- Productos y stock: se quitó «Disponible por encargo»; el stock siempre se puede cargar o bajar y la marca vieja se quita sola con stock positivo.
- Migración `0035` sin aplicar en Supabase. Ver `docs/PEDIDOS.md`.

# Cambios de alcance del dueño (10/12/2026, mayoristas)

- **Reemplaza** «fuera del menú y del pie» de la landing directa: «Mayoristas» del menú y del pie lleva a `/mayorista-directo` (sigue `noindex`).
- Pedido mínimo de la landing: **USD 300 en total, ADEMÁS del mínimo de cajas del panel** (se exigen los dos; evita, por ejemplo, 3 cajas Slim por USD 150).
- La venta mayorista es **únicamente por encargo**, y la landing lo aclara.


# Cambios de alcance del dueño (10/12/2026, lectura con IA en la conciliación de tarjeta)

- **Reemplaza** «Sin OCR/IA» del 05/12 solo para la conciliación de tarjeta. El dueño eligió **Claude Haiku 5.5** (Anthropic) y aceptó que los archivos que manda a leer se envíen a ese proveedor. La clave va solo como `ANTHROPIC_API_KEY` en Netlify; sin clave, la lectura queda desactivada.
- La IA solo deja **propuestas** (no tocan la conciliación ni la contabilidad). En cada una, el dueño tilda «¿Gasto del negocio?» (No → cargo personal) y «Figura en los costos». Solo esta última crea el gasto con «Registrar este gasto», que es idempotente. Nada se envía al proveedor sin que el dueño apriete «Leer con IA». Nunca se aproxima un importe ni se guarda un número de tarjeta.
- Migración `0036` aplicada en Supabase y publicado el 10/12/2026 con autorización del dueño. Ver `docs/OPERACIONES-DIC-2026.md`, sección 5 bis.

# Cambios de alcance del dueño (11/12/2026, plazo, pago arriba y entregas parciales)

- Lista mayorista: etiqueta «Preparado y pagado en N días» (días corridos desde la creación hasta la más tardía entre «preparado» y el pago completo confirmado; la seña o un pago parcial no cuentan; se recalcula si se anula un pago; «Sin fecha registrada» para pedidos viejos). No cambia secciones ni orden de «Finalizados».
- Detalle mayorista: el formulario de pago va justo debajo del resumen; en celular, «Registrar pago» junto al saldo. Misma lógica de seña, saldo, moneda, cotización y comprobantes.
- Entregas parciales por producto (`line_deliveries`, sin migración): varias por pedido, validadas en el servidor (enteras, positivas, sin superar lo pendiente, idempotentes); completar todo marca «Entregado» (se conserva la fecha de los ya marcados). No tocan pagos, saldo ni stock. Ver `docs/PEDIDOS.md`.

## Cambios de alcance del dueño (17/12/2026, historias, recorte y fotos)

- El dueño confirmó que puede usar todas las fotos de sus proveedores. Para singles e historias esto reemplaza la indicación anterior de no afirmar permiso de uso. Se conserva el origen y se mantienen los metadatos de licencia del catálogo sellado.
- El panel calcula el sugerido a partir del costo dividido por 0,43 y redondea hacia arriba al dólar entero para lograr un margen del 57 % sobre la venta. El dueño elige el precio de venta.
- Ofrecer recorte manual y recorte con IA solo a pedido del administrador. Preservar el original privado. Los ajustes de la historia quedan en el editor.
- Ofrecer historias rápidas de próximos ingresos, nuevos en stock, nuevos productos y cambios de precio. La descarga no publica en Instagram.

## Cambios de alcance del dueño (17/12/2026, métricas, costos y panel)

- Métricas propias de la tienda (`/admin/marketing/metricas`): solo con consentimiento, identificador diario sin vínculo con cuentas, depuración a 90 días, nada se envía a Meta. Las ventas de todos los canales no se atribuyen a visitas web.
- Costos automáticos por despacho: **envío por unidad** (cada unidad cuenta como una caja, también sobres y singles) e **impuestos según el valor de compra**; el mismo reparto al cerrar la compra y en el pedido. Al confirmar, se completa el costo de ventas asignadas sin pisar un costo histórico.
- Presupuesto rápido con alias en pesos `vasconcelotiago`, en dólares `vasconcelotiagousd` y titular Tiago Vasconcelo Marostica; se copia, no se envía, no registra venta ni reserva stock.
- Precios y rentabilidad (simular no cambia precios), franja «Hoy» en el inicio, control físico (el conteo no corrige el stock solo). Migraciones `0042`–`0044` aplicadas en Supabase y publicado el 17/12/2026 con autorización del dueño. Ver `docs/PANEL-METRICAS-Y-OPERACIONES.md`.
- Recorte (misma fecha): giros de 90° y ajuste fino de 0,1° en el editor y en la ficha del single, y un margen de 2,5 % en el recuadro de la IA. El giro se guarda entre −180° y 180°, con el recuadro en coordenadas de la foto original.
- Editor de historias (misma fecha): los recortes quedan guardados por producto. Se guardan recuadro, giro y huella de la foto, sin imágenes, en `admin_settings`. Se reaplican sin IA y no cambian la ficha. Hay tres formatos: historia 9:16, publicación 4:5 y cuadrado 1:1. Hay plantillas «Grilla 3×3» y «Lista para grupos», y todos los textos se pueden ocultar. El tamaño de cartas, título, nombre y precio es ajustable. Ver `docs/SINGLES-E-HISTORIAS.md`.

## Cambios de alcance del dueño (22/12/2026, Mercado Pago)

- Mercado Pago en el checkout minorista de stock propio: solo dinero en cuenta y **confirmación automática** cuando la API de Mercado Pago informa el pago acreditado por el importe exacto. Para este medio reemplaza la confirmación manual y el comprobante. No aplica a mayoristas ni a encargos. Lo que no coincide queda para revisar; nunca se reintegra ni se anula solo. Ver `docs/MERCADO-PAGO.md`.

## Cambios de alcance del dueño (22/12/2026, checkout, envío y ganancia)

- Checkout: Mercado Pago primero, con logo oficial y botón «Comprar con Mercado Pago». **Correo a domicilio reemplaza a Andreani**: el cliente paga la mitad de un costo aproximado por provincia, dentro del total; la tienda cubre la otra mitad. **Reemplaza** «no pedimos DNI ni dirección»: correo y moto piden DNI, teléfono y domicilio completo. Ver `docs/ENVIO-CORREO.md`.
- Ganancia del panel: ver la fórmula vigente del 23/12/2026 (últimas líneas). El Inicio muestra los más vendidos (por menor y por mayor juntos) y cuánto comprar. «Falta cobrar» detalla cliente, pedido y productos.
- **Stock en camino** (misma fecha, `/admin/productos/en-camino`): stock propio que no llegó, con costo cargado, costo final estimado y ganancia al precio de hoy. Solo lee. Lo que falta figura pendiente o se completa con un estimado que escribe el dueño y no se guarda. El carrusel del inicio abre con el banner de la colección china CM1C.

## Cambios de alcance del dueño (23/12/2026, costos reales, tamaño y Miami por kilo)

- **Reemplaza** el envío «por unidad» del 17/12: el envío de cada despacho se reparte **según el tamaño de cada producto** y los impuestos según el valor. Todo importe del panel muestra su moneda al lado del número.
- El costo real de un producto sale **solo** de las compras asignadas a pedidos por mayor; lo anterior a esa función se ignora en el ranking «En qué invertir». Un costo incompleto no entra al ranking.
- El tramo Miami → Argentina se paga por kilo y se carga desde el mismo envío a Miami.
- De las ideas ofrecidas el 23/12, el dueño eligió solo el ranking: no volver a proponer las otras.
- Pedidos por mayor: tardan **8 a 12 días hábiles desde el día que se paga la seña** (reemplaza los plazos anteriores). Tablero `/admin/kpis` «Cómo va el negocio»; el chatbot de la tienda viene después.

## Cambios de alcance del dueño (23/12/2026, asistente automático de la tienda)

- **Reemplaza** «chat interno» fuera de alcance, solo para esto: un asistente con IA (Claude Haiku 5.5) responde en la tienda con datos reales, recomienda productos y pasa a WhatsApp. Arranca **apagado**; lo activa el dueño con un tope mensual en `/admin/marketing/asistente`. No inventa fechas, rarezas ni descuentos, no reserva stock y no muestra pedidos. Migración `0047` aplicada en Supabase y publicado el 24/12/2026 con autorización del dueño. El dueño confirmó que todos los productos que vende son originales (preguntas frecuentes y chat). Ver `docs/ASISTENTE.md`.

## Cambios de alcance del dueño (23/12/2026, ganancia y panel más simple)

- **Reemplaza** la fórmula del 22/12: **ganancia = facturado − gastos de tarjeta marcados como del negocio**, y nada más. No restar gastos extra, efectivo, transferencias ni costos de producto. Rige en Inicio, Contabilidad y «Cómo va el negocio».
- Compras en una fila por compra (un botón principal y el resto en «Más»), Clientes en tabla con los que más deben arriba, Contabilidad con los números primero y lo secundario plegado, Inicio sin las tarjetas que repiten el menú en la compu.

## Cambios de alcance del dueño (24/12/2026, ofertas en historias)

- El generador de historias arma ofertas: precio del catálogo tachado, precio de oferta y carteles. «Crear historias» solo cambia la imagen; **«Aplicar en la tienda»** además cobra ese precio en la venta minorista hasta la fecha elegida y vuelve solo. No se suma con cupones ni caja + sobres, ni toca el catálogo o los mayoristas. El precio anterior nunca se escribe a mano. Ver `docs/SINGLES-E-HISTORIAS.md`.
- La lista de compra está en **Mayorista → Armar lista** y muestra solo pedidos sin entregar.
- **Stock en camino** cuenta solo compras hechas desde una fecha que el dueño edita en la pantalla (inicial: 12/12/2026, cuando empezó a marcar las compras de stock). Las anteriores se listan aparte, no suman en totales ni KPIs y no se modifican. También puede destildar compras puntuales («Quitar compra») y volver a contarlas.
- **Singles:** figuran en **Stock en camino** (una fila por carta, con su propio estimado de envío e impuestos) y tienen sección propia en el inicio, que se puede ocultar en `/admin/tienda`.
- Desde el panel se pueden vender cartas en «Próximamente»: la venta descuenta su única unidad y las saca de la tienda y de Stock en camino. En la tienda siguen sin poder comprarse hasta que llegan.
- **Inicio del panel:** arriba se elige el mes de facturación; el recuadro derecho muestra vendido hoy, falta cobrar (todos los meses) y la ganancia explicada. Se sacó la sección «Ganancia de…» de abajo: no volver a agregarla.
- **En qué invertir** (25/12/2026): parte de un monto en pesos (1.000.000 al abrir), compra unidades enteras y muestra ganancia, % y tiempo de venta; «+» compara precios. Solo simula. **Despachos** es una sola pantalla dividida en A Miami y A Argentina (`vista=miami` sigue funcionando): no volver a separarlas en el menú.
- **Stock en camino y Costos** (Productos) se ven como planilla: USD arriba y pesos abajo, con precio de compra, comisión, otros gastos, envío e impuestos separados. «Costos» muestra el promedio por producto ponderado por unidades; un costo incompleto se rotula «hasta ahora» y no entra en el promedio si hay unidades completas. «Precios y rentabilidad» usa ese mismo promedio cuando está completo y, si no, el costo cargado a mano. Costos incluye el historial por compra y el aviso «Precio para revisar»; las tres planillas se descargan en Excel. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- **Códigos en los títulos** (25/12/2026): todos los títulos terminan con el código de su colección entre paréntesis, «… (M6a)», también los editados en el panel. Única fuente: `src/content/real/codigos.ts`. Lo que no tiene código confirmado queda sin código: no inventarlo.
- **Despachos a Miami** (25/12/2026): los impuestos ya vienen incluidos en el envío; se pueden cargar, pero vacíos valen 0 y no figuran pendientes (excepto si la factura de la compra trae impuestos: ahí se confirman o se pone 0). Desde la misma tarjeta se crean uno o varios despachos a Argentina eligiendo unidades. Ver `docs/SEGUIMIENTO-DESPACHOS.md`.
- **Stock, costos y precios** (25/12/2026): un pedido mayorista puede sumar productos del stock propio (se descuentan en el acto; los singles van por «Registrar venta»). Al cargar los impuestos de un despacho a Argentina, lo propio pasa a stock y el **Inicio** pide contar lo que llegó; confirmar corrige faltantes y sobrantes. «Costos» y «Precios y rentabilidad» son una sola pantalla, con calculadora. «Precios de la competencia» compara y nunca cambia precios propios; TCG Fans se carga a mano porque prohíbe la lectura automática. Se sacaron del menú «Stock propio», «Historial» y «Control físico»: no volver a agregarlos. Ver `docs/COMPRAS-IMPORTACIONES.md`, `docs/PEDIDOS.md` y `docs/PRECIOS-COMPETENCIA.md`.
- **Cubrir un pedido con stock** (25/12/2026): si un producto de un pedido mayorista no se compró y hay stock inmediato, «Usar mi stock» lo descuenta en el acto, figura «Sale de tu stock» y deja de pedir compra; el total y los pagos no cambian y se puede devolver mientras no esté entregado. Ver `docs/PEDIDOS.md`.
- **Listas del panel como Excel** (25/12/2026, pedido del dueño): toda lista del panel va en planilla (`Sheet` y `AdminSheetRow`), una fila por registro, con los formularios al abrir la fila. No volver a tarjetas grandes. No aplica a la tienda de los clientes ni al documento imprimible.
- **Vender lo que está en camino** (26/12/2026, pedido del dueño): «Registrar venta» anota **cualquier producto ya despachado que esté en una compra**, y también el stock propio todavía sin despachar. Aparta las unidades en la compra, no toca el stock y se cobra al entregar. Lo asignado a pedidos no se ofrece. No cambia qué se publica en «Próximamente». Desde el 31/12/2026 la misma venta puede juntar productos en camino y del stock: los del stock se descuentan al anotarla. No hay selector «De mi stock / En camino» (01/01/2027): no volver a agregarlo. Ver `docs/VENTAS-Y-STOCK.md`.

## Cambios de alcance del dueño (28/12/2026, páginas guardadas y dólar diario)

- **Reemplaza** la consulta del dólar cada 15 minutos: se actualiza **una vez por día, a las 11:00**. Las páginas públicas quedan guardadas ya armadas y se renuevan con cada cambio del panel, venta o pago y una vez por día. Carrito y compra siempre validan contra la base. No volver a poner `force-dynamic`, `cookies()` ni `connection()` en páginas públicas o en el encabezado. Ver `docs/PAGINAS-GUARDADAS.md`.

## Cambios de alcance del dueño (28/12/2026, mudanza a Cloudflare)

- El sitio se muda de Netlify a **Cloudflare Workers Paid (USD 5 por mes)** y conserva Supabase. Sin otros servicios pagos. Primero se prueba en una dirección provisoria; el dominio cambia solo con la aprobación del dueño, que carga las claves. El código tiene que seguir compilando para los dos destinos: nada de módulos nativos nuevos, ni conexiones o promesas compartidas entre visitas. Ver `docs/CLOUDFLARE.md`.
- **Sitio en Cloudflare** (28/12/2026): `vasconcelo.shop` pasó de Netlify a Cloudflare Workers (USD 5 por mes) con la base en Supabase. Publica la rama `migracion/workers`; el dueño no quiere pagar nada más. Ver `docs/CLOUDFLARE.md`.
- **Pedidos mayoristas** (28/12/2026): la sección «Finalizados» es desplegable y arranca cerrada; al buscar o filtrar se abre sola. Ver `docs/PEDIDOS.md`.
- **Gastos de la tarjeta** (28/12/2026, pedido del dueño): las líneas tildadas se marcan juntas como Mercadería, Impuestos o Envío. Eso las registra como gasto del negocio (o corrige la categoría si ya lo estaban), sin duplicar. Además de «Registrar este gasto», es la única acción de la conciliación que crea gastos.
- **Ganancia** (28/12/2026, pedido del dueño: «hay que adaptar esa fórmula para que dé bien»; **reemplaza** «facturado − tarjeta» del 23/12): ganancia = vendido − costo de los productos vendidos (compra, comisión, envío e impuestos) − gastos generales y publicidad pagados con tarjeta. La mercadería, el envío y los impuestos de la tarjeta **no** se restan aparte: ya están en el costo. Lo que falta de envío o impuestos se estima y se rotula aproximado; lo vendido sin costo de compra queda afuera, nunca con costo cero. Rige en Inicio, Contabilidad y «Cómo va el negocio».
- **Avisos del inicio** (28/12/2026, pedido del dueño): se muestran los productos de clientes con seña paga que a los 2 días no se compraron. No volver a poner en el inicio los avisos de saldos, costos, despachos ni tarjeta: ya los mide en sus secciones.
- **Catálogo mayorista en PDF** (29/12/2026, pedido del dueño): «Mayorista → Compartir catálogo» arma un PDF que se abre sin internet, solo con precios publicados. Los clientes también lo comparten o descargan desde `/mayorista-directo`. Ver `docs/EXPORTAR-MAYORISTA.md`.
- **Armar lista** (31/12/2026, pedido del dueño): en formato planilla; primero japoneses y después chinos, con color, foto y proveedor habitual de cada producto; los pedidos con más de 7 días sin compras van plegados. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- **Orden de pedidos mayoristas activos** (31/12/2026, pedido del dueño; **reemplaza** «En camino» arriba): primero los sin pedir al proveedor, después los sin despachar y abajo el resto por grupos. Ver `docs/PEDIDOS.md`.
- **Costos divididos** (31/12/2026, pedido del dueño): Samurai va aparte del resto. Lo pagado a Samurai ya incluye producto, envío e impuestos hasta EE. UU.; después solo se suma el envío a Argentina, tarifa única por kilo y sin impuestos. Se estima a USD 38 por kilo (editable) y el exacto sale del despacho. El pedido mayorista y el cierre de la compra suman lo mismo, sin usar el estimado. Ver `docs/COMPRAS-IMPORTACIONES.md`.
- **Link de compra** (31/12/2026, pedido del dueño): en «Armar lista» cada producto guarda el link donde se compra y se abre desde ahí. Ver `docs/COMPRAS-IMPORTACIONES.md`.
