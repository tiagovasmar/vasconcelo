# Compras con IA, singles e historias de Instagram

Rama `feature/compras-ia-singles`. Es local: sin push, sin publicar y sin migraciones aplicadas en Supabase. Los contratos entre partes están en [CONTRATOS-IA-SINGLES.md](CONTRATOS-IA-SINGLES.md); el detalle de compras, en [COMPRAS-IMPORTACIONES.md](COMPRAS-IMPORTACIONES.md).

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
  - Single Premium, Personaje destacado (paleta tomada de la foto), Catálogo 2×2, Nuevos ingresos/Próximamente, Precio accesible y Vendido/Reservado/Agotado;
  - interactivas (¿Cuál elegís?, ¿Cuánto creés que vale? con revelación, ¿Cuál te gustaría que traigamos?);
  - cierre con llamada a la acción.
- **Formato:** PNG de 1080×1920 con zonas seguras, render determinista (SVG). **Sin IA y sin costo por historia.** Se descarga un ZIP con los archivos numerados.
- **Precio:** en ARS, USD, ambos o ninguno, con la cotización del panel. Nunca se muestran costos ni datos privados; una prueba lo verifica.
- **Fotos sin permiso:** si una historia usa una foto sin permiso de uso, la exportación definitiva se bloquea. Solo se baja con la marca «BORRADOR – FOTO NO AUTORIZADA».
- **Publicación:** nada se publica solo en Instagram.

## Cargar singles desde Excel (17/12/2026)

Pedido del dueño: ChatGPT entra a la cuenta de Taobao, arma una planilla con nombre, gradeadora, nota, costo y demás, y al subirla al panel se carga todo. El dueño solo pone el precio y ve un **precio sugerido que viene en la planilla** (lo pone ChatGPT; la tienda no lo calcula).

- **Dónde:** Productos y stock → Singles → «Cargar desde Excel» (`/admin/singles?vista=crear-excel`).
- **Plantilla:** botón «Descargar plantilla (.xlsx)» (`GET /api/admin/singles/excel`), con la hoja «Cartas» y una hoja «Instrucciones». El botón «Copiar texto para ChatGPT» copia el pedido con las columnas exactas (`CHATGPT_PROMPT` en `src/features/singles/excel.ts`).
- **Columnas:** pedido, tienda, fecha (AAAA-MM-DD), **carta\***, personaje, coleccion, codigo_coleccion, numero, rareza, idioma, gradeadora (PSA/BGS/CGC/PCG/TAG/otra/sin gradear), nota, etiqueta, certificacion, cantidad (1 por defecto), **precio_pagado\*** (unitario), moneda (RMB por defecto, JPY o USD), precio_sugerido_usd, foto_url, link_producto y notas. Se aceptan mayúsculas, acentos y sinónimos («Precio», «Costo», «Foto»…), `.xlsx` o `.csv` (coma o punto y coma), hasta 300 filas y 4 MB.
- **Revisión (no escribe nada):** cada fila sale en verde (completa), amarillo (se importa con avisos: falta idioma, nota, sugerido o foto) o rojo (no se importa: falta carta o precio pagado, importe inválido, certificación repetida en el archivo o ya cargada en la tienda, o una certificación con cantidad mayor que 1).
- **Importar:** reutiliza el camino de una compra cargada a mano, así el costo, la comisión y la trazabilidad funcionan igual:
  - una compra por moneda (`createPurchase`, importación gestionada), con la comisión de Taobao de Configuración en las compras en RMB (queda «estimada», como en el formulario);
  - cotización: yuan/yen contra el dólar de la referencia del BCE y dólar de la tienda (`src/features/fx/ecb.ts`, el mismo origen que el formulario de compras);
  - un artículo interno «carta» por fila y un single por unidad (`createFromPurchase`);
  - los datos de la fila con origen «proveedor» y el precio sugerido en `single_units.suggested_price_usd_minor` (migración `0041`). **El precio de venta queda vacío y nada se publica.**
- **Fotos:** solo se descargan enlaces `https` de `*.alicdn.com`, `*.taobaocdn.com` o `*.tbcdn.cn` (también después de redirecciones), de hasta 8 MB y 10 s. Se guardan en el almacén privado como **referencia del proveedor**: no se publican sin que el dueño confirme el permiso o suba una foto propia. Si una falla, se avisa y se sube desde la ficha.
- **Excel de ChatGPT:** ChatGPT genera el .xlsx con el OpenXML SDK (XML con prefijo `x:` y rutas absolutas). Excel lo abre, pero ExcelJS no; antes de leerlo se pasa al formato habitual sin tocar los datos (`normalizeOpenXml`). Probado el 17/12 con la planilla real del dueño en la vista local con base descartable: 23 cartas en verde, importadas en 5 s, con las 23 fotos descargadas.
- **Reimportar el mismo archivo no duplica.** La clave de la compra es el sha256 del archivo y cada unidad crea como mucho un single.
- **Poner precios:** en la planilla de singles cada carta muestra «Sugerido USD X · Usar», y hay un botón masivo «Usar precio sugerido» para las seleccionadas. Ese botón solo completa los campos: se guarda con «Guardar borradores» o al publicar. La ficha de cada carta también muestra el sugerido.
- **Pruebas:** `tests/singles-excel.test.ts` (9): lectura y validación, plantilla, importación con comisión y costo ligados a la compra, sugerido sin precio de venta, reimportación sin duplicar, duplicados contra la tienda y lista de hosts de fotos.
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

Las tablas son nuevas y tienen RLS; la `0041` solo agrega una columna. Aplicarlas requiere la autorización del dueño.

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
