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

Todas las tablas son nuevas y tienen RLS. Aplicarlas requiere la autorización del dueño.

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
