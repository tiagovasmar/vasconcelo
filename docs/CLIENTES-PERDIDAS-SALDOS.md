# Clientes, pérdidas y saldo a favor

Implementación local. No modifica pedidos históricos por su cuenta ni está publicada.

## Elegir el cliente y recuperar mayoristas anteriores

Al crear un pedido mayorista se elige entre «Seleccionar perfil existente» y «Crear perfil nuevo». La primera permite buscar por nombre, teléfono o correo; la segunda guarda sus datos junto con el pedido. El mismo teléfono o correo reutiliza el perfil registrado, evitando duplicados.

En `/admin/clientes`, la sección «Clientes de pedidos mayoristas anteriores» muestra hasta 100 pedidos sin perfil, incluso entregados o cancelados. Seleccionar hasta 50 y pulsar «Crear o asociar perfiles». Los pedidos del mismo teléfono se reúnen en un perfil, conservando pagos e importes; también se asocian sus ventas vinculadas. Los reintentos y ejecuciones simultáneas no duplican perfiles. Cada pedido se confirma por separado y los errores se muestran con su referencia.

Los pedidos eliminados de la lista se excluyen de esa recuperación, incluso si se intenta enviar una selección antigua. Restaurar un pedido vuelve a habilitar su asociación. Si ya estaba asociado, se conserva en el historial con la indicación de eliminado y no se cuenta como pendiente.

Si falta nombre o teléfono, abrir el pedido y seleccionar un perfil existente o completar los datos. No se unen pedidos solo porque el nombre coincida. Si una venta vinculada ya tiene un perfil, se conserva esa asociación; si varias ventas tienen clientes distintos, el pedido queda para revisión.

## Pedido completo perdido con seña cobrada

1. Abrir el pedido mayorista anterior y revisar el cliente asociado. Para pedidos antiguos, seleccionar o guardar su perfil en el detalle.
2. Abrir el registro de pérdida. Dejar seleccionadas todas las unidades del pedido e indicar la fecha real, motivo y referencia del transportista.
3. Revisar el costo real irrecuperable: mercadería y demás costos que efectivamente se perdieron. No es el precio de venta. Si se registra en USD, se conserva la cotización histórica usada para contabilizarlo en pesos.
4. Revisar la seña que se conservará como saldo a favor en USD o ARS y confirmar. El sistema limita ese importe a los pagos disponibles del pedido, sin volver a crear un cobro.
5. Abrir el pedido nuevo, asociar el mismo perfil y usar «Aplicar saldo a este pedido». Esto también funciona si el nuevo pedido ya está en camino y todavía tiene saldo pendiente.

La pérdida queda en el historial con sus unidades, costo, motivo, fecha y autor. No devuelve unidades al stock. También se admiten pérdidas parciales, conservando lo que aún se puede entregar.

El formulario muestra el disponible por moneda y precarga la seña completa. Ambos importes son editables, incluso en una moneda sin cobros. Dejar una entrada vacía equivale a cero. Superar lo cobrado o cambiar la moneda muestra una advertencia y requiere confirmar el otorgamiento; no impide continuar. El servidor exige esa confirmación explícita.

La parte respaldada por pagos se libera del pedido original hasta el equivalente efectivamente cobrado. Cualquier excedente se guarda como «Crédito adicional otorgado», sin ingreso de dinero y sin producir un saldo negativo del pedido de origen. Cambiar la moneda de un crédito no cambia la moneda real del cobro; las correcciones del registro de cobros deben documentarse aparte. Al anular la pérdida se revierten ambas partes, si sigue disponible el total del crédito emitido.

## Unificación explícita de perfiles

La operación interna `mergeCustomers` reúne pedidos, ventas, registros de pérdida y movimientos de saldo bajo el perfil principal, conservando los importes originales. Guarda auditoría y el perfil anterior como alias en la configuración privada. Su contacto sigue reconociéndose, los enlaces anteriores redirigen al principal y la lista/buscador muestran un solo cliente. No se fusionan personas por coincidencia de nombre ni se generan pagos nuevos. Se respalda la base antes de una corrección real.

## Qué muestran los importes

- **Cobros reales:** dinero recibido en su fecha original. Convertir una seña en crédito no borra el ingreso de caja que realmente ocurrió.
- **Saldo del cliente:** crédito disponible en la moneda recibida. USD y ARS permanecen separados.
- **Aplicación de saldo:** pago sin movimiento nuevo de caja; reduce el pendiente del pedido de destino. Un crédito en USD se valora con el acuerdo/cotización de ese pedido.
- **Vendido y pendiente:** el acuerdo perdido deja de formar parte de las ventas esperadas. Son resúmenes de gestión que recalculan los pedidos vigentes, no comprobantes fiscales ni libros inmutables.
- **Pérdidas del período:** costo irrecuperable registrado en el mes de la fecha indicada. No crea otro pago de mercadería ni de envío. El costo perdido se separa del costo de las unidades restantes para no contarlo dos veces.

El perfil muestra contacto, compras, ventas, pedidos y movimientos de saldo. Los cobros en moneda original y el equivalente histórico neto en pesos se distinguen; no se convierten los saldos automáticamente a la cotización actual.

## Correcciones

Anular un pago realizado con saldo devuelve ese crédito al cliente. Para anular una pérdida, debe quedar saldo suficiente para revertir el crédito que emitió; si ya se aplicó, primero anular su aplicación en el pedido de destino. Ambas acciones conservan historial. No se elimina físicamente la cuenta corriente.

La aplicación del saldo se realiza en pedidos con seguimiento. Este lote no agrega una billetera como medio de pago directo del formulario de venta minorista.

## Publicación futura

Aplicar `0022_clientes_perdidas_saldos` y `0023_asociacion_clientes_ventas` junto con las migraciones anteriores pendientes y el código compatible, después del respaldo y la autorización del lote. En este trabajo solo se migraron PostgreSQL local y bases descartables de pruebas.
