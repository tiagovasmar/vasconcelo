import { products as chinaDiciembre } from "@/content/real/china-diciembre";
import japonMiami from "@/content/real/japon-miami-fichas.json";

/**
 * Fichas mayoristas nuevas de diciembre (China y Japón vía Miami), cargadas con fotos y precios en BORRADOR por `cargar-mayorista-diciembre` y
 * `cargar-mayorista-japon-miami`. La vista previa del administrador las muestra aunque todavía no tengan precio («pendiente de cotización»).
 * La página de clientes NO usa esta lista: solo muestra productos visibles con tramo publicado.
 */
export const NEW_WHOLESALE_IDS: ReadonlySet<string> = new Set([
  ...chinaDiciembre.map((p) => p.id),
  ...(japonMiami as Array<{ id: string }>).map((p) => p.id),
  "ja-30th-johto-card-set",
]);
