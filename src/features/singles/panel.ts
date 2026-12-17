import "server-only";
import { desc, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { costPurchases, singleUnits } from "@/db/schema";
import { currentRate } from "@/features/fx/service";
import { registerSale, SALE_PAYMENT_IDS } from "@/features/sales/service";
import type { Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";
import { DISPLAY_LABEL, certKey, gradeLabelText, margin, suggestedPrice, verificationLink, type DisplayStatus } from "./modelo";
import { loadSingleStates, type SingleState } from "./estado";
import { cardDataOf, titleOf } from "./productos";
import { singleCosts, settleSingleSaleCosts, type SingleCost } from "./costos";
import { readiness } from "./revision";
import { recognizerStatus } from "./ia";

/** Fila de la planilla del panel (SOLO administrador: lleva costo, margen y compra). */
export type SingleSheetRow = {
  id: string; productId: string; slug: string; title: string; gradeText: string | null; certNumber: string | null; grader: string | null;
  display: DisplayStatus; displayLabel: string; thumb: string | null; photoIsReference: boolean;
  priceUsdMinor: number | null; suggestedPriceUsdMinor: number | null; cost: SingleCost; profitUsdMinor: number | null; marginPct: number | null;
  errors: string[]; warnings: string[]; ready: boolean; aiStatus: string;
  purchase: { id: string; number: number } | null; unitIndex: number | null; reservedFor: string | null; createdAt: number;
};

export type SinglesView = "todos" | "por_publicar" | "publicados" | "proximamente" | "reservados" | "vendidos" | "excluidos";
export const VIEW_LABEL: Record<SinglesView, string> = {
  todos: "Todos", por_publicar: "Por publicar", publicados: "Publicados", proximamente: "Próximamente", reservados: "Reservados", vendidos: "Vendidos", excluidos: "Excluidos",
};
const VIEW_STATUS: Record<SinglesView, DisplayStatus[] | null> = {
  todos: null, por_publicar: ["borrador"], publicados: ["publicado"], proximamente: ["proximamente"], reservados: ["reservado"], vendidos: ["vendido"], excluidos: ["excluido"],
};

export async function singlesSheet(db: Db, opts: { view?: SinglesView; purchaseId?: string; ids?: string[] } = {}) {
  await settleSingleSaleCosts(db).catch(() => 0);
  const fx = await currentRate(db);
  const all = await loadSingleStates(db, opts.ids ? { ids: opts.ids } : opts.purchaseId ? { purchaseId: opts.purchaseId } : {});
  const costs = await singleCosts(db, all, fx.rate10k);
  // Certificaciones repetidas (misma empresa y número) en TODA la base, para avisar.
  const certs = await db.select({ id: singleUnits.id, grader: singleUnits.grader, cert: singleUnits.certNumber }).from(singleUnits);
  const certCount = new Map<string, number>();
  for (const c of certs) if (c.grader && certKey(c.cert)) certCount.set(`${c.grader}:${certKey(c.cert)}`, (certCount.get(`${c.grader}:${certKey(c.cert)}`) ?? 0) + 1);
  const counts = Object.fromEntries((Object.keys(VIEW_STATUS) as SinglesView[]).map((v) => [v, all.filter((s) => !VIEW_STATUS[v] || VIEW_STATUS[v]!.includes(s.display)).length])) as Record<SinglesView, number>;
  const wanted = VIEW_STATUS[opts.view ?? "todos"];
  const rows = all.filter((s) => !wanted || wanted.includes(s.display)).map((s) => toRow(s, costs.get(s.row.id)!, (certCount.get(`${s.row.grader}:${certKey(s.row.certNumber)}`) ?? 0) > 1));
  return { rows, counts, rate10k: fx.rate10k, ai: recognizerStatus() };
}

export function toRow(s: SingleState, cost: SingleCost, duplicateCert: boolean): SingleSheetRow {
  const check = readiness(s, cost, { duplicateCert });
  const thumbPhoto = s.photos.find((p) => p.authorized) ?? s.photos[0] ?? null;
  const m = margin(s.row.priceUsdMinor, cost.finalUsdMinor);
  return {
    id: s.row.id, productId: s.row.productId, slug: s.row.slug, title: titleOf(s), gradeText: gradeLabelText(cardDataOf(s.row)), certNumber: s.row.certNumber, grader: s.row.grader,
    display: s.display, displayLabel: DISPLAY_LABEL[s.display], thumb: thumbPhoto ? `/api/admin/singles/fotos?id=${thumbPhoto.id}&modo=vista` : null,
    photoIsReference: thumbPhoto?.photoSource === "proveedor_referencia", priceUsdMinor: s.row.priceUsdMinor, suggestedPriceUsdMinor: suggestedPrice(cost.finalUsdMinor), cost, ...m,
    errors: check.errors, warnings: check.warnings, ready: check.errors.length === 0 && s.display === "borrador", aiStatus: s.row.aiStatus,
    purchase: s.purchase ? { id: s.purchase.id, number: s.purchase.number } : null, unitIndex: s.row.unitIndex, reservedFor: s.row.reservedFor, createdAt: s.row.createdAt,
  };
}

/** Ficha completa del panel: fila + datos, fotos, cadena de trazabilidad, verificación oficial y seguimiento interno. */
export async function singleDetail(db: Db, id: string) {
  const sheet = await singlesSheet(db, { ids: [id] });
  const [s] = await loadSingleStates(db, { ids: [id] });
  if (!s || !sheet.rows[0]) return null;
  return {
    row: sheet.rows[0], state: s, rate10k: sheet.rate10k, ai: sheet.ai,
    verification: verificationLink(s.row.grader, s.row.certNumber),
  };
}

/** Compras recientes para «Crear desde compras» (número, proveedor y cuántas cartas ya tienen single). */
export async function purchasesForSingles(db: Db) {
  const purchases = await db.select({ id: costPurchases.id, number: costPurchases.number, supplier: costPurchases.supplier, reference: costPurchases.reference, createdAt: costPurchases.createdAt, status: costPurchases.status })
    .from(costPurchases).orderBy(desc(costPurchases.createdAt)).limit(60);
  const done = purchases.length ? await db.select({ purchaseId: singleUnits.purchaseId }).from(singleUnits).where(inArray(singleUnits.purchaseId, purchases.map((p) => p.id))) : [];
  return purchases.map((p) => ({ ...p, singles: done.filter((d) => d.purchaseId === p.id).length }));
}

/**
 * Venta manual de un single desde su ficha: es una venta NORMAL (`registerSale`, con el producto `single-<id>`): descuenta su stock 1 bajo candado, entra en
 * Ventas, cobros, facturación y contabilidad como cualquier otra, y un segundo intento sobre el mismo ejemplar falla por stock.
 */
export async function sellSingle(db: Db, id: string, body: { priceUsdMinor?: number; paymentMethod?: string; customerName?: string; idempotencyKey?: string }, actor: Actor) {
  const [s] = await loadSingleStates(db, { ids: [id] });
  if (!s) throw new SaleError(404, "not_found", "Esa carta no existe.");
  if (s.sale) throw new SaleError(409, "insufficient_stock", "Esa carta ya está vendida.");
  if (s.row.status !== "publicado" && s.row.status !== "reservado") throw new SaleError(409, "order_rule", "Publicá o reservá la carta antes de registrar la venta.");
  const price = body.priceUsdMinor ?? s.row.priceUsdMinor;
  if (!price || price <= 0) throw new SaleError(400, "invalid_input", "Escribí el precio de la venta.");
  const fx = await currentRate(db);
  if (!fx.rate10k) throw new SaleError(409, "order_rule", "No hay cotización del dólar cargada: cargala en Cotización para registrar la venta en dólares.");
  const pm = (SALE_PAYMENT_IDS as readonly string[]).includes(body.paymentMethod ?? "") ? body.paymentMethod! : "transferencia";
  const name = body.customerName?.trim() || s.row.reservedFor || undefined;
  return registerSale(db, {
    items: [{ productId: s.row.productId, quantity: 1, unitPriceMinor: price }], paymentMethod: pm, usdRate10k: fx.rate10k,
    ...(name ? { customer: { name } } : {}), note: `Single ${titleOf(s)}`.slice(0, 300), idempotencyKey: body.idempotencyKey ?? `single-${id}-${Date.now()}`,
  }, actor, { fx });
}

/** Renglones de una compra para «Crear publicaciones con IA» (con cuántas cartas ya se crearon por renglón). */
export async function purchaseItemsForSingles(db: Db, purchaseId: string) {
  const { purchaseSources } = await import("./fuentes");
  const src = await purchaseSources(db, purchaseId);
  if (!src.purchase) return null;
  const have = src.items.length ? await db.select({ itemId: singleUnits.itemId }).from(singleUnits).where(inArray(singleUnits.itemId, src.items.map((i) => i.itemId))) : [];
  return {
    purchase: { id: src.purchase.id, number: src.purchase.number, supplier: src.purchase.supplier },
    items: src.items.map((i) => ({ itemId: i.itemId, title: i.title, quantity: i.quantity, isCard: i.isCard, singles: have.filter((h) => h.itemId === i.itemId).length, photos: i.units.filter((u) => u.photos.length).length })),
    warnings: src.warnings,
  };
}
