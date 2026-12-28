import { expect, type Page } from "@playwright/test";
import { catalog } from "../../src/content/catalog";
import type { Product } from "../../src/content/schema";
import { isListedProduct } from "../../src/features/catalog/visibility";
import { renovarPaginas, testDb } from "./helpers";

/**
 * Lo que la tienda publica hoy, leído del mismo catálogo que usa el servidor «real»: los conteos no se escriben a mano,
 * así una carga nueva de productos no rompe pruebas que no tienen nada que ver con ella.
 */
export const publicados = (filtro: (p: Product) => boolean = () => true) =>
  catalog.products.filter((p) => isListedProduct(p) && p.kind !== "single" && (p.game ?? "pokemon") === "pokemon" && filtro(p));
export const enColeccion = (id: string) => publicados((p) => p.expansionIds.includes(id));
export const colecciones = (idioma?: string) => {
  const todos = catalog.products.filter((p) => isListedProduct(p) && p.kind !== "single").flatMap((p) => p.expansionIds);
  return catalog.expansions.filter((e) => (todos.includes(e.id) || e.cards.length > 0) && (!idioma || e.language === idioma));
};

const PAGINA = 12;
/** «Mostrando 1–12 de 87 productos», para la página indicada. */
export async function esperarConteo(page: Page, total: number, pagina = 1) {
  const texto = `Mostrando ${(pagina - 1) * PAGINA + 1}–${Math.min(pagina * PAGINA, total)} de ${total} producto${total === 1 ? "" : "s"}`;
  await expect(page.getByRole("status").filter({ hasText: new RegExp(`^${texto}$`) })).toBeVisible();
}
export const paginas = (total: number) => Math.ceil(total / PAGINA);

/**
 * La ficha muestra contenido, garantías y cartas recién cuando el producto tiene precio. Esto carga un precio en dólares en la base DESCARTABLE del
 * servidor «real», sin cotización: la ficha queda completa y sigue «Precio a confirmar» y sin stock, como el resto del catálogo de prueba.
 */
export async function cargarPrecios(ids: string[]) {
  for (const id of ids) if (!catalog.products.some((p) => p.id === id)) throw new Error(`No existe el producto ${id}`);
  const sql = testDb("real");
  try {
    for (const id of ids) await sql`insert into product_overrides (product_id, price_usd_minor, stock_quantity, visible, updated_at, updated_by_email)
      values (${id}, 1000, 0, true, ${Date.now()}, 'prueba@example.com')
      on conflict (product_id) do update set price_usd_minor = 1000, stock_quantity = 0`;
  } finally { await sql.end(); }
  await renovarPaginas("real", "http://localhost:3102");
}
export async function quitarPrecios(ids: string[]) {
  const sql = testDb("real");
  try { await sql`delete from product_overrides where product_id in ${sql(ids)}`; } finally { await sql.end(); }
  await renovarPaginas("real", "http://localhost:3102");
}
/** Texto que reemplaza al botón de compra mientras los encargos están en pausa. */
export const NO_DISPONIBLE = "No disponible para comprar por ahora.";
