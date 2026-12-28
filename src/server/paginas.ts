import { revalidatePath } from "next/cache";
import { after } from "next/server";

/**
 * Las páginas públicas (inicio, catálogo sin filtros, fichas, colecciones, textos) quedan GUARDADAS ya armadas y se entregan iguales a todos.
 * Se rehacen cuando se llama a esta función (cambio del panel, venta, comprobante, dólar del día) y, como red de seguridad, una vez cada 24 h
 * (`revalidate` de cada página). Renovar es barato: solo las marca como vencidas y cada una se rehace con su próxima visita. Ver docs/PAGINAS-GUARDADAS.md.
 */
function renew() {
  try {
    revalidatePath("/", "layout");
  } catch {
    /* fuera de Next (scripts, pruebas) o durante el armado de una página: no hay nada que renovar desde acá */
  }
}

/** Renueva cuando la respuesta ya salió, es decir, con los datos ya guardados. Nunca lanza. */
export function renewStorefront() {
  try {
    after(renew);
  } catch {
    renew();
  }
}

/** Operaciones del panel que no cambian nada de lo que ve el público: no vale la pena rehacer la tienda por ellas. */
const PRIVATE = ["contabilidad", "compras/fotos", "compras/factura", "marketing/recorte", "marketing/recortes", "marketing/exportaciones", "mercado", "avisos", "notificaciones"];

/** Cualquier cambio hecho desde el panel renueva la tienda, salvo las operaciones privadas de la lista. */
export function renewAfterAdmin(req: Request) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const path = new URL(req.url).pathname.replace(/^\/api\/admin\//, "");
  if (PRIVATE.some((p) => path === p || path.startsWith(`${p}/`))) return;
  renewStorefront();
}
