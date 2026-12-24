import type { SaleProduct } from "@/components/admin-sale-form";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { getLowStock, isLowStock } from "@/features/admin/settings";
import { adminProducts } from "@/features/catalog/overrides";
import type { EffectiveRate } from "@/features/fx/convert";
import { loadSingleProducts } from "@/features/singles/productos";

/**
 * Lo que se puede elegir al registrar una venta, convertir una consulta o editar una reserva: catálogo sin retirados y singles sin vender.
 * Un single publicado que todavía no llegó («Próximamente») también se vende desde el panel; queda señalado con `incoming`.
 */
export async function saleProducts(db: Db, fx: EffectiveRate): Promise<SaleProduct[]> {
  const [low, singles] = await Promise.all([getLowStock(db), loadSingleProducts(db)]);
  const cards = singles.products.filter((p) => !singles.states.get(p.id)!.sale && singles.states.get(p.id)!.row.status !== "excluido");
  return (await adminProducts(db, [...catalog.products.filter((p) => !p.retired), ...cards], fx)).map(({ product: p }) => ({
    id: p.id, sku: p.sku, title: p.title, language: p.language, stock: p.stockQuantity, priceMinor: p.priceMinor,
    // Una carta es siempre una sola unidad: «stock bajo» no aporta nada.
    low: p.kind !== "single" && isLowStock(p.stockQuantity, Boolean(p.orderOnly), low.threshold),
    orderOnly: Boolean(p.orderOnly), packSize: p.packSize ?? null, incoming: singles.states.get(p.id)?.arrived === false,
  }));
}
