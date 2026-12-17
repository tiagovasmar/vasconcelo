-- 17/12/2026: el dueño está autorizado a usar todas las fotos de proveedores. Las fotos de referencia que quedaron sin marcar
-- (antes era obligatorio confirmar el permiso) pasan a estar marcadas para publicar. No publica nada por sí sola: una carta
-- sigue en borrador hasta que el dueño la publica.
UPDATE "single_photos" SET "authorized" = true WHERE "authorized" = false AND "photo_source" = 'proveedor_referencia';
