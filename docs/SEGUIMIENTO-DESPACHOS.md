# Seguimiento de despachos

En Compras e importaciones, abrí el despacho y elegí Cargar seguimiento. Seleccioná la empresa y guardá el número de guía. El seguimiento de importación es interno. El pedido conserva una guía aparte para la entrega al cliente.

## Consulta de la empresa

La consulta viene desactivada. Para habilitarla, revisá la cobertura y los cargos de [Shippo](https://docs.goshippo.com/tracking/tracking) para las guías externas. Configurá en el entorno del servidor SHIPPO_API_TOKEN y SHIPPO_TRACKING_ENABLED=true. Reiniciá la aplicación. Nunca incluyas la clave en archivos versionados ni en variables públicas del navegador.

El panel consulta guías de FedEx, UPS, USPS y DHL Express al abrir la vista, al volver a la pestaña y cada 30 minutos mientras esté visible. Se conserva por 30 minutos el resultado de consultas exitosas por empresa y número. No hay procesos en segundo plano con el panel cerrado. Solo se envían el identificador de la empresa y la guía. Usá un número simple para la consulta automática. Con un enlace completo, el seguimiento es manual.

El estado del transportista es informativo. La llegada estimada aparece si la informa la empresa. Con guía en preparación sin estado confirmado aparece «Preimposición · sin confirmar». Una entrega informada por el transportista no acredita stock ni confirma la entrega al comprador. Registrá las fechas de salida y recepción en el despacho.

## Miami a Argentina por kilo

En Despachos → A Argentina, abrí Envío, impuestos y reparto y elegí Miami → Argentina por kilo. Cargá el peso facturado en kg y revisá la tarifa en USD por kg. Si dejás vacía la cotización, se usa la de la tienda. El total reemplaza el flete de este tramo y los impuestos adicionales quedan en cero. Se mantiene el reparto por unidad. El tramo previo a Miami mantiene sus propios costos y guía.

Al guardar, verificá el total y registrá la salida cuando corresponda. El precio del flete por sí solo no confirma que salió el bolso. Para dejar de usar este método seleccioná costos separados, revisá los importes y guardá el formulario de costos.
