# Ventas y panel más práctico (05–06/12/2026)

Rama `codex/compras-importaciones`. Todo local: sin publicar, sin push, sin commit y sin migraciones nuevas. Se probó con datos ficticios.

## Qué hay de nuevo

### 1. «Todas las ventas» (`/admin/ventas/todas`)
Hay una sección nueva, **Ventas**, en el menú (Inicio → Ventas → Todas las ventas / Registrar venta).

- **Inicio (24/12/2026):** selector de mes junto al título (`/admin?mes=AAAA-MM`, del mes actual al de la primera operación). Cambia ventas, barras (por día en el mes actual, por semana en los anteriores), tarjeta, ganancia, cobrado y saldo del mes. «Vendido hoy» y «Falta cobrar (todos los meses)» no dependen del mes; este último sale de `salesListing`, igual que en Todas las ventas. Se sacó la sección «Ganancia de…» de abajo, que repetía lo mismo.
- **Arriba, «A cobrar».** Muestra las ventas que ya se organizaron pero no se cobraron del todo: ventas con saldo (cobro parcial), pedidos con importe acordado y saldo, entregas agendadas y compras web que esperan la transferencia (todavía sin comprobante ni pago confirmado). Aparecen las de **cualquier mes**, de la más vieja a la más nueva, con la fecha y «hace N días».
- **Por mayor / por menor.** Cada venta lleva su etiqueta. Las ventas por mayor tienen además un color propio: borde y fondo dorados.
- **Moneda.** El día y el subtotal se muestran en la moneda de la venta. Una venta en USD se muestra y se suma en USD, y una en pesos, en pesos; los dos totales no se mezclan. En las ventas en USD, «Falta» es la parte proporcional del saldo en pesos. La tarjeta «Falta cobrar (todo)» da además el equivalente total en pesos.
- **Filtros.** Mes, búsqueda (cliente, producto o referencia), canal (todas / por mayor / por menor) y cobro (todo / pendientes / cobradas).
- Los importes cobrados, pendientes y de costo salen de `profitReport`, la misma fuente que Facturación y Contabilidad (`src/features/ventas/listado.ts`).

### 2. Cobrar desde la lista
- Si una venta no tiene pedido vinculado y le queda saldo, «Registrar cobro» abre en el mismo lugar un formulario con el tipo, el medio, el importe (propone el saldo) y la fecha. Lo usan Todas las ventas y la bandeja de Facturación. El cobro se registra con el circuito de siempre (`registerSalePayment`), así que un doble clic no lo duplica y nunca se puede cobrar más que el total.
- Si la venta está vinculada a un pedido, el botón lleva al cobro de ese pedido (`/admin/pedidos/<id>#admin-pago`), para no duplicar pagos.

### 3. Avisos de lo que queda colgado (inicio del panel)
La sección «Se está quedando colgado» (`src/features/admin/pendientes.ts`) solo lee, no cambia nada. Avisa de:
- ventas o pedidos con saldo de **más de 7 días**;
- ventas con «Costo pendiente»;
- compras con unidades sin despachar hace **más de 21 días**;
- ciclos de tarjeta cerrados sin resumen o con cargos sin resolver;
- gastos de todos los meses que todavía no se cargaron (se tiene en cuenta el día del mes en que suelen pagarse).

Los plazos de 7 y 21 días son **criterios de trabajo míos, no reglas comerciales**. Se cambian en `PENDING_RULES`.

### 4. Gastos de todos los meses (Contabilidad → Movimientos → «Gastos de todos los meses»)
- Una plantilla guarda el concepto, la categoría, la cuenta en pesos, el importe habitual (o «varía») y el día del mes en que suele pagarse. Se guardan en `admin_settings` (`expense_templates`), sin tablas nuevas, con un máximo de 40.
- «Cargar <mes>» registra el gasto con `registerManualExpense`. La clave es plantilla + mes, así que cargar dos veces el mismo mes no duplica. La fecha tiene que caer dentro de ese mes.
- Si el importe varía, hay que escribirlo: nunca se completa solo. Se puede marcar «Por pagar».
- Borrar una plantilla no borra los gastos ya cargados.

### 5. Buscador del panel
- Está en el encabezado de todas las páginas del panel (`/admin/buscar`).
- Con una referencia exacta (VT-…, TT-…, CO-…, EN-…) va directo a esa ficha.
- Con texto, busca en ventas (referencia, contacto, nota, cliente), pedidos, compras, despachos, clientes y productos del catálogo. Pide al menos 2 letras y escapa los comodines.

### 6. Panel en el celular
- El menú principal y los submenús se deslizan horizontalmente.
- El buscador ocupa todo el ancho.
- Se corrigió que la grilla del panel se ensanchara más que la pantalla (`grid-cols-[minmax(0,1fr)]`).
- La bandeja de Facturación se desbordaba: el texto oculto de la columna «Acción» quedaba fuera del contenedor con scroll. Se agregó `relative` al contenedor.
- Resultado: las 12 páginas principales del panel entran en 390 px.

### 7. Productos: los que tienen stock van arriba
En `/admin/productos`, los productos con stock (no retirados, con stock mayor que 0) van siempre primero, cualquiera sea el orden elegido. La tienda pública ya los ordenaba así.

### 8. Pruebas de catálogo puestas al día
Las 26 pruebas desactualizadas reflejaban cambios deliberados del catálogo:
- tandas del 24/11/2026: cajas Slim, Jumbo y Gem Pack con precio USD;
- borradores del 02/12/2026;
- portadas de proveedor agregadas;
- exportación mayorista solo del dueño;
- tablas nuevas del esquema.

Cada regla se sigue exigiendo para su lote, y se agregaron reglas para las tandas posteriores: precio USD sin pesos inventados, sin stock no se puede comprar y los borradores no se publican.

Al revisarlas aparecieron dos problemas reales, que se corrigieron:
- **Respaldo incompleto.** `src/db/portable.ts`, la lista de tablas de respaldo y restauración, no incluía 14 tablas: cobros en partes, comprobantes, planes de cobro, cuentas, transferencias, detalle de gastos, tarjeta, operaciones de despacho y atribución. Un respaldo no las habría guardado. Se agregaron en orden de dependencias. Las cuentas que siembra la migración 0030 no cuentan como «datos» al restaurar sobre una base nueva y se reemplazan por las del respaldo (marca `seeded`).
- **Planilla histórica.** `datos/precios-y-stock.csv` tenía el SKU viejo de Gem Pack Vol. 6 (`ZH-1070975018438`): al importarla, esa fila daba error. Se cambió al SKU vigente, `ZH-CBB6-BOX`. La fila seguía vacía: sin precio ni stock.

### 9. Saldo por cliente (`/admin/clientes`)
- **Ficha del cliente:** tarjeta «Falta cobrar» (pesos y dólares por separado) y la sección «Lo que falta cobrar», con las mismas filas y el mismo cobro rápido que «A cobrar» en Todas las ventas.
- **Lista de clientes:** el resumen «Clientes con saldo pendiente» muestra el total y la cantidad de clientes. Cada cliente con saldo lleva la etiqueta «Debe …», y la vista `?deuda=1` muestra solo los que deben: el que más debe primero, con la operación más vieja y el teléfono.
- No calcula nada nuevo: agrupa por cliente las filas de «A cobrar» (`src/features/customers/deuda.ts`), que salen de `profitReport`. Las operaciones sin perfil de cliente se informan aparte y no se atribuyen a nadie. El saldo a favor no se descuenta solo de la deuda: se sigue aplicando desde el pedido.
- Componente compartido `src/components/to-collect-list.tsx`.

## Verificación
- `tsc` y `eslint` sin errores.
- Suite completa: 758 pasan y 1 se omite. Algunas pruebas fallaron por tiempo porque el build corría en paralelo. Esos 20 archivos se volvieron a correr solos: 313/313.
- `tests/panel-ventas-avisos.test.ts` (nuevo, 8 pruebas): «a cobrar» de cualquier mes y en orden, parcial → cobrada, venta en USD, filtros, plantillas idempotentes por mes, avisos y buscador.
- Build de producción en `http://localhost:3161` con datos ficticios:
  - recorrido de Facturación y Contabilidad: 33/33;
  - cobro rápido desde Todas las ventas: la venta sale de «A cobrar» y queda cobrada en su ficha;
  - acción de cobro en la bandeja de Facturación (venta de noviembre con saldo);
  - el buscador va directo con una referencia exacta, encuentra por cliente y avisa cuando no hay resultados;
  - una plantilla se carga una vez y el segundo intento no duplica;
  - avisos en el inicio;
  - orden de productos: las 6 con stock primero;
  - 12 páginas sin desborde a 390 px.
- Capturas en `docs/capturas/tanda-ventas-dic/`.
- Saldo por cliente (06/12):
  - prueba nueva en `tests/panel-ventas-avisos.test.ts`: agrupa por cliente, separa ARS de USD, deja aparte lo que no tiene cliente y una venta cobrada deja de sumar;
  - en el build, 14/14 en escritorio y en 390 px, sin desborde. Capturas en `docs/capturas/saldo-por-cliente/`.
- Suite completa del 06/12: 759 pasan y 1 se omite (68 archivos).

## Notas
- En `next dev`, la vista 3161 se recarga sola todo el tiempo, porque el observador de archivos ve la base embebida dentro de `.local`. Es un efecto del modo desarrollo: las mediciones se hicieron sobre el build de producción.
- Nada de esto se publicó. Las migraciones `0030` y anteriores siguen sin aplicarse en Supabase.
