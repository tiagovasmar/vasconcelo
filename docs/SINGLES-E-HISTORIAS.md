# Compras con IA, singles e historias de Instagram

Rama `feature/compras-ia-singles`. La actualización de historias y recorte sigue local. La migración 0042 está pendiente en Supabase. Los contratos entre partes están en [CONTRATOS-IA-SINGLES.md](CONTRATOS-IA-SINGLES.md); el detalle de compras, en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md).

## Cadena completa

capturas de la compra → lectura con IA (solo al apretar «Analizar compra») → revisión tipo planilla → compra guardada, con la comisión de Taobao y fotos privadas por renglón → «Crear publicaciones con IA» → singles (un ejemplar por unidad: compra → renglón → unidad → single → publicación → venta) → precio, margen y publicación → tienda `/singles` → historias de Instagram.

## Compras con IA

- **Carga:** varias capturas por arrastre, Ctrl+V o desde el celular. Se comprimen antes de subir. La IA no se usa hasta apretar «Analizar compra».
- **Lectura:** el texto de las capturas es dato, nunca instrucción. Cada lectura queda en caché por hash de la imagen, así que no se paga dos veces.
- **Revisión:** cada renglón queda en verde, amarillo o rojo. Los descuentos generales se reparten de forma exacta.
  - Se distinguen los yenes de los yuanes.
  - Los números de pedido largos se guardan como texto.
  - Se avisa si la compra ya parece existir, con un enlace a ella.
- **Comisión de Taobao:** 3 % por defecto (`compras.taobao_fee_bps`, en Configuración). Se prorratea por valor y figura en Contabilidad. Si se carga el importe real en USD, el porcentaje deja de usarse.

## Singles

- **Panel:** Productos y stock → Singles (`/admin/singles`). Planilla masiva con costo, precio, margen y resumen.
- **Costo:** sale solo de la compra; queda como **provisional** mientras falten gastos. No se inventan costos.
- **Lectura de la carta:** reconoce la empresa y la nota de la gradeadora (PCG Black 10 ≠ PCG 10). Lo que no se lee queda vacío para revisar.
- **Fotos:** los originales son privados. Las capturas completas del proveedor nunca se usan como foto de venta.
- **Tienda:** `/singles` y `/singles/[slug]`, con filtros y el circuito de carrito y venta existente. Los singles **nunca** entran al catálogo mayorista.

## Historias de Instagram

- **Panel:** Marketing y contenido (`/admin/marketing/historias`), con plantillas, campañas guardadas e historial. También hay accesos directos desde Singles.
- **Plantillas:**
  - Single Premium, Personaje destacado (paleta tomada de la foto), Catálogo 2×2, Nuevos ingresos/Próximamente, Cambio de precio, Precio accesible y Vendido/Reservado/Agotado;
  - interactivas (¿Cuál elegís?, ¿Cuánto creés que vale? con revelación, ¿Cuál te gustaría que traigamos?);
  - cierre con llamada a la acción.
- **Formato:** PNG de 1080×1920 con zonas seguras, render determinista (SVG). El render no consume IA. El recorte con IA opcional sí puede generar cargos. Se descarga un ZIP con los archivos numerados.
- **Precio:** en ARS, USD, ambos o ninguno, con la cotización del panel. Nunca se muestran costos ni datos privados; una prueba lo verifica.
- **Fotos de proveedores**. El dueño confirmó la autorización de uso. Se pueden exportar sin marca de borrador. Se conserva el origen de la imagen.
- **Publicación:** nada se publica solo en Instagram.

## Recorte con IA y manual

En la ficha del single, elegí «Recortar a mano». Arrastrá el marco o sus bordes, ajustá el giro y elegí «Aplicar recorte». «Foto completa» restablece el encuadre. El original se conserva en privado. El botón de IA dentro del cuadro permite revisar la propuesta antes de aplicarla. El botón directo de la ficha guarda el resultado y la planilla permite procesar varias cartas seleccionadas.

En las historias, el recorte individual o en lote solo afecta las imágenes del editor. La ficha queda intacta. La IA se activa al pulsar el botón correspondiente. En la vista de prueba se usa un detector local de bordes.

## Collage para grupos

En Marketing → Historias, sumá productos o abrí una campaña y tocá **Collage para grupos**. No hace falta generar la secuencia de historias. El editor propone hasta nueve productos con foto y precio. Tildá los que quieras incluir y elegí dólares, pesos o ambos. Para cambiar el orden o recortar una imagen, volvé al editor y abrí el collage de nuevo.

El PNG cuadrado de 1440 × 1440 contiene únicamente fotos y precios de venta de la campaña. Los importes escritos a mano en historias individuales no se trasladan. Revisá la vista previa, especialmente si elegiste productos reservados o próximos a ingresar, porque la imagen no indica disponibilidad. Si falta la foto o el importe en la moneda elegida, el editor lo indica. Con ambas monedas se muestran los importes disponibles.

Usá **Descargar PNG** para adjuntarlo al chat. En navegadores compatibles, **Compartir** abre el menú del dispositivo para que elijas el destino. La aplicación no manda mensajes por su cuenta.

## Historias rápidas

En Marketing → Historias, elegí 7, 15, 30 o 60 días (15 por defecto) y una opción.

- **Próximos ingresos** reúne productos en camino con unidades libres y singles marcados «Próximamente».
- **Nuevos en stock** muestra reposiciones que siguen disponibles y singles recibidos o publicados en el período con disponibilidad.
- **Nuevos productos** reúne altas y productos que pasaron a estar visibles, incluidos los singles recién publicados.
- **Cambios de precio** compara el valor anterior al primer cambio del período con el actual. La plantilla «Cambio de precio» muestra primero las bajas con el importe anterior tachado. Para las subas dice «NUEVO PRECIO». Los singles quedan afuera porque no tienen historial de precios.

Revisá los textos, las imágenes y los precios antes de descargar el PNG o el ZIP.

## Cargar singles desde Excel (17/12/2026)

El panel calcula el precio sugerido con un margen del 57 % sobre la venta. Divide el costo en USD por 0,43 y redondea hacia arriba al dólar entero. Por ejemplo, USD 43 de costo dan USD 100 de venta. Si el costo es provisional se indica y si falta no hay sugerencia. La columna precio_sugerido_usd es opcional. Si tiene un valor, se conserva por compatibilidad y no interviene en el cálculo.

- **Dónde:** Productos y stock → Singles → «Subir un Excel», arriba de los filtros (`/admin/singles?vista=crear-excel`).
- **Plantilla:** botón «Descargar plantilla vacía» (`GET /api/admin/singles/excel`), con la hoja «Cartas» y una hoja «Instrucciones». El botón «Copiar pedido para ChatGPT» copia el pedido con las columnas exactas (`CHATGPT_PROMPT` en `src/features/singles/excel.ts`).
- **Columnas:** pedido, tienda, fecha (AAAA-MM-DD), **carta\***, personaje, coleccion, codigo_coleccion, numero, rareza, idioma, gradeadora (PSA/BGS/CGC/PCG/TAG/otra/sin gradear), nota, etiqueta, certificacion, cantidad (1 por defecto), **precio_pagado\*** (unitario), moneda (RMB por defecto, JPY o USD), precio_sugerido_usd, foto_url, link_producto y notas. Se aceptan mayúsculas, acentos y sinónimos («Precio», «Costo», «Foto»…), `.xlsx` o `.csv` (coma o punto y coma), hasta 300 filas y 4 MB.
- **Revisión (no escribe nada):** cada fila sale en verde (completa), amarillo (se importa con avisos: falta idioma, nota o foto) o rojo (no se importa: falta carta o precio pagado, importe inválido, certificación repetida en el archivo o ya cargada en la tienda, o una certificación con cantidad mayor que 1).
- **Importar:** reutiliza el camino de una compra cargada a mano, así el costo, la comisión y la trazabilidad funcionan igual:
  - una compra por moneda (`createPurchase`, importación gestionada), con la comisión de Taobao de Configuración en las compras en RMB (queda «estimada», como en el formulario);
  - cotización: yuan/yen contra el dólar de la referencia del BCE y dólar de la tienda (`src/features/fx/ecb.ts`, el mismo origen que el formulario de compras);
  - un artículo interno «carta» por fila y un single por unidad (`createFromPurchase`);
  - los datos de la fila con origen «proveedor». **El precio de venta queda vacío y nada se publica.**
- **Fotos:** solo se descargan enlaces `https` de `*.alicdn.com`, `*.taobaocdn.com` o `*.tbcdn.cn` (también después de redirecciones), de hasta 8 MB y 10 s. Se guardan en el almacén privado como **referencia del proveedor**: quedan autorizadas para la publicación que decida el dueño. Si una falla, se avisa y se sube desde la ficha.
- **Excel de ChatGPT:** ChatGPT genera el .xlsx con el OpenXML SDK (XML con prefijo `x:` y rutas absolutas). Excel lo abre, pero ExcelJS no; antes de leerlo se pasa al formato habitual sin tocar los datos (`normalizeOpenXml`). Probado el 17/12 con la planilla real del dueño en la vista local con base descartable: 23 cartas en verde, importadas en 5 s, con las 23 fotos descargadas.
- **Reimportar el mismo archivo no duplica.** La clave de la compra es el sha256 del archivo y cada unidad crea como mucho un single.
- **Poner precios:** en la planilla de singles cada carta muestra «Sugerido USD X · Usar», y hay un botón masivo «Usar precio sugerido» para las seleccionadas. Ese botón solo completa los campos: se guarda con «Guardar borradores» o al publicar. La ficha de cada carta también muestra el sugerido.
- **Pruebas:** `tests/singles-excel.test.ts`: lectura y validación, plantilla, importación con comisión y costo ligados a la compra, sugerido sin precio de venta, reimportación sin duplicar, duplicados contra la tienda y lista de hosts de fotos.
- **Vista local** con datos ficticios: capturas en `.local/capturas-excel/`.

## Variables de entorno

- `ANTHROPIC_API_KEY`: ya está en Netlify. Sin clave, la lectura queda desactivada.
- `ANTHROPIC_VISION_MODEL` (opcional): por defecto `claude-haiku-5-5`; se puede pasar a `claude-sonnet-5-5`.
- `LECTOR_IA_SIMULADO=1`: solo para la vista local. Es una lectura simulada que no envía nada a ningún proveedor.

## Migraciones (sin aplicar en Supabase)

| Migración | Tablas |
|---|---|
| `0037_ia_compartida` | `ai_usage`, `ai_readings` |
| `0038_compras_ia` | `cost_purchase_item_media` |
| `0039_singles` | `single_units`, `single_photos` |
| `0040_marketing_historias` | `marketing_campaigns`, `marketing_exports` |
| `0041_singles_precio_sugerido` | columna `suggested_price_usd_minor` en `single_units` |
| `0042_fotos_proveedor_autorizadas` | autoriza las fotos de referencia del proveedor pendientes en `single_photos` |

Las migraciones hasta la `0041` ya están aplicadas. La `0042` requiere autorización del dueño y un respaldo previo.

## Prueba real con Anthropic (17/12/2026)

La clave la guardó el dueño en `.local/anthropic.key` (Git la ignora). Las pruebas corrieron en una base descartable, sin publicar nada.

- **Antes no funcionaba ninguna lectura:** la API rechazaba los esquemas por dos motivos. Primero, demasiados campos opcionales (más de 16 uniones). Segundo, una gramática demasiado grande.
  - Corrección: `src/features/ia/esquema.ts` manda los textos opcionales como `""` y los devuelve como `null`.
  - La lectura de cartas se pide en forma plana, con el valor directo y la confianza en dos listas, y se arma de nuevo como antes.
  - Esto también habría fallado en producción.
- **19 cartas** (Haiku 5.5, sin descripción del proveedor):
  - 19 de 19 con el nombre correcto y la nota correcta. El Zekrom Black salió como «PCG 10+ PRISTINE».
  - El número de certificación se deja vacío cuando no es nítido.
  - Mewtwo FUR y SAR: lee FUR en una y deja la rareza vacía en la otra; no las confunde.
  - Costo total: USD 0,018 (unos USD 0,001 por carta, unos 6.700 tokens de entrada cada una).
- **Compra de Taobao con 2 capturas:**
  - La primera versión de las instrucciones tomaba el personaje del título genérico del anuncio («洛奇亚耿鬼»). Se corrigió para que use la variante elegida (商品规格).
  - Con eso salieron bien los 8 renglones: Mew V, Jirachi, Mewtwo FUR, Mewtwo SAR, Chubby Pikachu, Gengar SAR, Gengar y Charizard. Los precios visibles fueron ¥175, ¥59,8 y ¥119,8.
  - Lo que no figura en la captura (cantidades y precios cortados) queda en «Falta».
  - Costo: unos USD 0,004 por lectura.
- **Vista local con IA real:** `PREVIEW_IA_REAL=1` en `scripts/preview-pedidos.ts`. Sin esa variable sigue siendo simulada.

## Costo de la IA (Haiku 5.5: USD 0,10 / 0,50 por millón de tokens)

- Una carta: unos USD 0,001. Una compra de 2 a 5 capturas: unos USD 0,004 a 0,01.
- Las historias no consumen IA.

## Prueba real del recorte con IA (17/12/2026)

Cuatro fotos de proveedor de singles de producción (Jirachi ex, N's Reshiram, Maushold y Riolu, todas en cápsula PCG), con Claude Haiku 5.5 y la clave de `.local/anthropic.key`. Se leyeron las fotos del almacén privado sin escribir nada en la base, en el almacén ni en las fichas. El script es `.local/recorte-ia-real/probar.mts` y la comparación quedó en `.local/recorte-ia-real/comparacion.jpg`; ambos son privados.

- 4 de 4 cápsulas encontradas, derechas (giro 0) y con la etiqueta completa. Tardó entre 1,9 y 3,8 s por foto.
- Consumo: 13.940 tokens de entrada y 318 de salida, unos USD 0,0016 en total (menos de medio centavo por foto).
- Límite: en 2 de las 4 fotos (Reshiram y Maushold) el borde inferior del plástico quedó apenas recortado. Se corrige con el recorte manual antes de aplicar.

## Giro de 90° y ajuste fino (17/12/2026)

Pedido del dueño: poder rotar las imágenes para que queden perfectas.

- En el editor de recorte (singles e historias): botones «↺ 90°» y «↻ 90°» para fotos de costado o al revés. La foto se muestra ya girada mientras se marca el recuadro.
- «Enderezar» de a 0,1° (barra de −20° a 20°), botones «−0,1°», «+0,1°» y «0°». La cuadrícula del recuadro sirve de guía.
- En la ficha del single, los botones rápidos ahora giran 90° (antes giraban 1°, con un tope de 20°).
- Se guarda un solo giro entre −180° y 180°. El recuadro sigue en coordenadas de la foto original, y la versión de la tienda primero gira las vueltas de 90° sin pérdida y después el ajuste fino. Sin migración (la columna `rotation` ya era decimal).
- El recuadro de la IA lleva un margen de 2,5 % hacia cada lado, para no cortar el borde de la cápsula (ver la prueba real de arriba).
- Pruebas: `tests/recorte-giro.test.ts` (conversión del recuadro, normalización y versión de la tienda girada 90°) y `tests/recorte.test.ts`. Vista local en escritorio y celular: capturas en `.local/giro-shots/` (privadas).

## Editor de historias: recortes guardados, formatos, grilla 3×3 y más ajustes (17/12/2026)

- **Recortes guardados por producto.** Un recorte hecho en el editor (a mano o con IA) queda guardado para ese producto (`single:…` o `producto:…`). Se guardan solo el recuadro, el giro y una huella de la foto en `admin_settings` (`marketing_recortes`), sin imágenes y sin migración. La próxima campaña con ese producto ya sale recortada, sin volver a llamar a la IA. Si la foto del producto cambia, la huella no coincide y el recorte viejo no se aplica. «Volver a la foto original» lo borra. Las fotos subidas a mano solo para las historias no se guardan. La ficha de la tienda no cambia. Ruta: `PUT /api/admin/marketing/recortes` (solo el dueño). Además, la lectura de la IA ya quedaba en caché por foto: recortar de nuevo la misma imagen no se cobra otra vez.
- **Formatos.** Se elige para toda la campaña y se guarda con ella: historia 9:16 (1080 × 1920), publicación 4:5 (1080 × 1350) y cuadrado 1:1 (1080 × 1080). Las grillas se componen en el alto real del formato. Las demás plantillas toman la zona útil de la historia y la ajustan a escala, con el fondo cubriendo todo el lienzo. Las zonas seguras y los espacios para stickers se muestran solo en historia. La exportación verifica que el PNG tenga el tamaño exacto del formato.
- **Plantillas nuevas.** «Grilla 3×3» admite hasta 9 cartas, con nombre y precio. «Lista para grupos» usa fichas blancas con foto y franja de precio, como el collage para grupos, sobre fondo claro. Por defecto va sin título, logo ni llamado a la acción, y cada uno se puede activar. Las dos reparten la selección de a 9 y la última imagen se adapta.
- **Ocultar cualquier texto.** Hay casillas para título, subtítulo, etiqueta superior, llamado a la acción, nombre de las cartas, logo, web, calificación, colección, idioma, precio e Instagram. Ya no hace falta escribir un punto en el título. Al ocultar el título o el llamado a la acción en las grillas, las cartas ocupan ese espacio.
- **Tamaños.** Hay controles para las cartas (0,6–1,5), el título, el nombre de las cartas y el precio. «Aplicar ajustes a todas» incluye los tamaños y las casillas nuevas.
- Pruebas: `tests/historias-formatos.test.ts`.

## Ofertas y carteles (24/12/2026)

- Panel «Ofertas y descuentos» en el generador de historias: porcentaje para todos o por producto, o precio final. «Vale hasta» es opcional.
- «Crear historias de oferta» solo cambia la imagen. El precio tachado es siempre el vigente del catálogo.
- El porcentaje anunciado se redondea hacia abajo. Con porcentaje, desde US$20 el precio queda en dólares enteros (hacia abajo).
- Plantilla «Oferta», precio tachado en las plantillas de producto, catálogos y listas, y cartel (texto, forma, color, tamaño y posición) en cualquier historia.
- Las ofertas se guardan en el borrador de la campaña (`settings.offers`, `settings.offerUntil`), sin migración. Lógica en `src/features/marketing/ofertas.ts`.

### Aplicar en la tienda

- «Aplicar en la tienda» cobra esos precios en la venta minorista hasta el día elegido inclusive (hora de Buenos Aires). La fecha es obligatoria. Al vencer vuelve sola al precio del catálogo; «Quitar» la termina antes.
- El precio del catálogo no se modifica. La tienda muestra el precio tachado, el descuento y la fecha; Productos avisa «En oferta». Los cambios quedan en Historial.
- No se suma con cupones, descuentos automáticos ni caja + sobres: una caja en oferta no habilita sobres con descuento. No cambia los precios mayoristas.
- Los pedidos ya creados conservan su importe, también en Mercado Pago. Un carrito viejo tiene que aceptar el precio nuevo.
- Con precio o porcentaje en dólares, los pesos siguen a la cotización; con precio en pesos, queda fijo. Si el catálogo baja al mismo valor o menos, la oferta no se aplica.
- Se guarda en `admin_settings` (`store_offers`), sin migración. Código: `src/features/catalog/ofertas-tienda.ts` y `src/features/marketing/ofertas-tienda.ts`.

## Guardar la imagen en el celular (25/12/2026)

En el celular, historias, collages y ofertas tienen «Guardar imagen»: abre el menú de compartir del teléfono, donde se elige guardarla en la galería. Si el navegador no lo permite, se mantiene apretada la imagen. Una página web no puede escribir sola en la galería. Código: `src/components/marketing/save-images.tsx`.
