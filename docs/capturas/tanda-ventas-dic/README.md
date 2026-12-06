# Capturas — ventas y panel (06/12/2026)

Build de producción local (`http://localhost:3161`) con datos **ficticios**. Escritorio 1280 px y celular 390 px.

- `desktop-admin_ventas_todas.png` / `mobile-admin_ventas_todas.png`: Todas las ventas, con «A cobrar» arriba y la venta por mayor en dorado.
- `desktop-admin.png` / `mobile-admin.png`: inicio del panel con «Se está quedando colgado».
- `desktop-admin_facturacion_mes_2026_11.png` / `mobile-…`: bandeja de Facturación con «Registrar cobro».
- `desktop-admin_contabilidad_movimientos.png` / `mobile-…`: gastos de todos los meses.
- `desktop-admin_buscar_q_prueba.png`: buscador.
- `desktop-admin_productos.png`: productos con stock arriba.

## Antes / después (`comparaciones/`)

El «antes» se reconstruyó deshaciendo solo los cambios de esta tanda en una copia aparte del proyecto, levantada como build de producción (puerto 3162), con los mismos datos ficticios. La única diferencia de datos es el gasto «Hosting PRUEBA» que se cargó desde una plantilla, que existe solo en el «después».

1. Inicio en escritorio · 2. Inicio en celular · 3. Ventas en escritorio (antes «Registrar ventas», después «Todas las ventas») · 4. Ventas en celular · 5. Facturación en escritorio · 6. Facturación en celular · 7. Movimientos de contabilidad · 8. Productos.
Cada par también está suelto: `NN-…-antes.png` / `NN-…-despues.png`.
