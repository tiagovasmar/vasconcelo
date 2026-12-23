# Asistente automático de la tienda (23/12/2026)

Globo «Ayuda» en las páginas de la tienda (no en `/admin` ni en `/mayorista-directo`). **Está apagado** hasta que el dueño guarda un tope mensual y lo activa en `/admin/marketing/asistente`.

## Qué hace
- Responde con el catálogo publicado, precios, stock, envíos, pagos y preguntas frecuentes, armados en el servidor (`src/features/asistente/datos.ts`).
- Recomienda hasta tres productos. La foto, el precio y el enlace salen del servidor, no del texto de la IA.
- Ofrece seguir por WhatsApp cuando no sabe algo o la persona quiere hablar con alguien. El mensaje lleva las últimas preguntas y lo envía la persona.

## Qué no hace
- No reserva, no descuenta stock, no ofrece descuentos, no promete cartas ni fechas y no conoce pedidos ni costos.
- Un importe o porcentaje que no está en los datos de la tienda ni lo escribió la persona **no se muestra**: se reemplaza por una respuesta segura. Esta verificación cubre importes y porcentajes, no el resto del texto, que puede tener errores. Por eso el chat lo avisa.

## Gasto
- Modelo Claude Haiku 5.5 con `ANTHROPIC_API_KEY` (la misma clave de la lectura de tarjeta). Sin clave, solo queda el botón de WhatsApp.
- Tope mensual de USD 1 a USD 500, por mes de Argentina. Antes de cada pregunta se aparta el costo máximo posible, con bloqueo en la base. Si no entra en el tope, no se llama a la IA y queda solo WhatsApp hasta el mes siguiente.
- Límites: 8 preguntas por minuto y 60 por día por conexión, 20 por conversación y 500 caracteres por pregunta.
- Las pruebas del dueño desde el panel gastan del mismo tope, pero no cuentan como clientes.

## Privacidad
- La pregunta se envía a Anthropic. Antes se quitan correos, teléfonos y números largos detectables.
- Se guardan pregunta y respuesta sin cuenta ni nombre (`assistant_questions`, migración `0047`). El texto se borra después de 90 días, al recibirse una pregunta nueva. Quedan solo el costo y los contadores.
- El personaje (`src/components/assistant-avatar.tsx`) es un dibujo original de la tienda, no de una marca.
- La conversación no se guarda en el navegador: al recargar empieza de cero.

## Panel
Estado, tope, gasto del mes, prueba antes de activar, «Buscaron y no lo tenés» (también en `/admin/kpis`) y las últimas preguntas.

## Pruebas
`tests/asistente.test.ts`. La vista local usa respuestas simuladas (`LECTOR_IA_SIMULADO=1`). **IA real probada el 23/12/2026** con 35 preguntas sobre el catálogo real con precios y stock ficticios (USD 0,017 en total; entre USD 0,0003 y 0,0024 por pregunta): no inventó importes, descuentos, fechas ni rarezas. Se ajustó el aviso de idioma y el botón de WhatsApp. El dueño confirmó después que todos sus productos son originales: figura en las preguntas frecuentes, de donde lo toma el asistente. La migración `0047` no está aplicada en Supabase.
