# Páginas guardadas y dólar una vez por día (28/12/2026)

Pedido del dueño: que la tienda no arme cada página en cada visita, porque gasta créditos y tarda; que el dólar se actualice **una vez por día, cuando abre el mercado**.

## Cómo funciona

- **Guardadas ya armadas:** inicio, `/sellados` y `/singles` sin filtros, fichas, colecciones, «Próximamente», landing mayorista, «Cómo comprar» y textos legales. Las fichas se guardan con su primera visita.
- **Se arman en el momento:** catálogo con filtros o búsqueda, carrito, compras, cuenta, seguimiento, panel y vista previa del dueño.
- **Se renuevan cuando:**
  1. el dueño cambia algo desde el panel (`adminFromRequest` → `renewAfterAdmin`; no cuentan las operaciones privadas, como contabilidad o recortes);
  2. un comprobante, un pago de Mercado Pago o una preventa mueven stock;
  3. corre la tarea diaria `netlify/functions/renovar-paginas.ts`: 00:05 (terminan las ofertas con fecha), 11:05 (dólar del día) y 12:05 (por si a las 11 no estaba publicado);
  4. como tope, a las 24 h.
- Renovar solo marca las páginas como vencidas: cada una se rehace con su próxima visita.
- El carrito y la compra **siempre** validan precio y stock contra la base. Una página atrasada no permite vender algo agotado ni a otro precio.

## Dólar

- Se consulta una vez por día desde las 11:00 (`lastOpening` en `src/features/fx/convert.ts`). Si falla, se reintenta cada 15 minutos. Si la tarea no corre, lo trae la primera visita.
- Una cotización automática vale hasta **48 h** sin una consulta exitosa (antes 24 h, con consultas cada 15 minutos). Pasa a llevar aviso a las 26 h. El modo manual no cambió.
- Si el dólar se mueve fuerte durante el día: panel → Cotización → «Consultar ahora», o fijar un valor manual. La tienda se renueva en el acto.

## A tener en cuenta

- La compilación arma las páginas fijas, así que **necesita la base** (`DATABASE_URL` también en el entorno de compilación).
- Un script que escribe directo en la base no renueva la tienda: se ve con la próxima renovación o al guardar cualquier cambio en el panel.
- Los filtros se separan en `rewrites` de `next.config.ts`. Un filtro nuevo se agrega también ahí; si no, se ignora.
- La tarea se autentica con una firma hecha con `BETTER_AUTH_SECRET`: no hay variables nuevas.

- En Cloudflare hay además una copia cerca del visitante, que se borra en cada renovación. Ver `docs/CLOUDFLARE.md`, «Copias cerca del visitante».

## Medición local (procesador por visita, mediana)

| Página | Antes | Después |
|---|---|---|
| Inicio | 140 ms | 16 ms |
| Sellados | 93 ms | 15 ms |
| Ficha | 78 ms | 16 ms |
| Mayorista directo | 187 ms | 31 ms |
| Sellados con filtro | sin medir | 62 ms |

Medido con `next start` y la base de desarrollo; la precisión del reloj es de unos 15 ms. En Netlify una página guardada se entrega desde su caché, sin ejecutar la función.
