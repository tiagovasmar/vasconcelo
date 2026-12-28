# La tienda en Cloudflare (28/12/2026)

Decisión del dueño: mudar todo el sitio de Netlify a **Cloudflare, plan Workers Paid (USD 5 por mes)**, y conservar la base y las fotos en **Supabase**. El 28/12/2026 Netlify quedó suspendido por consumo y se apuntó `vasconcelo.shop` a Cloudflare (servidores de nombres cambiados en GoDaddy). Cada subida a `migracion/workers` publica la tienda.

## Qué cambia por dentro

| Parte | En Cloudflare |
|---|---|
| Servidor de Next.js | Un Worker, armado con OpenNext (`npm run cf:build`). Entrada: `cloudflare/worker.ts`. |
| Páginas guardadas | Bucket R2 `vasconcelo-paginas`; las renovaciones se anotan en Durable Objects. Se crean solos al publicar. |
| Fotos fijas | Se achican al compilar (`scripts/cloudflare/fotos.mjs`) y salen como archivos estáticos, sin costo por visita. |
| Fotos que sube el dueño | Siguen en Supabase. `sharp` no funciona en Workers: lo reemplaza `src/server/fotos-cloudflare.ts`, con Cloudflare Images (5.000 transformaciones gratis por mes; al pasarse, las fotos nuevas dan error 9422 y no se cobra nada). |
| Base | Una conexión por visita (`src/server/plataforma.ts`): Cloudflare no permite compartirla entre visitas. |
| Tareas programadas | Los tres horarios de Netlify, en `wrangler.jsonc`. Apagadas con `TAREAS_ACTIVAS=0`. |

El mismo código sigue compilando para Netlify con `npm run build`.

## Publicar en la dirección provisoria

Pasos confirmados con la documentación oficial el 28/12/2026. Lo que hace el dueño está marcado con **(dueño)**.

1. **(dueño)** Contratar Workers Paid (hecho el 28/12/2026).
2. **(dueño)** Activar R2 en Storage & databases → R2 → Overview. Es una suscripción aparte, con 10 GB y 1 millón de escrituras gratis por mes; el uso previsto queda muy por debajo.
3. Crear un Worker mínimo llamado exactamente `vasconcelo`. Hace falta que exista antes para cargarle las claves.
4. **(dueño)** Cargar las claves de la lista de abajo en Settings → Variables and Secrets.
5. **(dueño)** Settings → Builds → Connect: autorizar GitHub solo para este repositorio.
6. Settings → Build:
   - Rama de producción: `migracion/workers`. Desactivar las compilaciones de las demás ramas.
   - Compilar: `TIPOS_REVISADOS=1 npm run cf:build` (después de correr `npm run typecheck`). Publicar: `npm run cf:deploy` (reintenta si Cloudflare lo rechaza por tiempo de arranque, error 10021) (crea el bucket `vasconcelo-paginas` si falta).
   - Activar «Build cache».
   - Variable de compilación **(dueño)**: `DATABASE_URL` como secreto. Es independiente de las del Worker.
7. Subir un commit: conectar el repositorio no compila solo.
8. Revisar en el registro el tamaño (máximo 64 MiB; hoy 29,4) y el arranque (máximo 1 segundo), y probar en `https://vasconcelo.<cuenta>.workers.dev`.

Límites de compilación: 6.000 minutos por mes incluidos (después, USD 0,005 por minuto), 20 minutos por compilación. Estimado sin caché: de 7,5 a 15 minutos; falta medirlo. En Netlify, no abrir un pull request de esta rama hacia `main`: genera una copia automática que consume al visitarla.

**La dirección provisoria usa la base real.** Una venta, un precio o una foto cargados ahí son reales. Los cambios hechos desde el panel de Netlify no renuevan sus páginas guardadas, y al revés.

## Claves (las carga el dueño)

Worker → Settings → Variables and Secrets, tipo «Secret», con los mismos valores que en Netlify → Project configuration → Environment variables. Cargar las que existan allá:

- **Imprescindibles:** `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ADMIN_EMAIL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (o `SUPABASE_SERVICE_ROLE_KEY`), `SUPABASE_STORAGE_BUCKET`, `SUPABASE_RECEIPTS_BUCKET`, `WHATSAPP_NUMBER`.
- **Según la función:** `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`; `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_SITE_URL` y `MP_WALLET_ENABLED`; `ANTHROPIC_API_KEY`; `MAIL_PROVIDER`, `MAIL_API_KEY` y `MAIL_FROM`; `META_CONVERSIONS_ACCESS_TOKEN`; `SHIPPO_API_TOKEN` y `SHIPPO_TRACKING_ENABLED`; `DATABASE_SSL` y `CRON_SECRET`.

Cuidados:

- Netlify no deja volver a leer las claves marcadas como secretas. `BETTER_AUTH_SECRET` se generó **nueva** el 28/12/2026: al mudar el dominio se cierran las sesiones una vez y dejan de valer los enlaces privados de seguimiento mayorista ya enviados (hay que reenviarlos). No cambiarla de nuevo.
- Quedan para antes de mudar el dominio, con claves nuevas: `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y las `MP_*`.
- `BETTER_AUTH_URL` es `https://vasconcelo.shop` desde el 28/12/2026. Con ese valor, ingresar desde la dirección provisoria da error 500 («Host … is not in the allowed hosts list»): es la protección, no una falla.
- Mercado Pago: no cargar `MP_WALLET_ENABLED` durante la prueba. Los avisos de pago llegan a `vasconcelo.shop`, que todavía es Netlify.
- Google: para probar «Continuar con Google» en la dirección provisoria hay que agregar `https://…workers.dev/api/auth/callback/google` en Google Cloud. Para `vasconcelo.shop` ya está cargado.
- Ninguna clave va al repositorio ni al chat.

## Qué falta comprobar en Cloudflare real

- Nitidez, orientación y recorte de una foto de celular subida desde el panel. El simulador local no imita la calidad ni el recorte.
- Lecturas con IA, una factura real de Samurai y la consulta de precios de una tienda de la competencia.
- Uso de procesador por visita (Worker → Metrics).
- Velocidad contra Supabase en uso real.

## Base de datos: Hyperdrive (obligatorio)

Workers solo acepta certificados de entidades públicas y Supabase usa uno propio: la conexión directa se corta (el 28/12/2026 daba error 500 a los 10 s en carrito, cuenta y fichas). La tienda entra por la conexión `vasconcelo-supabase` de Hyperdrive, incluida en el plan.

- **Guardado de consultas apagado.** No encenderlo: mostraría stock y precios viejos.
- Tope de 20 conexiones (la base admite 60 en total y las comparte con Netlify).
- `DATABASE_URL` sigue haciendo falta para compilar. **Si se cambia la contraseña de la base**, hay que actualizarla en Hyperdrive, en los secretos del Worker, en los de compilación y en Netlify, todo a la vez.

## Mudar el dominio (solo con la aprobación del dueño)

1. Exportar todos los registros DNS de GoDaddy y compararlos con los que importa Cloudflare, sobre todo los de correo (MX, SPF, DKIM y DMARC). Revisar que DNSSEC no esté activo.
2. Agregar `vasconcelo.shop` en Cloudflare con el plan **gratuito** de dominio. **(dueño)** Cambiar los servidores de nombres en GoDaddy.
3. Asignar al Worker `vasconcelo.shop` y `www.vasconcelo.shop`, declarados como `routes` en `wrangler.jsonc` (el archivo pisa las rutas del panel).
4. Cambiar `BETTER_AUTH_URL`, cargar `MP_WALLET_ENABLED` y poner `TAREAS_ACTIVAS` en `1` en `wrangler.jsonc`.
5. **El mismo día**, apagar las tareas programadas de Netlify: nunca dos programadores a la vez.
6. Revisar inicio, fichas, ingreso, compra, comprobante, un aviso de Mercado Pago y el panel.
7. Dejar Netlify sin tocar unos días. **Para volver atrás:** apuntar otra vez el DNS a Netlify (raíz `75.2.60.5`, `www` a `vasconcelo.netlify.app`); la base es la misma y no se pierde nada.
8. Después, cambiar los textos del panel que nombran a Netlify («Falta la clave de la IA en Netlify…»).

## Probado en el motor local (28/12/2026)

Páginas públicas, renovación al cambiar un precio, ingreso, panel, fotos, compra por transferencia con comprobante y descuento de stock, planillas de Excel, lectura de PDF y las tres tareas programadas (la de la competencia, sin tiendas cargadas). `cloudflare/silencio.ts` evita que el lector de Excel escriba el contenido de las planillas en los registros.

## Probar en esta computadora

1. Base de prueba levantada y `DATABASE_URL` apuntando a ella.
2. `npm run cf:build`. Con `TIPOS_REVISADOS=1` no repite la revisión de tipos.
3. Un `.dev.vars` con valores ficticios (Git lo ignora).
4. `npm run cf:preview` y abrir `http://localhost:8787`.

El almacén local de archivos no existe en Workers: para probar fotos hace falta un Supabase simulado.
