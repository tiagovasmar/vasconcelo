# Decisiones comerciales pendientes (pedidos, encargos y mayoristas)

Nada de esto se inventó: los campos existen, están vacíos o con una **decisión de trabajo marcada** y no se publican como condiciones reales hasta que el dueño las confirme. Se agrupan para responder de una vez.

## Confirmación del dueño en Codex (02/11/2026)
El dueño pidió dejar pendientes mínimo, combinación, tramos/precios, demoras, plazo de reintegro y cancelación voluntaria. Deben poder configurarse después desde `/admin/mayoristas`, sin cambiar código. Se agregaron allí los dos textos que faltaban (plazo y cancelación), vacíos por defecto. El servidor impide abrir el catálogo mientras falte cualquiera de esas condiciones; no se cargaron condiciones reales.

El cobro en entregas parciales sigue **sin decidir**. Se conserva el control existente de pago completo antes de despachar/entregar; no se interpreta como una aprobación comercial del dueño.

Confirmado: mayorista solo por pedido, seña 20%, resto al llegar a Argentina antes del despacho o al retirar, transferencia/efectivo sin descuento adicional, financiación a 3 o 6 meses solo por consulta y reintegro de la seña si se pierde el paquete o no se puede cumplir. La vista previa usa valores identificados como FICTICIOS en una base nueva descartable.

## A. Mayoristas (el catálogo no se abre sin mínimos, combinación, tramos publicados, demoras, plazo de reintegro y cancelación)
1. **Compra mínima**: 2 cajas por pedido. Los sobres no cuentan.
2. **Combinación de productos**: ¿las unidades de distintos productos suman para alcanzar el mínimo y cada tramo (`pedido`) o cada producto llega a su propio tramo (`producto`)? Hoy el mínimo global en unidades suma todo el pedido en ambos modos. El selector cambia qué cantidad se usa para buscar el tramo de cada producto.
3. **Escalas**: desde qué cantidades hay cada tramo y el precio unitario de cada uno, por producto. (La referencia `costo final × 1,5` ya está en el panel; hacen falta compras confirmadas para verla.)
4. **Demora estimada**: definida por el dueño el 23/12/2026: de 8 a 12 días hábiles desde el día que se paga la seña (`mayorista.delay` en `src/content/politicas.ts`).
5. **Moneda de los precios mayoristas**: USD. Queda definir si la seña y el resto se cobran en USD o en pesos al equivalente.
6. **Financiación a 3 o 6 meses**: hoy solo se informa que se puede consultar. ¿Hay algo más para publicar? (No se prometieron aprobación, cuotas ni tasas.)

## B. Encargos y reintegros
7. **Pago antes de entregar**: hoy el servidor exige el **pago completo** (seña + 80%) confirmado antes de despachar, dejar listo para retirar o entregar *cualquier* parte de un encargo o pedido mayorista. Con entregas parciales, ¿se cobra todo antes de la primera entrega o proporcional a lo entregado?
8. **Plazo de reintegro de la seña** cuando el paquete se pierde o un problema impide cumplir el encargo. (Hoy el texto dice que «se reintegra la seña» sin plazo.)
9. **Cancelaciones voluntarias**: se pueden solicitar. Una vez confirmada la orden al proveedor, la seña no se devuelve porque el producto ya está pagado. El reintegro por pérdida o incumplimiento se trata por separado.
10. **Encargos sin vencimiento**: confirmado que no hay cotizaciones con vencimiento; ¿hay un tiempo máximo para pagar la seña tras confirmar el importe?

## C. Costos y ganancia
11. **Método de costo**: hoy el costo de una venta es el **promedio ponderado de las compras confirmadas** al momento de venderla. ¿Preferís otro criterio (por lote / el último costo / FIFO)?
12. **Comisiones**: hoy se cargan a mano por venta. ¿Hay comisiones fijas (cobro con tarjeta, plataforma) que convenga calcular solas?
13. **Ventas anteriores**: no tienen costo y figuran «Costo pendiente»; se completan una por una (o con el promedio) desde Costos. ¿Querés cargar costos históricos?

## D. Avisos y cuentas
14. **Invitados**: no dejan correo, así que no reciben avisos (ven el estado por el navegador o por el enlace privado que les compartís). ¿Querés pedir un correo opcional al comprar como invitado?
15. **Google**: crear el proyecto y las credenciales (ver [GOOGLE.md](GOOGLE.md)); confirmar el nombre de la app, el correo de soporte y el logotipo.
16. **Textos legales**: actualizar la política de privacidad y las condiciones (Google, comprobantes de transferencia, avisos por correo, consentimiento de reposición, condiciones de seña y reintegro). Siguen siendo borradores del proyecto.
17. **Remitente de correo verificado** (dominio propio) para los avisos reales: sin esto no sale ningún correo en producción.
