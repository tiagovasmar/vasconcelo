import { libraryKey,loadBoxes,suggestedBasis } from "@/features/costos/box-library";
import { basisSchema, dispatchWeights, type Suggestion, type Basis } from "@/features/costos/dispatch-basis";
import { frozenDispatchSizes, loadSizes, sizeOf } from "@/features/costos/product-size";
import { ownStockCosts } from "@/features/pedidos/stock-lines";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import {
  adminSettings, appliedCosts, costExpenseShares, costExpenses, costPurchaseItems, costPurchases, importAllocations, importParcels, importPurchaseSuggestions,
  inquiryLines, inquirySales, orderEvents, orderTracks, saleLines, sales, shipmentItems, shipments, wholesaleOrderCosts,
} from "@/db/schema";
import { isSamurai } from "@/features/costos/samurai";
import { samuraiLegs } from "@/features/costos/samurai-legs";
import { catalog } from "@/content/catalog";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived, recordArchiveFilter } from "@/features/admin/record-archives";
import { allocateProportional, divRound, expenseShares, itemBaseCostMinor } from "@/features/costos/service";
import { trackLock } from "@/features/pedidos/service";
import { transitShares } from "./tracking";
import { purchaseTitle } from "./purchase-number";
import { purchaseNames } from "./purchase-names";
import { byRecency, compatibleCandidates, effectivePurchaseDate, singleProposal, splitByRecency } from "./assignment-candidates";
import { SHIPMENT_LABEL, type ShipmentStatus } from "@/features/pedidos/etapas";
import { MIAMI_LABEL } from "./tracking";
import { SaleError } from "@/features/sales/errors";

/**
 * Asignación de unidades de compras a líneas de pedido y costo real de lo asignado.
 *
 * - Una asignación es una fila de `import_allocations` con `order_line_id` (destino «encargo»). La misma unidad no se asigna dos veces: las unidades salen
 *   del renglón de compra sin destino o de su stock propio (reventa) que todavía no se recibió, bajo los candados del despacho y de la compra.
 * - Si las unidades libres ya viajan en un despacho, se mueven dentro del mismo despacho: el tramo de reventa baja y el del pedido sube.
 * - El costo del pedido sale de lo asignado: precio de compra × cotización + su parte de los gastos de la compra + la parte del envío y de los impuestos
 *   de cada despacho por las unidades que efectivamente viajaron en él. Sin importe cargado, esa parte figura «Pendiente» (nunca cero).
 * - Un costo manual histórico del pedido sigue vigente y consultable. Mientras exista, el margen usa el manual para esa categoría y avisa; el dueño decide
 *   reconciliar (usar el de las compras). El manual no se anula: sigue en Contabilidad como egreso pagado.
 */
const conflict = (message: string, details?: unknown): never => { throw new SaleError(409, "order_rule", message, details); };
const missing = (message: string): never => { throw new SaleError(404, "not_found", message); };
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const input = schema.safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", input.error.issues[0].message);
  return input.data;
}
const key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Falta la clave de la operación.");
const title = (productId: string) => catalog.products.find((p) => p.id === productId)?.title ?? productId;
type Q = Db | Tx;
type Parcel = typeof importParcels.$inferSelect;
const pendingOf = (p: Pick<Parcel, "quantity" | "accepted" | "missing" | "damaged">) => p.quantity - p.accepted - p.missing - p.damaged;

/* ---------- Reparto del envío y de los impuestos de un despacho ---------- */

export type SplitUnit = {
  key: string; kind: "parcel" | "legacy" | "transit"; parcelId: number | null; shipmentItemId: number | null; productId: string; quantity: number;
  /** Destino del renglón de compra (en un tramo a Miami, el destino al que se atribuyen las unidades; null = stock propio sin destino). */
  allocationId: number | null; itemId: number | null;
  /** stock propio · pedido · venta · personal */
  owner: "stock" | "pedido" | "venta" | "personal"; inquiryId: string | null; saleId: string | null; purchaseId: string | null;
  freightMinor: number | null; customsMinor: number | null;
};
export type ShipmentSplit = {
  suggestion?: Suggestion; automatic?:boolean; basis?: Basis; basisVersion?: number; locked?: boolean; invalidBasis?: boolean;
  shipmentId: string; label: string; status: string; units: number; leg: string;
  freightMinor: number | null; freightUsdMinor: number | null; customsMinor: number | null;
  rows: SplitUnit[];
  /** Verificación: la suma de lo repartido es exactamente el importe cargado. */
  freightCheck: number | null; customsCheck: number | null;
};

/**
 * Reparte el envío y los impuestos de cada despacho entre TODAS las unidades de mercadería que viajan (stock propio, pedidos, ventas y uso personal),
 * en centavos exactos (mayor resto): el envío según el tamaño de cada producto y los impuestos según su valor de compra.
 */
export async function shipmentSplits(q: Q, shipmentIds?: string[]): Promise<Map<string, ShipmentSplit>> {
  const list = await q.select().from(shipments).where(shipmentIds ? inArray(shipments.id, shipmentIds.length ? shipmentIds : ["-"]) : undefined);
  const out = new Map<string, ShipmentSplit>();
  if (!list.length) return out;
  const ids = list.map((s) => s.id);
  const [parcels, legacy] = await Promise.all([
    q.select({ parcel: importParcels, allocation: importAllocations, productId: costPurchaseItems.productId, purchaseId: costPurchaseItems.purchaseId,
      inquiryId: inquiryLines.inquiryId, saleId: saleLines.saleId })
      .from(importParcels).innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
      .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
      .leftJoin(inquiryLines, eq(inquiryLines.id, importAllocations.orderLineId))
      .leftJoin(saleLines, eq(saleLines.id, importAllocations.saleLineId))
      .where(and(inArray(importParcels.shipmentId, ids), sql`${importParcels.quantity} > 0`)).orderBy(importParcels.id),
    q.select({ item: shipmentItems, line: inquiryLines }).from(shipmentItems).innerJoin(inquiryLines, eq(inquiryLines.id, shipmentItems.lineId))
      .where(inArray(shipmentItems.shipmentId, ids)).orderBy(shipmentItems.id),
  ]);
  // Tramos Japón → Miami: las unidades se cuentan por renglón de compra y se atribuyen a sus destinos (ventas y pedidos primero).
  const miamiIds = list.filter((s) => s.leg === "miami").map((s) => s.id);
  const transit = miamiIds.length ? await transitShares(q, { shipmentIds: miamiIds }) : [];
  const transitItems = transit.length ? await q.select().from(costPurchaseItems).where(inArray(costPurchaseItems.id, [...new Set(transit.map((r) => r.itemId))])) : [];
  const transitLines = transit.some((r) => r.orderLineId) ? await q.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId }).from(inquiryLines).where(inArray(inquiryLines.id, transit.flatMap((r) => r.orderLineId ? [r.orderLineId] : []))) : [];
  const transitSales = transit.some((r) => r.saleLineId) ? await q.select({ id: saleLines.id, saleId: saleLines.saleId }).from(saleLines).where(inArray(saleLines.id, transit.flatMap((r) => r.saleLineId ? [r.saleLineId] : []))) : [];
  const itemIds = [...new Set([...parcels.map(r => r.allocation.itemId), ...transit.map(r => r.itemId)])];
  const costs = itemIds.length ? await q.select({ id: costPurchaseItems.id, price: costPurchaseItems.unitPriceOriginalMinor,
    currency: costPurchases.currency, rateToArs10k: costPurchases.rateToArs10k })
    .from(costPurchaseItems).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(inArray(costPurchaseItems.id, itemIds)) : [];
  const values = new Map(costs.map(c => [c.id, c]));
  // El envío a Miami ya incluye los impuestos: sin importe cargado valen 0, no «pendiente». La excepción es una compra que sí trae impuestos en su factura:
  // ahí se espera que el dueño los confirme en el tramo (o ponga 0), para no perder ese gasto.
  const transitPurchases = [...new Set(transitItems.map((i) => i.purchaseId))];
  const taxed = new Set(transitPurchases.length ? (await q.selectDistinct({ id: costExpenses.purchaseId }).from(costExpenses)
    .where(and(inArray(costExpenses.purchaseId, transitPurchases), eq(costExpenses.kind, "impuestos"), sql`${costExpenses.amountMinor} > 0`))).map((r) => r.id) : []);
  const productIds = [...new Set([...parcels.map(r=>r.productId),...legacy.map(r=>r.line.productId),...transitItems.map(r=>r.productId)])];
  const [library,sizes, frozen, saved] = await Promise.all([loadBoxes(q,productIds),loadSizes(q), frozenDispatchSizes(q, ids),
    q.select().from(adminSettings).where(inArray(adminSettings.key,ids.map(id=>"dispatch_basis:"+id)))]);
  const settings = new Map(saved.map(x=>[x.key,x]));
  for (const s of list) {
    const rows: SplitUnit[] = [
      ...parcels.filter((r) => r.parcel.shipmentId === s.id).map((r): SplitUnit => ({
        key: `p${r.parcel.id}`, kind: "parcel", parcelId: r.parcel.id, shipmentItemId: null, productId: r.productId, quantity: r.parcel.quantity,
        allocationId: r.allocation.id, itemId: r.allocation.itemId,
        owner: r.allocation.orderLineId ? "pedido" : r.allocation.saleLineId ? "venta" : r.allocation.destination === "personal" ? "personal" : "stock",
        inquiryId: r.inquiryId, saleId: r.saleId, purchaseId: r.purchaseId, freightMinor: null, customsMinor: null,
      })),
      ...legacy.filter((r) => r.item.shipmentId === s.id).map((r): SplitUnit => ({
        key: `l${r.item.id}`, kind: "legacy", parcelId: null, shipmentItemId: r.item.id, productId: r.line.productId, quantity: r.item.quantity,
        allocationId: null, itemId: null, owner: "pedido", inquiryId: r.line.inquiryId, saleId: null, purchaseId: null, freightMinor: null, customsMinor: null,
      })),
      ...transit.filter((r) => r.shipmentId === s.id && r.units > 0).map((r): SplitUnit => {
        const item = transitItems.find((i) => i.id === r.itemId)!;
        return {
          key: `t${r.itemId}-${r.allocationId ?? "x"}`, kind: "transit", parcelId: null, shipmentItemId: null, productId: item.productId, quantity: r.units,
          allocationId: r.allocationId, itemId: r.itemId,
          owner: r.orderLineId ? "pedido" : r.saleLineId ? "venta" : r.destination === "personal" ? "personal" : "stock",
          inquiryId: r.orderLineId ? transitLines.find((l) => l.id === r.orderLineId)?.inquiryId ?? null : null,
          saleId: r.saleLineId ? transitSales.find((l) => l.id === r.saleLineId)?.saleId ?? null : null,
          purchaseId: item.purchaseId, freightMinor: null, customsMinor: null,
        };
      }),
    ];
    const customsMinor = s.customsMinor ?? (s.leg === "miami" && !rows.some((r) => r.purchaseId && taxed.has(r.purchaseId)) ? 0 : null);
    const units = rows.reduce((n, r) => n + r.quantity, 0);
    const weights = rows.map((r) => r.quantity);
    // El envío va por tamaño (cantidad × tamaño del producto); con costos cerrados se usan los tamaños de ese momento.
    const setting = settings.get("dispatch_basis:"+s.id);
    const stored = setting ? JSON.parse(setting.value) : null;
    const suggestion=suggestedBasis(rows,library,s.leg==="argentina");
    const basis = stored ? basisSchema.parse(stored) : undefined;
    const actual = basis && dispatchWeights(rows,basis);
    const volumes = actual?.volume ?? rows.map((r) => r.quantity * sizeOf(r.productId, frozen.get(s.id) ?? sizes));
    if (units > 0 && s.freightMinor !== null) allocateProportional(s.freightMinor, volumes).forEach((share, i) => { rows[i].freightMinor = share; });
    // Los despachos heredados pueden incluir líneas sin compra asociada. No mezclar pesos con cantidades.
    const bases = rows.map(row => {
      const c = row.itemId === null ? null : values.get(row.itemId);
      return c ? itemBaseCostMinor(c, c.price, row.quantity) : null;
    });
    const taxWeights = actual?.taxes ?? (bases.every((v): v is number => v !== null) && bases.some(v => v > 0) ? bases : weights);
    if (units > 0 && customsMinor !== null) allocateProportional(customsMinor, taxWeights).forEach((share, i) => { rows[i].customsMinor = share; });
    const sum = (f: (r: SplitUnit) => number | null) => rows.reduce((n, r) => n + (f(r) ?? 0), 0);
    out.set(s.id, {
      suggestion,automatic:stored?.automatic===true,basis, basisVersion: setting?.updatedAt ?? 0, locked: frozen.has(s.id), invalidBasis: !!basis && !actual,
      shipmentId: s.id, label: s.label, status: s.status, units, leg: s.leg, freightMinor: s.freightMinor, freightUsdMinor: s.freightUsdMinor, customsMinor, rows,
      freightCheck: s.freightMinor === null || !units ? null : sum((r) => r.freightMinor), customsCheck: customsMinor === null || !units ? null : sum((r) => r.customsMinor),
    });
  }
  return out;
}

/** Agrupa el reparto por producto, por pedido y por destino (stock propio, ventas, uso personal). */
export function summarizeSplit(split: ShipmentSplit, titles?: Map<string, string>) {
  type Bucket = { label: string; units: number; freight: number | null; customs: number | null };
  const add = (map: Map<string, Bucket>, k: string, label: string, r: SplitUnit) => {
    const b = map.get(k) ?? { label, units: 0, freight: split.freightMinor === null ? null : 0, customs: split.customsMinor === null ? null : 0 };
    b.units += r.quantity;
    if (b.freight !== null) b.freight += r.freightMinor ?? 0;
    if (b.customs !== null) b.customs += r.customsMinor ?? 0;
    map.set(k, b);
  };
  const byProduct = new Map<string, Bucket>();
  const byOwner = new Map<string, Bucket & { href: string | null }>();
  for (const r of split.rows) {
    add(byProduct, r.productId, titles?.get(r.productId) ?? title(r.productId), r);
    const k = r.owner === "pedido" ? `pedido:${r.inquiryId}` : r.owner === "venta" ? `venta:${r.saleId}` : r.owner;
    const label = r.owner === "pedido" ? `Pedido ${r.inquiryId}` : r.owner === "venta" ? `Venta ${r.saleId}` : r.owner === "personal" ? "Uso personal" : "Stock propio";
    add(byOwner as Map<string, Bucket>, k, label, r);
    const entry = byOwner.get(k)!;
    entry.href = r.owner === "pedido" ? `/admin/pedidos/${r.inquiryId}` : r.owner === "venta" ? `/admin/ventas/${r.saleId}` : null;
  }
  return { byProduct: [...byProduct.values()], byOwner: [...byOwner.values()].sort((a, b) => a.label.localeCompare(b.label)) };
}

/* ---------- Costo real de las unidades asignadas a un pedido ---------- */

export type LinkedCostRow = {
  allocationId: number; lineId: number; productId: string; purchaseId: string; purchaseLabel: string; purchaseNumber: number; quantity: number;
  merchMinor: number | null; freightMinor: number | null; customsMinor: number | null;
  travel: Array<{ shipmentId: string; label: string; status: string; quantity: number; freightMinor: number | null; customsMinor: number | null; miami?: boolean }>;
  unshipped: number;
  /** Compra a Samurai: envío de la factura (hasta EE. UU.) y qué envío falta cargar para completar el costo. */
  samurai: { invoiceFreightMinor: number | null; missing: "argentina" | "eeuu" | "factura" | null } | null;
};
export type LinkedCosts = {
  rows: LinkedCostRow[]; units: number; orderUnits: number;
  merchMinor: number | null; freightMinor: number | null; customsMinor: number | null;
  /** Todas las unidades del pedido (mayorista/encargo) están cubiertas por compras y cada categoría tiene importe. */
  complete: { merch: boolean; freight: boolean; customs: boolean };
};

export async function orderLinkedCosts(q: Q, inquiryIds: string[]): Promise<Map<string, LinkedCosts>> {
  const out = new Map<string, LinkedCosts>();
  if (!inquiryIds.length) return out;
  const lines = await q.select().from(inquiryLines).where(and(inArray(inquiryLines.inquiryId, inquiryIds), inArray(inquiryLines.fulfillment, ["encargo", "mayorista"])));
  const allocs = lines.length ? await q.select({ a: importAllocations, item: costPurchaseItems, p: costPurchases }).from(importAllocations)
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId)).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
    .where(and(inArray(importAllocations.orderLineId, lines.map((l) => l.id)), sql`${importAllocations.quantity} > 0`)).orderBy(importAllocations.id) : [];
  const purchaseIds = [...new Set(allocs.map((r) => r.p.id))];
  const [items, expenses, parcels] = await Promise.all([
    purchaseIds.length ? q.select().from(costPurchaseItems).where(inArray(costPurchaseItems.purchaseId, purchaseIds)).orderBy(costPurchaseItems.id) : [],
    purchaseIds.length ? q.select().from(costExpenses).where(inArray(costExpenses.purchaseId, purchaseIds)).orderBy(costExpenses.id) : [],
    allocs.length ? q.select({ parcel: importParcels, shipment: shipments }).from(importParcels).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(inArray(importParcels.allocationId, allocs.map((r) => r.a.id))) : [],
  ]);
  const sizes = await loadSizes(q);
  const shares = expenses.length ? await q.select().from(costExpenseShares).where(inArray(costExpenseShares.expenseId, expenses.map((e) => e.id))) : [];
  // Compras despachadas con importes en el despacho: el envío y la aduana salen del despacho, no de la compra (igual que al cerrar costos).
  const purchaseParcels = purchaseIds.length ? await q.selectDistinct({ purchaseId: costPurchaseItems.purchaseId, freight: shipments.freightMinor, customs: shipments.customsMinor })
    .from(importParcels).innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId)).innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId))
    .innerJoin(shipments, eq(shipments.id, importParcels.shipmentId)).where(inArray(costPurchaseItems.purchaseId, purchaseIds)) : [];
  const legShares = allocs.length ? (await transitShares(q, { itemIds: [...new Set(allocs.map((r) => r.item.id))] })).filter((r) => r.units > 0) : [];
  const splits = await shipmentSplits(q, [...new Set([...parcels.map((r) => r.shipment.id), ...legShares.map((r) => r.shipmentId)])]);
  const legRules = await samuraiLegs(q, splits.values());
  for (const inquiryId of inquiryIds) {
    const own = lines.filter((l) => l.inquiryId === inquiryId);
    const rows: LinkedCostRow[] = [];
    for (const { a, item, p } of allocs.filter((r) => own.some((l) => l.id === r.a.orderLineId))) {
      const purchaseItems = items.filter((i) => i.purchaseId === p.id);
      const base = purchaseItems.map((i) => itemBaseCostMinor(p, i.unitPriceOriginalMinor, i.quantity));
      const k = purchaseItems.findIndex((i) => i.id === item.id);
      const dispatchedCosts = purchaseParcels.some((x) => x.purchaseId === p.id && (x.freight !== null || x.customs !== null));
      const samurai = isSamurai(p.supplier);
      let merch: number | null = base[k];
      let extraFreight: number | null = 0;
      let extraCustoms: number | null = 0;
      for (const e of expenses.filter((x) => x.purchaseId === p.id)) {
        const saved = shares.filter((s) => s.expenseId === e.id);
        const share = e.amountMinor === null ? null : saved.length ? saved.find((s) => s.itemId === item.id)?.shareMinor ?? 0 : expenseShares(purchaseItems, base, e, sizes)[k];
        if (e.kind === "envio" || e.kind === "impuestos") {
          if (dispatchedCosts && !samurai) continue;
          if (e.kind === "envio") extraFreight = extraFreight === null || share === null ? null : extraFreight + share;
          else extraCustoms = extraCustoms === null || share === null ? null : extraCustoms + share;
          continue;
        }
        merch = merch === null || share === null ? null : merch + share;
      }
      const part = (minor: number | null) => minor === null ? null : divRound(BigInt(minor) * BigInt(a.quantity), BigInt(item.quantity));
      const travel: LinkedCostRow["travel"] = parcels.filter((r) => r.parcel.allocationId === a.id && r.parcel.quantity > 0).map(({ parcel, shipment }) => {
        const unit = splits.get(shipment.id)?.rows.find((r) => r.parcelId === parcel.id);
        return { shipmentId: shipment.id, label: shipment.label, status: shipment.status, quantity: parcel.quantity, freightMinor: unit?.freightMinor ?? null, customsMinor: unit?.customsMinor ?? null };
      });
      const unshipped = a.quantity - travel.reduce((n, t) => n + t.quantity, 0);
      // Tramo Japón → Miami de estas unidades: suma su parte del envío y de los impuestos de ese tramo.
      for (const r of legShares.filter((x) => x.allocationId === a.id)) {
        const unit = splits.get(r.shipmentId)?.rows.find((x) => x.kind === "transit" && x.allocationId === a.id && x.itemId === item.id);
        travel.unshift({ shipmentId: r.shipmentId, label: `${r.label} (a Miami)`, status: r.status, quantity: r.units, miami: true, freightMinor: unit?.freightMinor ?? null, customsMinor: unit?.customsMinor ?? null });
      }
      const sumTravel = (f: (t: (typeof travel)[number]) => number | null) => travel.some((t) => f(t) === null) ? null : travel.reduce((n, t) => n + f(t)!, 0);
      // Sin despacho con importes, el envío y la aduana pueden venir de la compra; si no hay ninguno, quedan pendientes.
      let freight = dispatchedCosts ? (unshipped > 0 ? null : sumTravel((t) => t.freightMinor)) : expenses.some((e) => e.purchaseId === p.id && e.kind === "envio") ? part(extraFreight) : null;
      let customs = dispatchedCosts ? (unshipped > 0 ? null : sumTravel((t) => t.customsMinor)) : expenses.some((e) => e.purchaseId === p.id && e.kind === "impuestos") ? part(extraCustoms) : null;
      let samuraiInfo: LinkedCostRow["samurai"] = null;
      if (samurai) {
        // Samurai: lo de la factura llega hasta EE. UU. y se suma al envío a Argentina; sin ese envío, queda pendiente. No hay impuestos aparte.
        const has = (kind: string) => expenses.some((e) => e.purchaseId === p.id && e.kind === kind);
        const known = (list: typeof travel, f: "freightMinor" | "customsMinor") => list.reduce((n, t) => n + (t[f] ?? 0), 0), qty = (list: typeof travel) => list.reduce((n, t) => n + t.quantity, 0);
        // Sin envío en la factura y en otra moneda, el tramo a Miami es el envío a EE. UU., no el envío por kilo a Argentina.
        const legIsUs = !has("envio") && p.currency !== "USD";
        const own = travel.filter((t) => !t.miami), miami = travel.filter((t) => t.miami);
        const counted = miami.filter((t) => t.freightMinor !== null && (legIsUs || legRules.kilo.has(t.shipmentId)));
        const missing = extraFreight === null ? "factura" : legIsUs && qty(counted) < a.quantity ? "eeuu"
          : unshipped + qty(own.filter((t) => t.freightMinor === null)) - (legIsUs ? 0 : qty(counted)) > 0 ? "argentina" : null;
        freight = missing ? null : part(extraFreight)! + known(counted, "freightMinor") + known(own, "freightMinor");
        customs = extraCustoms === null ? null : (has("impuestos") ? part(extraCustoms)! : known(miami, "customsMinor")) + known(own, "customsMinor");
        samuraiInfo = { invoiceFreightMinor: part(extraFreight), missing };
      }
      rows.push({ allocationId: a.id, lineId: a.orderLineId!, productId: item.productId, purchaseId: p.id, purchaseLabel: purchaseTitle(p), purchaseNumber: p.number,
        quantity: a.quantity, merchMinor: part(merch), freightMinor: freight, customsMinor: customs, travel, unshipped, samurai: samuraiInfo });
    }
    const units = rows.reduce((n, r) => n + r.quantity, 0);
    const orderUnits = own.reduce((n, l) => n + l.quantity, 0);
    const total = (f: (r: LinkedCostRow) => number | null) => rows.length && rows.every((r) => f(r) !== null) ? rows.reduce((n, r) => n + f(r)!, 0) : null;
    const merchMinor = total((r) => r.merchMinor);
    const freightMinor = total((r) => r.freightMinor);
    const customsMinor = total((r) => r.customsMinor);
    const covered = orderUnits > 0 && units >= orderUnits;
    out.set(inquiryId, { rows, units, orderUnits, merchMinor, freightMinor, customsMinor,
      complete: { merch: covered && merchMinor !== null, freight: covered && freightMinor !== null, customs: covered && customsMinor !== null } });
  }
  return out;
}

/* ---------- Costos efectivos del pedido mayorista (manual + compras) ---------- */

type WholesaleCost = typeof wholesaleOrderCosts.$inferSelect;
const CATEGORY = { merch: "mercaderia", freight: "envio", customs: "aduana" } as const;
const reconcileKey = (inquiryId: string) => `wholesale_cost_reconciled:${inquiryId}`;

export async function reconciledCategories(q: Q, inquiryIds: string[]): Promise<Map<string, string[]>> {
  if (!inquiryIds.length) return new Map();
  const rows = await q.select().from(adminSettings).where(inArray(adminSettings.key, inquiryIds.map(reconcileKey)));
  return new Map(rows.map((r) => [r.key.slice("wholesale_cost_reconciled:".length), (JSON.parse(r.value) as { categories: string[] }).categories]));
}

/**
 * Combina los costos manuales del pedido con el costo real de las compras asignadas, sin sumar dos veces la misma categoría:
 * - sin costo manual activo de la categoría → se usa el de las compras (si está completo);
 * - con costo manual activo y sin reconciliar → se usa el manual y `conflicts` avisa;
 * - reconciliada → se usa el de las compras y el manual queda solo como registro (sigue en Contabilidad).
 */
export function effectiveWholesaleCosts(manual: readonly WholesaleCost[], linked: LinkedCosts | undefined, reconciled: string[], inquiryId: string, now = Date.now()) {
  const active = manual.filter((c) => c.voidedAt === null);
  const virtual: WholesaleCost[] = [];
  const conflicts: string[] = [];
  const replaced = new Set<string>();
  if (linked && linked.rows.length) {
    for (const [k, category] of Object.entries(CATEGORY) as Array<[keyof typeof CATEGORY, string]>) {
      const amount = k === "merch" ? linked.merchMinor : k === "freight" ? linked.freightMinor : linked.customsMinor;
      if (!linked.complete[k] || amount === null) continue;
      const hasManual = active.some((c) => c.category === category);
      // Samurai no tiene impuestos aparte: ese $0 no reemplaza ni contradice una aduana cargada a mano.
      if (hasManual && k === "customs" && amount === 0 && linked.rows.every((r) => r.samurai)) continue;
      if (hasManual && !reconciled.includes(category)) { conflicts.push(category); continue; }
      if (hasManual) replaced.add(category);
      virtual.push({ id: `compras:${inquiryId}:${category}`, inquiryId, category, currency: "ARS", amountMinor: amount, arsMinor: amount, exchangeRateMinor: null, paidAt: now,
        note: "Costo real de las compras asignadas", createdAt: now, createdByEmail: "compras-vinculadas", voidedAt: null, voidReason: null, voidedByEmail: null });
    }
  }
  const costs = [...manual.filter((c) => !(c.voidedAt === null && replaced.has(c.category))), ...virtual];
  return { costs, virtual, conflicts, replaced: [...replaced] };
}

/** Costos que usa el margen de varios pedidos mayoristas (para el informe de ganancia). */
export async function effectiveCostsFor(q: Q, manual: readonly WholesaleCost[], inquiryIds: string[]) {
  const [linked, reconciled, ownStock] = await Promise.all([orderLinkedCosts(q, inquiryIds), reconciledCategories(q, inquiryIds), ownStockCosts(q, inquiryIds)]);
  const out: WholesaleCost[] = [];
  for (const id of inquiryIds) out.push(...effectiveWholesaleCosts(manual.filter((c) => c.inquiryId === id), linked.get(id), reconciled.get(id) ?? [], id).costs, ...(ownStock.get(id) ?? []));
  return out;
}

export async function reconcileWholesaleCosts(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const v = parse(z.object({ categories: z.array(z.enum(["mercaderia", "envio", "aduana"])).min(1).max(3) }), body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (track?.kind !== "mayorista") return missing("Pedido mayorista no encontrado.");
    const current = (await reconciledCategories(tx, [inquiryId])).get(inquiryId) ?? [];
    const next = [...new Set([...current, ...v.categories])].sort();
    if (next.length === current.length) return { changed: false };
    const value = JSON.stringify({ categories: next });
    await tx.insert(adminSettings).values({ key: reconcileKey(inquiryId), value, updatedAt: now, updatedByEmail: actor.email })
      .onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: now, updatedByEmail: actor.email } });
    await tx.insert(orderEvents).values({ inquiryId, kind: "note", internalText: `Costos reconciliados con las compras asignadas: ${v.categories.join(", ")}. Los costos manuales siguen registrados y dejan de sumarse al margen.`, occurredAt: now, createdAt: now, actorEmail: actor.email });
    return { changed: true };
  });
}

/* ---------- Asignar y quitar unidades ---------- */

export async function lockPurchaseFor(tx: Tx, itemId: number) {
  const [first] = await tx.select({ purchaseId: costPurchaseItems.purchaseId }).from(costPurchaseItems).where(eq(costPurchaseItems.id, itemId));
  if (!first) return missing("El renglón de compra no existe.");
  // Orden de candados del sistema: despachos → compra → compromisos → pedido.
  const shipmentRows = await tx.selectDistinct({ id: importParcels.shipmentId }).from(importParcels).innerJoin(importAllocations, eq(importAllocations.id, importParcels.allocationId))
    .innerJoin(costPurchaseItems, eq(costPurchaseItems.id, importAllocations.itemId)).where(eq(costPurchaseItems.purchaseId, first.purchaseId)).orderBy(importParcels.shipmentId);
  for (const s of shipmentRows) await lockKey(tx, `shipment:${s.id}`);
  await lockKey(tx, `cost-purchase:${first.purchaseId}`);
  const [p] = await tx.select().from(costPurchases).where(eq(costPurchases.id, first.purchaseId));
  const [item] = await tx.select().from(costPurchaseItems).where(eq(costPurchaseItems.id, itemId));
  if (!p || !item) return missing("La compra cambió. Actualizá la página.");
  if (!p.managedImport) return conflict("Elegí una compra de importación.");
  if (await isRecordArchived(tx, "purchase", p.id)) return conflict("La compra está eliminada o archivada. Restaurala antes de asignar sus unidades.");
  await lockKey(tx, "import-commitments");
  return { p, item };
}

/** Unidades de la línea ya cubiertas: asignaciones de compras + envíos anteriores por pedido + ventas vigentes vinculadas del mismo producto. */
async function lineCovered(tx: Q, line: typeof inquiryLines.$inferSelect, exceptAllocation?: number) {
  const [allocated] = await tx.select({ n: sql<number>`coalesce(sum(${importAllocations.quantity}),0)::int` }).from(importAllocations)
    .where(and(eq(importAllocations.orderLineId, line.id), exceptAllocation ? sql`${importAllocations.id} <> ${exceptAllocation}` : undefined));
  const [legacy] = await tx.select({ n: sql<number>`coalesce(sum(${shipmentItems.quantity}),0)::int` }).from(shipmentItems).where(eq(shipmentItems.lineId, line.id));
  const [sold] = await tx.select({ n: sql<number>`coalesce(sum(${saleLines.quantity}),0)::int` }).from(inquirySales).innerJoin(sales, eq(sales.id, inquirySales.saleId))
    .innerJoin(saleLines, eq(saleLines.saleId, sales.id))
    .where(and(eq(inquirySales.inquiryId, line.inquiryId), eq(inquirySales.active, true), sql`${sales.status} <> 'anulada'`, eq(saleLines.productId, line.productId)));
  return allocated.n + legacy.n + sold.n;
}

const AssignSchema = z.object({
  inquiryId: z.string().trim().min(1).max(80),
  orderLineId: z.number().int().positive(),
  itemId: z.number({ error: "Elegí la compra y el renglón." }).int().positive(),
  quantity: z.number({ error: "Escribí cuántas unidades." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(100_000),
  idempotencyKey: key,
});

/**
 * Asigna unidades de un renglón de compra a una línea de pedido. Toma primero las unidades sin destino, después el stock propio sin despachar y, por último,
 * el stock propio que viaja sin recibir (moviéndolo dentro del mismo despacho). Repetir la misma operación no asigna dos veces.
 */
export async function assignPurchaseUnits(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const v = parse(AssignSchema, body);
  const opKey = `assign:${v.idempotencyKey}`;
  return db.transaction(async (tx) => {
    await lockKey(tx, opKey);
    const [done] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, opKey));
    if (done) return { replayed: true, quantity: v.quantity };
    const { p, item } = await lockPurchaseFor(tx, v.itemId);
    // Con el pedido tomado: su cantidad pudo cambiar al corregirlo o cubrirlo con stock.
    await trackLock(tx, v.inquiryId);
    const [line] = await tx.select().from(inquiryLines).where(eq(inquiryLines.id, v.orderLineId));
    if (!line || line.inquiryId !== v.inquiryId) return missing("La línea no pertenece a este pedido.");
    if (line.productId !== item.productId) return conflict(`El renglón de compra es de «${title(item.productId)}» y la línea del pedido es de «${line.title}». Elegí el mismo producto.`);
    if (!["encargo", "mayorista"].includes(line.fulfillment)) return conflict("Solo se asignan compras a artículos por encargo o mayoristas.");
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, line.inquiryId));
    if (!track || track.cancelledAt) return conflict("El pedido está cancelado o no tiene seguimiento.");
    const room = line.quantity - await lineCovered(tx, line);
    if (v.quantity > room) return conflict(room <= 0 ? `«${line.title}» ya tiene todas sus unidades asignadas.` : `A «${line.title}» le faltan ${room} unidades: no podés asignarle ${v.quantity}.`);

    const allocations = await tx.select().from(importAllocations).where(eq(importAllocations.itemId, item.id)).orderBy(importAllocations.id);
    const parcels = allocations.length ? await tx.select({ parcel: importParcels, shipment: shipments }).from(importParcels).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(inArray(importParcels.allocationId, allocations.map((a) => a.id))).orderBy(importParcels.id) : [];
    const shippedBy = (id: number) => parcels.filter((r) => r.parcel.allocationId === id).reduce((n, r) => n + r.parcel.quantity, 0);
    const unassigned = p.status === "borrador" ? item.quantity - allocations.reduce((n, a) => n + a.quantity, 0) : 0;
    const free = allocations.filter((a) => a.destination === "reventa" && a.visibility !== "preventa");
    const freeUnshipped = free.reduce((n, a) => n + Math.max(0, a.quantity - shippedBy(a.id)), 0);
    const travelling = parcels.filter((r) => free.some((a) => a.id === r.parcel.allocationId) && pendingOf(r.parcel) > 0);
    const freeTravelling = travelling.reduce((n, r) => n + pendingOf(r.parcel), 0);
    const available = unassigned + freeUnshipped + freeTravelling;
    if (v.quantity > available) {
      return conflict(`De «${title(item.productId)}» en ${p.reference ?? p.id} hay ${available} unidades libres para asignar (las demás ya están asignadas, recibidas en stock o en preventa).`);
    }
    let target = allocations.find((a) => a.destination === "encargo" && a.orderLineId === line.id);
    const grow = async (n: number) => {
      if (target) {
        await tx.update(importAllocations).set({ quantity: target.quantity + n }).where(eq(importAllocations.id, target.id));
        target = { ...target, quantity: target.quantity + n };
      } else {
        const [created] = await tx.insert(importAllocations).values({ itemId: item.id, destination: "encargo", quantity: n, orderLineId: line.id }).returning();
        target = created;
      }
    };
    let remaining = v.quantity;
    // 1) Unidades sin destino.
    const fromUnassigned = Math.min(remaining, unassigned);
    if (fromUnassigned) { await grow(fromUnassigned); remaining -= fromUnassigned; }
    // 2) Stock propio sin despachar.
    for (const a of free) {
      if (!remaining) break;
      const take = Math.min(remaining, a.quantity - shippedBy(a.id));
      if (take <= 0) continue;
      const left = a.quantity - take;
      if (left === 0 && !parcels.some((r) => r.parcel.allocationId === a.id)) await tx.delete(importAllocations).where(eq(importAllocations.id, a.id));
      else await tx.update(importAllocations).set({ quantity: left }).where(eq(importAllocations.id, a.id));
      a.quantity = left;
      await grow(take);
      remaining -= take;
    }
    // 3) Stock propio que viaja y todavía no se revisó: se mueve dentro del mismo despacho.
    for (const r of travelling) {
      if (!remaining) break;
      const take = Math.min(remaining, pendingOf(r.parcel));
      if (take <= 0) continue;
      const source = free.find((a) => a.id === r.parcel.allocationId)!;
      await tx.update(importParcels).set({ quantity: r.parcel.quantity - take, revision: r.parcel.revision + 1 }).where(eq(importParcels.id, r.parcel.id));
      await tx.update(importAllocations).set({ quantity: source.quantity - take }).where(eq(importAllocations.id, source.id));
      source.quantity -= take;
      await grow(take);
      await tx.insert(importParcels).values({ allocationId: target!.id, shipmentId: r.shipment.id, quantity: take })
        .onConflictDoUpdate({ target: [importParcels.shipmentId, importParcels.allocationId], set: { quantity: sql`${importParcels.quantity} + excluded.quantity` } });
      remaining -= take;
    }
    // La sugerencia de la lista para este renglón y esta línea se descuenta: lo asignado ya no queda «en compra sin asignar».
    const [suggestion] = await tx.select().from(importPurchaseSuggestions)
      .where(and(eq(importPurchaseSuggestions.itemId, item.id), eq(importPurchaseSuggestions.orderLineId, line.id), eq(importPurchaseSuggestions.status, "pendiente")));
    if (suggestion) {
      const left = suggestion.quantity - v.quantity;
      await tx.update(importPurchaseSuggestions).set(left > 0 ? { quantity: left } : { status: "aplicada", resolvedAt: now }).where(eq(importPurchaseSuggestions.id, suggestion.id));
    }
    await tx.insert(orderEvents).values({ inquiryId: line.inquiryId, kind: "note", internalText: `Asignadas ${v.quantity} × ${line.title} de la compra ${p.id}${p.reference ? ` (${p.reference})` : ""}.`, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey });
    return { replayed: false, quantity: v.quantity, allocationId: target!.id };
  });
}

const UnassignSchema = z.object({ allocationId: z.number().int().positive(), quantity: z.number().int().min(1).max(100_000), idempotencyKey: key });

/** Devuelve unidades asignadas a un pedido al stock propio de la compra (o sin destino si la compra está abierta). Lo ya recibido o revisado no se mueve. */
export async function unassignPurchaseUnits(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const v = parse(UnassignSchema, body);
  const opKey = `unassign:${v.idempotencyKey}`;
  return db.transaction(async (tx) => {
    await lockKey(tx, opKey);
    const [done] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, opKey));
    if (done) return { replayed: true };
    const [first] = await tx.select().from(importAllocations).where(eq(importAllocations.id, v.allocationId));
    if (!first || !first.orderLineId) return missing("La asignación no existe.");
    const { p } = await lockPurchaseFor(tx, first.itemId);
    const [a] = await tx.select().from(importAllocations).where(eq(importAllocations.id, v.allocationId));
    if (!a || !a.orderLineId) return missing("La asignación cambió. Actualizá la página.");
    const [line] = await tx.select().from(inquiryLines).where(eq(inquiryLines.id, a.orderLineId));
    await trackLock(tx, line.inquiryId);
    const parcels = await tx.select({ parcel: importParcels, shipment: shipments }).from(importParcels).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(eq(importParcels.allocationId, a.id)).orderBy(importParcels.id);
    const unshipped = a.quantity - parcels.reduce((n, r) => n + r.parcel.quantity, 0);
    const movable = unshipped + parcels.reduce((n, r) => n + pendingOf(r.parcel), 0);
    if (v.quantity > movable) return conflict(`Se pueden quitar hasta ${movable} unidades: las demás ya se recibieron o revisaron para este pedido.`);
    const free = async () => {
      const [existing] = await tx.select().from(importAllocations).where(and(eq(importAllocations.itemId, a.itemId), eq(importAllocations.destination, "reventa"), eq(importAllocations.visibility, "privado"))).orderBy(importAllocations.id).limit(1);
      if (existing) return existing;
      const [created] = await tx.insert(importAllocations).values({ itemId: a.itemId, destination: "reventa", quantity: 0, visibility: "privado" }).returning();
      return created;
    };
    let remaining = v.quantity;
    let current = a.quantity;
    const fromUnshipped = Math.min(remaining, unshipped);
    if (fromUnshipped) {
      if (p.status !== "borrador") {
        const r = await free();
        await tx.update(importAllocations).set({ quantity: r.quantity + fromUnshipped }).where(eq(importAllocations.id, r.id));
      }
      current -= fromUnshipped;
      remaining -= fromUnshipped;
    }
    for (const r of parcels) {
      if (!remaining) break;
      const take = Math.min(remaining, pendingOf(r.parcel));
      if (take <= 0) continue;
      const target = await free();
      await tx.update(importAllocations).set({ quantity: target.quantity + take }).where(eq(importAllocations.id, target.id));
      await tx.insert(importParcels).values({ allocationId: target.id, shipmentId: r.shipment.id, quantity: take })
        .onConflictDoUpdate({ target: [importParcels.shipmentId, importParcels.allocationId], set: { quantity: sql`${importParcels.quantity} + excluded.quantity` } });
      if (r.parcel.quantity - take === 0 && r.parcel.accepted + r.parcel.missing + r.parcel.damaged === 0) await tx.delete(importParcels).where(eq(importParcels.id, r.parcel.id));
      else await tx.update(importParcels).set({ quantity: r.parcel.quantity - take, revision: r.parcel.revision + 1 }).where(eq(importParcels.id, r.parcel.id));
      current -= take;
      remaining -= take;
    }
    const stillShipped = await tx.select({ id: importParcels.id }).from(importParcels).where(eq(importParcels.allocationId, a.id)).limit(1);
    if (current === 0 && !stillShipped.length) await tx.delete(importAllocations).where(eq(importAllocations.id, a.id));
    else await tx.update(importAllocations).set({ quantity: current }).where(eq(importAllocations.id, a.id));
    await tx.insert(orderEvents).values({ inquiryId: line.inquiryId, kind: "note", internalText: `Se quitaron ${v.quantity} × ${line.title} asignadas de la compra ${p.id}. Vuelven a la compra.`, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey });
    return { replayed: false };
  });
}

export async function dismissSuggestion(db: Db, body: unknown, now = Date.now()) {
  const v = parse(z.object({ suggestionId: z.number().int().positive() }), body);
  const [row] = await db.update(importPurchaseSuggestions).set({ status: "descartada", resolvedAt: now })
    .where(and(eq(importPurchaseSuggestions.id, v.suggestionId), eq(importPurchaseSuggestions.status, "pendiente"))).returning({ id: importPurchaseSuggestions.id });
  return { changed: Boolean(row) };
}

/* ---------- Vista del pedido ---------- */

/** Lo que necesita el pedido para asignar: por línea, asignaciones con su compra y costo, sugerencias de la lista y renglones de compra con unidades libres. */
export async function orderAssignmentView(db: Db, inquiryId: string, now = Date.now()) {
  const lines = await db.select().from(inquiryLines).where(and(eq(inquiryLines.inquiryId, inquiryId), inArray(inquiryLines.fulfillment, ["encargo", "mayorista"]))).orderBy(inquiryLines.id);
  if (!lines.length) return null;
  const productIds = [...new Set(lines.map((l) => l.productId))];
  const [linked, suggestions, candidateItems, manualApplied] = await Promise.all([
    orderLinkedCosts(db, [inquiryId]),
    db.select({ s: importPurchaseSuggestions, p: costPurchases }).from(importPurchaseSuggestions).innerJoin(costPurchases, eq(costPurchases.id, importPurchaseSuggestions.purchaseId))
      .where(and(inArray(importPurchaseSuggestions.orderLineId, lines.map((l) => l.id)), eq(importPurchaseSuggestions.status, "pendiente"), recordArchiveFilter("purchase", sql`${costPurchases.id}`))),
    db.select({ item: costPurchaseItems, p: costPurchases }).from(costPurchaseItems).innerJoin(costPurchases, eq(costPurchases.id, costPurchaseItems.purchaseId))
      .where(and(inArray(costPurchaseItems.productId, productIds), eq(costPurchases.managedImport, true), recordArchiveFilter("purchase", sql`${costPurchases.id}`)))
      .orderBy(costPurchases.purchasedAt, costPurchaseItems.id),
    db.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, "order_line"), inArray(appliedCosts.refId, lines.map((l) => l.id)), eq(appliedCosts.basis, "manual"))),
  ]);
  const itemIds = candidateItems.map((r) => r.item.id);
  const allocs = itemIds.length ? await db.select().from(importAllocations).where(inArray(importAllocations.itemId, itemIds)) : [];
  const [parcels, names] = await Promise.all([
    allocs.length ? db.select({ parcel: importParcels, shipment: { id: shipments.id, label: shipments.label, status: shipments.status, leg: shipments.leg } })
      .from(importParcels).innerJoin(shipments, eq(shipments.id, importParcels.shipmentId))
      .where(inArray(importParcels.allocationId, allocs.map((a) => a.id))) : [],
    purchaseNames(db, [...new Set(candidateItems.map((r) => r.p.id))]),
  ]);
  const candidates = candidateItems.map(({ item, p }) => {
    const own = allocs.filter((a) => a.itemId === item.id);
    const ownParcels = parcels.filter((x) => own.some((a) => a.id === x.parcel.allocationId));
    const shipped = (id: number) => ownParcels.filter((x) => x.parcel.allocationId === id).reduce((n, x) => n + x.parcel.quantity, 0);
    const unassigned = p.status === "borrador" ? item.quantity - own.reduce((n, a) => n + a.quantity, 0) : 0;
    const free = own.filter((a) => a.destination === "reventa" && a.visibility !== "preventa");
    const freeUnits = unassigned + free.reduce((n, a) => n + Math.max(0, a.quantity - shipped(a.id)), 0)
      + ownParcels.filter((x) => free.some((a) => a.id === x.parcel.allocationId)).reduce((n, x) => n + pendingOf(x.parcel), 0);
    const shipmentsOf = [...new Map(ownParcels.filter((x) => x.parcel.quantity > 0).map((x) => [x.shipment.id, x.shipment])).values()];
    return {
      itemId: item.id, productId: item.productId, purchaseId: p.id, label: `${purchaseTitle(p)} · ${p.id}`, number: p.number, quantity: item.quantity, free: freeUnits,
      supplier: p.supplier, reference: p.reference, name: names.get(p.id) ?? null, effectiveAt: effectivePurchaseDate(p),
      currency: p.currency, unitPriceOriginalMinor: item.unitPriceOriginalMinor, finalUnitCostMinor: item.finalUnitCostMinor,
      /** Unidades del renglón ya asignadas a pedidos o ventas (de cualquier cliente). */
      assigned: own.filter((a) => a.orderLineId !== null || a.saleLineId !== null).reduce((n, a) => n + a.quantity, 0),
      assignedByLine: Object.fromEntries(own.filter((a) => a.orderLineId !== null).map((a) => [a.orderLineId!, a.quantity])) as Record<number, number>,
      shipping: shipmentsOf.length
        ? shipmentsOf.map((s) => `${s.label} · ${(s.leg === "miami" ? MIAMI_LABEL[s.status] : SHIPMENT_LABEL[s.status as ShipmentStatus]) ?? s.status}`).join(" / ")
        : "Sin despachar",
      image: catalog.products.find((x) => x.id === item.productId)?.images[0]?.src ?? null,
    };
  });
  const costs = linked.get(inquiryId)!;
  const covered = new Map<number, number>();
  for (const l of lines) covered.set(l.id, await lineCovered(db, l));
  return {
    costs,
    now,
    lines: lines.map((l) => {
      const own = compatibleCandidates(candidates, l.productId);
      const room = l.quantity - (covered.get(l.id) ?? 0);
      const view = splitByRecency(own, now);
      return {
        lineId: l.id, productId: l.productId, title: l.title, sku: l.sku, quantity: l.quantity, covered: covered.get(l.id) ?? 0,
        allocations: costs.rows.filter((r) => r.lineId === l.id),
        suggestions: suggestions.filter((x) => x.s.orderLineId === l.id).map((x) => ({ id: x.s.id, itemId: x.s.itemId, purchaseId: x.p.id, purchaseLabel: purchaseTitle(x.p), quantity: x.s.quantity })),
        /** Todas las compras compatibles con unidades libres, de la más reciente a la más antigua (el buscador recorre todas). */
        candidates: own.filter((c) => c.free > 0).sort(byRecency).map((c) => ({ ...c, assignedHere: c.assignedByLine[l.id] ?? 0 })),
        recentIds: view.recent.map((c) => c.itemId),
        olderCount: view.olderCount,
        fallback: view.fallback,
        proposal: singleProposal(own, room),
        manualCost: manualApplied.find((c) => c.refId === l.id)?.unitCostMinor ?? null,
      };
    }),
  };
}

export async function saveDispatchBasis(db: Db, body: unknown, email: string) {
  const parsed = z.object({shipmentId:z.string().min(1), version:z.number().int().nonnegative(), remember:z.boolean().optional(),basis:basisSchema}).safeParse(body);
  if (!parsed.success) throw new SaleError(400,"invalid_input","Revisá las medidas y los valores declarados.");
  const {shipmentId,version,basis} = parsed.data;
  return db.transaction(async tx=>{
    await lockKey(tx,"shipment:"+shipmentId);
    await lockKey(tx,"setting:dispatch_sizes:"+shipmentId);
    const split = (await shipmentSplits(tx,[shipmentId])).get(shipmentId);
    if (!split || split.locked || version!==split.basisVersion) throw new SaleError(409,"stale","El despacho cambió o tiene costos cerrados. Recargá la página.");
    if (!dispatchWeights(split.rows,basis)) throw new SaleError(400,"invalid_input","Revisá las cantidades, las medidas y el total declarado.");
    if(parsed.data.remember){
      for(const item of [...basis.items].sort((a,b)=>a.productId.localeCompare(b.productId))){
        if(!item.dims) continue;
        const original=split.suggestion?.items.find(i=>i.productId===item.productId);
        if(original?.dims?.every((v,index)=>v===item.dims![index])) continue;
        const values={value:JSON.stringify(item.dims),updatedAt:Date.now(),updatedByEmail:email};
        await tx.insert(adminSettings).values({key:libraryKey(item.productId),...values}).onConflictDoUpdate({target:adminSettings.key,set:values});
      }
    }
    const values = {value:JSON.stringify(basis),updatedAt:Math.max(Date.now(),version+1),updatedByEmail:email};
    await tx.insert(adminSettings).values({key:"dispatch_basis:"+shipmentId,...values}).onConflictDoUpdate({target:adminSettings.key,set:values});
    return {ok:true,version:values.updatedAt};
  });
}

// Al armar un despacho guardamos una copia, de modo que corregir la biblioteca
// en otro despacho nunca altere el costo de éste.
export async function defaultDispatchBasis(tx:Tx,id:string,email:string,now:number){
  await lockKey(tx,"setting:dispatch_sizes:"+id);
  const split=(await shipmentSplits(tx,[id])).get(id);
  if(!split?.suggestion||split.locked||(split.basis&&!split.automatic)||!split.units)return;
  const {items,total}=split.suggestion;
  const measured=items.every(i=>i.dims);
  const key="dispatch_basis:"+id;
  if(!measured&&!total){
    if(split.automatic) await tx.delete(adminSettings).where(eq(adminSettings.key,key));
    return;
  }
  const value=JSON.stringify({automatic:true,total,items:items.map(i=>({productId:i.productId,units:i.units,dims:measured?i.dims:null,declared:total?i.declared:null}))});
  const values={value,updatedAt:Math.max(now,(split.basisVersion??0)+1),updatedByEmail:email};
  await tx.insert(adminSettings).values({key,...values}).onConflictDoUpdate({target:adminSettings.key,set:values});
}
