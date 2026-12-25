import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { adminSettings, appliedCosts, importAllocations, importParcels, importPurchaseSuggestions, inquiries, inquiryEvents, inquiryLines, inquirySales, lineDeliveries, orderEvents, orderLossLines, orderTracks, sales, shipmentItems } from "@/db/schema";
import { catalog } from "@/content/catalog";
import type { Actor } from "@/features/catalog/overrides";
import { isRecordArchived } from "@/features/admin/record-archives";
import { formatUSD, usdToArsExactMinor } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { SaleError } from "@/features/sales/errors";
import { isOwnStockLine, moveOrderStock } from "./stock-lines";
import { trackLock } from "./service";

/**
 * Corregir los productos de un pedido mayorista: «no llegó», «me equivoqué» o «faltó algo».
 * - Cambiar cantidad o precio unitario de un producto, quitarlo (cantidad 0) o sumar productos nuevos, en cualquier etapa (también después de la llegada).
 * - No se puede bajar un producto por debajo de lo que ya tiene compromisos reales: unidades entregadas al cliente, unidades asignadas desde compras
 *   que llegaron o siguen en camino (las marcadas como faltantes o dañadas al recibir NO cuentan) y unidades de envíos por pedido.
 *   Un producto con registros vinculados (asignaciones, envíos, entregas, pérdidas, sugerencias o costo congelado) no se borra: queda con su mínimo.
 * - El total acordado se recalcula con la diferencia de los renglones («calcular»), se deja igual («mantener») o se fija a mano («fijar»).
 *   Los pagos anteriores se conservan; si el total baja de lo cobrado, queda saldo a favor del cliente (no se devuelve ni se descuenta solo).
 * - Queda en el historial interno con el antes y el después y el motivo. No avisa al cliente.
 * - Solo mueve stock lo que se agregó desde el stock propio: subir la cantidad descuenta y bajarla o quitarlo devuelve.
 * - Idempotente por clave; el pedido no puede haber cambiado desde que se abrió el formulario (`version`).
 */
const Money = z.number().int().min(0).max(100_000_000_000);
const Schema = z.object({
  version: z.number().int().nonnegative(),
  reason: z.string().trim().min(3, "Contá el motivo de la corrección (por ejemplo, «no llegaron 2 cajas»).").max(400),
  lines: z.array(z.object({ lineId: z.number().int().positive(), quantity: z.number().int().min(0).max(999), unitPrice: Money.nullable().optional() })).max(60).default([]),
  add: z.array(z.object({ productId: z.string().min(1).max(80), quantity: z.number().int().min(1).max(999), unitPrice: Money.nullable().optional() })).max(30).default([]),
  total: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("calcular") }), z.object({ mode: z.literal("mantener") }), z.object({ mode: z.literal("fijar"), amount: Money }),
  ]),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
});

type Line = typeof inquiryLines.$inferSelect;
export type OrderFixLimits = Map<number, { min: number; removable: boolean; reasons: string[] }>;

/** Mínimo por renglón según sus compromisos reales y si se puede borrar del todo. */
export async function orderLineLimits(db: Db | Tx, lineIds: number[]): Promise<OrderFixLimits> {
  const result: OrderFixLimits = new Map(lineIds.map((id) => [id, { min: 0, removable: true, reasons: [] as string[] }]));
  if (!lineIds.length) return result;
  const [delivered, allocs, legacy, losses, suggestions, costs] = await Promise.all([
    db.select({ lineId: lineDeliveries.lineId, n: lineDeliveries.quantity }).from(lineDeliveries).where(inArray(lineDeliveries.lineId, lineIds)),
    db.select({ lineId: importAllocations.orderLineId, id: importAllocations.id, n: importAllocations.quantity }).from(importAllocations).where(inArray(importAllocations.orderLineId, lineIds)),
    db.select({ lineId: shipmentItems.lineId, n: shipmentItems.quantity }).from(shipmentItems).where(inArray(shipmentItems.lineId, lineIds)),
    db.select({ lineId: orderLossLines.lineId }).from(orderLossLines).where(inArray(orderLossLines.lineId, lineIds)),
    db.select({ lineId: importPurchaseSuggestions.orderLineId }).from(importPurchaseSuggestions).where(inArray(importPurchaseSuggestions.orderLineId, lineIds)),
    // El costo de un producto del stock propio se borra con él: no lo ata al pedido.
    db.select({ refId: appliedCosts.refId }).from(appliedCosts).innerJoin(inquiryLines, eq(inquiryLines.id, appliedCosts.refId)).where(and(sql`not (${inquiryLines.fulfillment} = 'stock' and ${inquiryLines.additionId} is not null)`, eq(appliedCosts.refKind, "order_line"), inArray(appliedCosts.refId, lineIds))),
  ]);
  const lost = allocs.length ? await db.select({ allocationId: importParcels.allocationId, missing: importParcels.missing, damaged: importParcels.damaged })
    .from(importParcels).where(inArray(importParcels.allocationId, allocs.map((a) => a.id))) : [];
  const add = (id: number | null, n: number, why: string) => {
    const r = id === null ? undefined : result.get(id);
    if (!r) return;
    r.removable = false;
    if (n > 0) { r.min = Math.max(r.min, n); if (!r.reasons.includes(why)) r.reasons.push(why); }
  };
  const sum = <T extends { lineId: number | null; n: number }>(rows: T[]) => rows.reduce((m, r) => r.lineId === null ? m : m.set(r.lineId, (m.get(r.lineId) ?? 0) + r.n), new Map<number, number>());
  for (const [id, n] of sum(delivered)) add(id, n, `${n} entregada${n === 1 ? "" : "s"} al cliente`);
  const kept = new Map<number, number>();
  for (const a of allocs) {
    const gone = lost.filter((p) => p.allocationId === a.id).reduce((n, p) => n + p.missing + p.damaged, 0);
    if (a.lineId !== null) kept.set(a.lineId, (kept.get(a.lineId) ?? 0) + Math.max(0, a.n - gone));
  }
  for (const a of allocs) add(a.lineId, 0, "");
  for (const [id, n] of kept) add(id, n, `${n} asignada${n === 1 ? "" : "s"} desde compras (llegaron o siguen en camino)`);
  for (const [id, n] of sum(legacy)) add(id, n, `${n} en envíos del pedido`);
  for (const l of losses) add(l.lineId, 0, "");
  for (const s of suggestions) add(s.lineId, 0, "");
  for (const c of costs) add(c.refId, 0, "");
  return result;
}

export async function fixOrderLines(db: Db, inquiryId: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Schema.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la corrección.");
  const input = parsed.data;
  const opKey = `order-fix:${inquiryId}:${input.idempotencyKey}`;
  const products = new Map(catalog.products.filter((p) => !p.retired && !p.addonOnly).map((p) => [p.id, p]));
  if (new Set(input.lines.map((l) => l.lineId)).size !== input.lines.length) throw new SaleError(400, "invalid_input", "Un producto aparece dos veces en la corrección.");
  if (input.add.some((a) => !products.has(a.productId))) throw new SaleError(400, "invalid_input", "Uno de los productos nuevos no está en el catálogo.");
  return db.transaction(async (tx) => {
    await lockKey(tx, `inquiry:${inquiryId}`);
    await trackLock(tx, inquiryId);
    const [done] = await tx.select({ id: orderEvents.id }).from(orderEvents).where(eq(orderEvents.opKey, opKey));
    if (done) return { replayed: true };
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (track?.kind !== "mayorista") throw new SaleError(404, "not_found", "Pedido mayorista no encontrado.");
    if (track.cancelledAt !== null) throw new SaleError(409, "order_rule", "El pedido está cancelado: no se corrigen sus productos.");
    if (await isRecordArchived(tx, "wholesale", inquiryId)) throw new SaleError(409, "order_rule", "El pedido está en Eliminados. Restauralo antes de corregirlo.");
    const [sale] = await tx.select({ id: sales.id }).from(inquirySales).innerJoin(sales, eq(inquirySales.saleId, sales.id)).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true))).limit(1);
    if (sale) throw new SaleError(409, "order_rule", "El pedido tiene una venta registrada que descontó stock: corregí o anulá esa venta primero.");
    if (track.updatedAt !== input.version) throw new SaleError(409, "stale", "El pedido cambió en otra pestaña. Recargá la página y volvé a cargar la corrección.");
    const [inq] = await tx.select().from(inquiries).where(eq(inquiries.id, inquiryId));
    const current = await tx.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, inquiryId)).orderBy(inquiryLines.id);
    const byId = new Map(current.map((l) => [l.id, l]));
    if (input.lines.some((l) => !byId.has(l.lineId))) throw new SaleError(409, "stale", "Uno de los productos ya no está en el pedido. Recargá la página.");
    const repeated = input.add.find((a) => current.some((l) => l.productId === a.productId && !isOwnStockLine(l)));
    if (repeated) throw new SaleError(400, "invalid_input", `«${products.get(repeated.productId)!.title}» ya está en el pedido: cambiá su cantidad en lugar de agregarlo otra vez.`);
    if (new Set(input.add.map((a) => a.productId)).size !== input.add.length) throw new SaleError(400, "invalid_input", "Un producto nuevo aparece dos veces.");

    // Moneda del pedido: USD si el total está fijado en dólares; si no, pesos.
    const usd = track.agreedUsdMinor !== null;
    const ratio = track.agreedMinor !== null && track.agreedUsdMinor ? { ars: track.agreedMinor, usd: track.agreedUsdMinor } : null;
    const toArs = (usdMinor: number) => ratio ? Number((BigInt(usdMinor) * BigInt(ratio.ars) + BigInt(ratio.usd) / 2n) / BigInt(ratio.usd)) : inq.fxRate10k ? usdToArsExactMinor(usdMinor, inq.fxRate10k) : null;
    const unitOf = (l: Pick<Line, "unitPriceUsdMinor" | "unitPriceMinor">): number | null => usd ? l.unitPriceUsdMinor : l.unitPriceMinor > 0 ? l.unitPriceMinor : null;
    const money = (n: number) => usd ? formatUSD(n) : formatARS(n);
    const priceFields = (unit: number | null, quantity: number) => {
      if (unit === null) return { unitPriceUsdMinor: null, unitPriceMinor: 0, lineSubtotalMinor: 0 };
      if (!usd) return { unitPriceUsdMinor: null, unitPriceMinor: unit, lineSubtotalMinor: unit * quantity };
      const ars = toArs(unit);
      return { unitPriceUsdMinor: unit, unitPriceMinor: ars ?? 0, lineSubtotalMinor: (ars ?? 0) * quantity };
    };

    const limits = await orderLineLimits(tx, input.lines.map((l) => l.lineId));
    const changes: Array<{ line: Line; quantity: number; unit: number | null }> = [];
    const problems: string[] = [];
    for (const edit of input.lines) {
      const line = byId.get(edit.lineId)!;
      const unit = edit.unitPrice === undefined ? unitOf(line) : edit.unitPrice;
      if (edit.quantity === line.quantity && unit === unitOf(line)) continue;
      const limit = limits.get(line.id)!;
      if (edit.quantity < limit.min) problems.push(`«${line.title}»: no puede quedar en menos de ${limit.min} (${limit.reasons.join(", ")}). Si esas unidades no van a llegar, quitá primero la asignación o registralas como faltantes al recibir.`);
      else if (edit.quantity === 0 && !limit.removable) problems.push(`«${line.title}»: tiene registros vinculados (compras, envíos o costos) y no se puede quitar del todo; dejalo con al menos 1 unidad o quitá primero lo vinculado.`);
      changes.push({ line, quantity: edit.quantity, unit });
    }
    if (problems.length) throw new SaleError(409, "order_rule", problems.join(" "), { problems });
    if (!changes.length && !input.add.length && input.total.mode !== "fijar") throw new SaleError(400, "invalid_input", "No hay cambios para guardar.");
    if (current.length - changes.filter((c) => c.quantity === 0).length + input.add.length === 0) throw new SaleError(400, "invalid_input", "El pedido no puede quedar sin productos. Si no sigue, cancelalo.");
    if (usd && !ratio && !inq.fxRate10k && [...changes.map((c) => c.unit), ...input.add.map((a) => a.unitPrice ?? null)].some((u) => u !== null))
      throw new SaleError(400, "invalid_input", "El pedido no tiene cotización para pasar los precios a pesos. Fijá primero el total acordado.");

    // Diferencia de los renglones en la moneda del pedido (solo si todos los renglones tocados tienen precio).
    let delta = 0;
    let unpriced = false;
    for (const c of changes) {
      const before = unitOf(c.line);
      if ((before === null && c.line.quantity > 0) || (c.unit === null && c.quantity > 0)) { unpriced = true; continue; }
      delta += c.quantity * (c.unit ?? 0) - c.line.quantity * (before ?? 0);
    }
    for (const a of input.add) { if (a.unitPrice == null) unpriced = true; else delta += a.quantity * a.unitPrice; }
    const before = usd ? track.agreedUsdMinor : track.agreedMinor;
    let after = before;
    if (input.total.mode === "fijar") after = input.total.amount;
    else if (input.total.mode === "calcular") {
      if (unpriced) throw new SaleError(400, "invalid_input", "Algún producto corregido no tiene precio: elegí «Dejar el total como está» o fijá el total nuevo.");
      if (before === null) after = null;
      else {
        after = before + delta;
        if (after < 0) throw new SaleError(400, "invalid_input", "El total acordado quedaría negativo. Revisá los precios o fijá el total a mano.");
      }
    }
    const agreedUsd = usd ? after : track.agreedUsdMinor;
    const agreedArs = usd ? (after === null ? null : after === before ? track.agreedMinor : toArs(after)) : after;

    // Aplicar.
    const removed: Line[] = [];
    const own = changes.filter((c) => isOwnStockLine(c.line));
    await moveOrderStock(tx, own.map((c) => ({ productId: c.line.productId, delta: c.line.quantity - c.quantity })), { inquiryId, reason: "corrección de productos" }, actor, now);
    for (const c of changes) {
      if (c.quantity === 0) {
        await tx.delete(adminSettings).where(eq(adminSettings.key, `wholesale_line_check:${c.line.id}`));
        if (isOwnStockLine(c.line)) await tx.delete(appliedCosts).where(and(eq(appliedCosts.refKind, "order_line"), eq(appliedCosts.refId, c.line.id)));
        await tx.delete(inquiryLines).where(eq(inquiryLines.id, c.line.id));
        removed.push(c.line);
      } else {
        await tx.update(inquiryLines).set({ quantity: c.quantity, ...priceFields(c.unit, c.quantity) }).where(eq(inquiryLines.id, c.line.id));
      }
    }
    if (input.add.length) await tx.insert(inquiryLines).values(input.add.map((a) => {
      const p = products.get(a.productId)!;
      return { inquiryId, productId: p.id, sku: p.sku, title: p.title, language: p.language, quantity: a.quantity, fulfillment: "mayorista", baseCurrency: usd ? "USD" : "ARS", ...priceFields(a.unitPrice ?? null, a.quantity) };
    }));
    const updatedAt = Math.max(now, track.updatedAt + 1);
    await tx.update(orderTracks).set({ agreedMinor: agreedArs, agreedUsdMinor: agreedUsd, updatedAt }).where(eq(orderTracks.inquiryId, inquiryId));

    const price = (u: number | null) => u === null ? "sin precio" : money(u);
    const detail = [
      ...changes.map((c) => c.quantity === 0 ? `Quitado: ${c.line.quantity} × ${c.line.title}`
        : `${c.line.title}: ${c.line.quantity} → ${c.quantity} ${c.quantity === 1 ? "unidad" : "unidades"}${c.unit !== unitOf(c.line) ? ` · precio ${price(unitOf(c.line))} → ${price(c.unit)}` : ""}`),
      ...input.add.map((a) => `Agregado: ${a.quantity} × ${products.get(a.productId)!.title} (${price(a.unitPrice ?? null)})`),
    ];
    const totalText = before === after ? `Total acordado sin cambios${before === null ? " (a confirmar)" : `: ${money(before)}`}.`
      : `Total acordado: ${before === null ? "a confirmar" : money(before)} → ${after === null ? "a confirmar" : money(after)}.`;
    const internalText = `Corrección de productos. Motivo: ${input.reason}. ${detail.join(". ")}${detail.length ? ". " : ""}${totalText} Los pagos anteriores se conservan.`;
    await tx.insert(orderEvents).values({ inquiryId, kind: "products_fixed", internalText, occurredAt: now, createdAt: now, actorEmail: actor.email, opKey });
    await tx.insert(inquiryEvents).values({ inquiryId, kind: "products_fixed", detail: internalText, actorEmail: actor.email, createdAt: now });
    return { replayed: false, removed: removed.length, added: input.add.length, changed: changes.length - removed.length, agreedMinor: agreedArs, agreedUsdMinor: agreedUsd, version: updatedAt };
  });
}

/** Motivo por el que no se puede corregir el pedido ahora (null = se puede). Mismas reglas que `fixOrderLines`. */
export async function orderFixBlock(db: Db, inquiryId: string): Promise<string | null> {
  const [track] = await db.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
  if (track?.kind !== "mayorista") return "Solo se corrigen pedidos mayoristas.";
  if (track.cancelledAt !== null) return "El pedido está cancelado.";
  if (await isRecordArchived(db, "wholesale", inquiryId)) return "El pedido está en Eliminados. Restauralo antes de corregirlo.";
  const [sale] = await db.select({ id: sales.id }).from(inquirySales).innerJoin(sales, eq(inquirySales.saleId, sales.id)).where(and(eq(inquirySales.inquiryId, inquiryId), eq(inquirySales.active, true))).limit(1);
  return sale ? "El pedido tiene una venta registrada que descontó stock: corregí o anulá esa venta primero." : null;
}
