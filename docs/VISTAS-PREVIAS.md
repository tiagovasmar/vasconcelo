# Vistas previas al compartir un enlace (02/01/2027)

Pedido del dueño: las imágenes que mostraban WhatsApp e Instagram al mandar un link se veían poco profesionales. Inicio, sellados, colecciones y mayoristas no declaraban ninguna, y los singles mandaban una dirección de `localhost`.

- **Secciones** (`public/vistas/*.jpg`): inicio, mayorista, singles, sellados y próximamente. Las demás páginas usan la del inicio.
- **Productos y colecciones** (`public/vistas/products/…`): la primera foto del catálogo sobre el fondo de la marca. La colección usa su caja.
- **Fotos subidas desde el panel** (singles incluidos): `/images/uploads/vista/<foto>.jpg` arma la imagen la primera vez y la guarda en el almacén como `<foto>-vista-v1.jpg`, para no gastar el tope mensual de Cloudflare Images. Si cambia el diseño, subir `VERSION` en `src/server/vista-previa.ts`.
- **Al agregar productos al catálogo:** `node --import tsx scripts/vistas-previas.mjs` (arma lo que falta; `--todo` rehace todas). `tests/vistas-previas.test.ts` avisa si falta alguna.
- WhatsApp guarda la vista previa de un enlace ya compartido: puede tardar en mostrar la nueva.
- Pruebas: `tests/vistas-previas.test.ts`, `tests/fotos-cloudflare.test.ts` y `tests/e2e/colecciones-vistas-previas.spec.ts`.
