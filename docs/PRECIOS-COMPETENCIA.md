# Precios de la competencia (`/admin/productos/mercado`, 25/12/2026)

Compara el precio propio con el de otras tiendas argentinas: más barato, precio del medio y más caro. **Nunca cambia precios propios.**

- **Tiendas que se leen solas:** las que el dueño agrega con el enlace de una categoría y publican precios estructurados. Se leen como mucho una vez por día (`netlify/functions/precios-mercado.ts`), respetando `robots.txt`. Hay cuatro sugeridas: Café de Coleccionables, Shibuya Comic Store, Al Battle TCG y Dojo Manga Store.
- **Coincidencias:** el sistema sugiere qué producto propio es cada uno y el dueño confirma una vez. Solo entran en la cuenta los confirmados, con stock y leídos hace 21 días o menos.
- **A mano:** TCG Fans, Mercado Libre, Instagram y Facebook. Los términos de TCG Fans (sección 23) prohíben la lectura automática sin autorización escrita y el sitio bloquea robots: no se evade. Si el dueño consigue permiso, se puede sumar.
- No hay forma de medir «todas» las tiendas: el resultado vale para las cargadas. Son precios de lista, sin descuentos por transferencia.
- Datos en `admin_settings` (`mercado:*`), sin migración. Código: `src/features/mercado/`. Pruebas: `tests/mercado.test.ts`.
