import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { costPurchaseItems, costPurchases, importAllocations, sales } from "@/db/schema";
import type { Actor } from "@/features/catalog/overrides";
import { CustomerInput } from "@/features/customers/service";
import { sha } from "@/features/pedidos/service";
import { SaleError } from "@/features/sales/errors";
import { SaleUsdRate } from "@/features/sales/amounts";
import { reserveImportUnits } from "./service";

/**
 * Venta de unidades que todavía no llegaron, desde «Registrar venta». Todo lo que sale en un despacho y no es de un pedido queda como stock propio (reventa), así que
 * alcanza a cualquier producto despachado, artículos internos incluidos. Lo asignado a pedidos no se ofrece, y las cartas publicadas se venden con su propia ficha. Aparta las unidades en la compra, sin tocar el stock de la tienda, y el cobro se confirma al entregar, igual que «Reservar o vender antes de que llegue».
 * La misma venta puede sumar unidades del stock (`fromStock`): esas se descuentan al anotarla y vuelven si se anula.
 */
type Source = { productId: string; itemId: number; purchaseId: string; free: number };

/** Unidades propias en camino y libres, por renglón de compra; las compras más viejas primero. */
async function incomingSources(db: Db, productIds?: string[]): Promise<Source[]> {
  const free = sql<number>`sum(${importAllocations.quantity} - coalesce((select sum(p.accepted + p.missing + p.damaged) from import_parcels p where p.allocation_id = ${importAllocations.id}), 0))::int
    - (select count(*) from single_units u where u.item_id = ${costPurchaseItems.id} and u.status in ('publicado', 'reservado'))::int`;
  const rows = await db.select({ productId: costPurchaseItems.productId, itemId: costPurchaseItems.id, purchaseId: costPurchases.id, free })
    .from(importAllocations)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
    .innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(and(eq(importAllocations.destination, "reventa"), eq(costPurchases.managedImport, true),
      sql`not exists (select 1 from admin_record_archives r where r.kind = 'purchase' and r.record_id = ${costPurchases.id} and r.archived_at is not null)`,
      productIds ? inArray(costPurchaseItems.productId, productIds) : undefined))
    .groupBy(costPurchaseItems.id, costPurchases.id)
    .orderBy(costPurchases.purchasedAt, costPurchaseItems.id);
  return rows.filter((r) => r.free > 0);
}

export async function incomingUnits(db: Db): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  for (const s of await incomingSources(db)) totals.set(s.productId, (totals.get(s.productId) ?? 0) + s.free);
  return totals;
}

const IncomingSale = z.object({
  customerId: z.string().optional(), customer: CustomerInput.optional(),
  customerContact: z.string().trim().min(2, "Ingresá el nombre o contacto del cliente.").max(150),
  items: z.array(z.object({ productId: z.string().min(1).max(120), quantity: z.number().int().min(1).max(999), /** Cuántas de esas unidades salen del stock de la tienda. */ fromStock: z.number().int().min(0).max(999).optional(), unitPriceMinor: z.number().int().positive().max(100_000_000_000) })).min(1).max(50),
  usdRate10k: SaleUsdRate.optional(),
  note: z.string().trim().max(300).nullish(),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
});

export async function sellIncoming(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = IncomingSale.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá los datos de la venta.");
  const { idempotencyKey, ...v } = parsed.data;
  if (new Set(v.items.map((i) => i.productId)).size !== v.items.length) throw new SaleError(400, "invalid_input", "Cargá una sola línea por producto.");
  // La huella sale de lo que pidió la persona: el reparto entre compras cambia después de apartar las unidades y un reintento tiene que reconocer la misma venta.
  const contentHash = sha(JSON.stringify(["en-camino", v]));
  const [previous] = await db.select({ id: sales.id, hash: sales.contentHash }).from(sales).where(eq(sales.idempotencyKey, idempotencyKey));
  if (previous) {
    if (previous.hash !== contentHash) throw new SaleError(409, "idempotency_conflict", "Ya existe otra venta con esta operación.");
    return { id: previous.id, replayed: true };
  }
  if (v.items.some((i) => (i.fromStock ?? 0) > i.quantity)) throw new SaleError(400, "invalid_input", "Revisá cuántas unidades salen de tu stock.");
  const stock = v.items.flatMap((i) => i.fromStock ? [{ productId: i.productId, quantity: i.fromStock, unitPriceMinor: i.unitPriceMinor }] : []);
  const incoming = v.items.map((i) => ({ ...i, quantity: i.quantity - (i.fromStock ?? 0) })).filter((i) => i.quantity > 0);
  if (!incoming.length) throw new SaleError(400, "invalid_input", "Todo sale de tu stock: registrala como una venta «De mi stock».");
  const sources = await incomingSources(db, incoming.map((i) => i.productId));
  const purchaseIds = new Set<string>();
  const items = incoming.flatMap((line) => {
    let left = line.quantity;
    const lines = sources.filter((s) => s.productId === line.productId).flatMap((s) => {
      const quantity = Math.min(left, s.free);
      if (!quantity) return [];
      left -= quantity;
      purchaseIds.add(s.purchaseId);
      return [{ itemId: s.itemId, quantity, unitPriceMinor: line.unitPriceMinor }];
    });
    if (left) throw new SaleError(409, "insufficient_stock", `Hay ${line.quantity - left} unidades en camino libres y querés vender ${line.quantity}.`, { productId: line.productId });
    return lines;
  });
  return reserveImportUnits(db, { customerId: v.customerId, customer: v.customer, customerContact: v.customerContact, usdRate10k: v.usdRate10k, idempotencyKey, items,
    purchaseIds: [...purchaseIds].sort(), contentHash, stock, note: v.note || (stock.length ? "Venta de mercadería en camino y de stock" : "Venta de mercadería en camino"), resaleOnly: true }, actor, now);
}
