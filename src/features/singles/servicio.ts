import { normalizeRotation } from "@/lib/crop-geometry";
import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import * as z from "zod/v4";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { importAllocations, importParcels, productOverrides, singlePhotos, singleUnits, stockMovements } from "@/db/schema";
import { writeStock, type Actor } from "@/features/catalog/overrides";
import { SaleError } from "@/features/sales/errors";
import { cachedReading, recordAiUsage, saveReading } from "@/features/ia/registro";
import { AiImageError, prepareAiImage, readingKey } from "@/features/ia/imagenes";
import { CARD_FIELDS, GRADERS, SINGLE_LANGUAGES, buildSku, buildSlug, buildTitle, certKey, type FieldMeta } from "./modelo";
import { loadSingleStates, type SingleState } from "./estado";
import { cardDataOf, singleToProduct } from "./productos";
import { readiness } from "./revision";
import { singleCosts } from "./costos";
import { purchaseSources, readMedia } from "./fuentes";
import { LOW_RES_SIDE, publishPreparedImage, readPrivateOriginal, sanitizeCrop, storePrivateOriginal, type Crop } from "./fotos";
import { AI_FEATURE, PROMPT_VERSION, RecognizerError, applyReading, getRecognizer, type SingleReading } from "./ia";

/**
 * Operaciones de singles. Cadena persistente: Compra → Renglón → Unidad (`unit_index`) → Single → Publicación (`single-<id>` como producto) → Venta
 * (`sale_lines.product_id`). Reglas que no se rompen:
 *  - Una unidad de compra genera como mucho UN single (índice único renglón + unidad): repetir la creación o la IA no duplica.
 *  - El stock de cada single es 0 o 1, en `product_overrides`, escrito siempre bajo el candado `override:single-<id>` (el mismo que toma `registerSale`):
 *    dos clientes nunca compran el mismo ejemplar.
 *  - Comprar una carta no la vuelve stock por sí sola: hay que publicarla (o reservarla). Si la compra es de importación abierta, publicar asigna la unidad
 *    a stock propio (sin mostrarla en Próximamente de sellados); una unidad asignada a un pedido mayorista o a un encargo no se puede ofrecer.
 *  - El precio elegido nunca se cambia solo (ni cuando el costo pasa de provisional a definitivo).
 */
type Q = Db | Tx;
const fail = (status: number, message: string, code: "invalid_input" | "not_found" | "order_rule" | "duplicate" | "stale" = status === 404 ? "not_found" : status === 400 ? "invalid_input" : "order_rule"): never => {
  throw new SaleError(status, code, message);
};
const newId = () => randomBytes(5).toString("hex");

async function one(q: Q, id: string): Promise<SingleState> {
  const [s] = await loadSingleStates(q, { ids: [id] });
  if (!s) fail(404, "Esa carta no existe.");
  return s;
}

/* ───────────── Creación ───────────── */

function initialRow(id: string, supplierText: string | null, actor: Actor, now: number) {
  const title = supplierText?.split("·")[0]?.trim() || "Carta";
  return { id, productId: `single-${id}`, slug: buildSlug(title, id), sku: `SG-${id.toUpperCase()}`, supplierText, createdAt: now, updatedAt: now, createdByEmail: actor.email };
}

/**
 * Crea los borradores de una compra: un single por unidad de cada renglón de carta (o de los renglones elegidos). Idempotente: las unidades que ya tienen
 * single se informan como existentes y no se tocan. Las fotos se REFERENCIAN (misma clave privada), no se copian ni se publican.
 */
export async function createFromPurchase(db: Db, body: { purchaseId: string; itemIds?: number[] }, actor: Actor, now = Date.now()) {
  const src = await purchaseSources(db, body.purchaseId);
  if (!src.purchase) fail(404, "La compra no existe.");
  const chosen = body.itemIds?.length ? src.items.filter((i) => body.itemIds!.includes(i.itemId)) : src.items.filter((i) => i.isCard);
  if (!chosen.length) fail(409, body.itemIds?.length ? "Esos renglones no son de esta compra." : "La compra no tiene renglones de cartas. Elegí los renglones que son cartas individuales.");
  const created: string[] = [];
  let existing = 0;
  await db.transaction(async (tx) => {
    await lockKey(tx, `singles-purchase:${body.purchaseId}`);
    const have = await tx.select({ itemId: singleUnits.itemId, unitIndex: singleUnits.unitIndex }).from(singleUnits).where(inArray(singleUnits.itemId, chosen.map((i) => i.itemId)));
    for (const item of chosen) for (const unit of item.units) {
      if (have.some((h) => h.itemId === unit.itemId && h.unitIndex === unit.unitIndex)) { existing++; continue; }
      const id = newId();
      const [row] = await tx.insert(singleUnits).values({ ...initialRow(id, unit.text, actor, now), source: "compra", purchaseId: body.purchaseId, itemId: unit.itemId, unitIndex: unit.unitIndex })
        .onConflictDoNothing().returning({ id: singleUnits.id });
      if (!row) { existing++; continue; }
      created.push(id);
      for (const [k, p] of unit.photos.entries()) {
        await tx.insert(singlePhotos).values({ singleId: id, position: k, view: "frente", origin: p.origin, photoSource: p.photoSource, privateKey: p.privateKey, mime: p.mime,
          crop: p.crop, rotation: 0, authorized: true, lowResolution: false, createdAt: now, createdByEmail: actor.email });
      }
    }
  });
  return { created, existing, warnings: src.warnings };
}

/** «Crear desde fotografías»: una carta por foto (sin compra registrada; el costo se carga a mano). */
export async function createFromPhoto(db: Db, input: { data: Buffer; text?: string | null; ownPhoto: boolean }, actor: Actor, now = Date.now()) {
  const stored = await storePrivateOriginal(input.data);
  const id = newId();
  await db.transaction(async (tx) => {
    await tx.insert(singleUnits).values({ ...initialRow(id, input.text?.trim().slice(0, 600) || null, actor, now), source: "fotos" });
    await tx.insert(singlePhotos).values({ singleId: id, position: 0, view: "frente", origin: "subida", photoSource: input.ownPhoto ? "foto_propia" : "proveedor_referencia",
      privateKey: stored.key, sha256: stored.sha256, width: stored.width, height: stored.height, mime: stored.mime, rotation: 0,
      authorized: true, lowResolution: Math.min(stored.width, stored.height) < LOW_RES_SIDE, createdAt: now, createdByEmail: actor.email });
  });
  return { id };
}

/* ───────────── Reconocimiento con IA ───────────── */

async function photoBytes(p: typeof singlePhotos.$inferSelect): Promise<Buffer | null> {
  return p.origin === "renglon" ? readMedia(p.privateKey) : readPrivateOriginal(p.privateKey);
}

/**
 * Analiza UNA carta (una llamada). Solo se invoca cuando el dueño aprieta el botón. Caché por sha256 de la foto + versión del prompt + descripción:
 * reintentar no vuelve a cobrar salvo «volver a analizar» (`force`). Lo que el dueño ya confirmó o escribió no se pisa.
 */
export async function analyzeSingle(db: Db, id: string, actor: Actor, opts: { force?: boolean } = {}, now = Date.now()) {
  const recognizer = getRecognizer();
  if (!recognizer) fail(503, "Falta configurar ANTHROPIC_API_KEY: el reconocimiento con IA está desactivado. Podés completar los datos a mano.");
  const s = await one(db, id);
  if (s.display === "vendido") fail(409, "La carta ya se vendió: sus datos quedan como se vendieron.");
  const photo = s.photos.find((p) => p.view === "frente") ?? s.photos[0];
  if (!photo) fail(409, "Esta carta no tiene foto: subí una para analizarla.");
  const bytes = await photoBytes(photo);
  if (!bytes) return fail(404, "No se encontró el archivo original de la foto en el almacén privado.");
  let image;
  try { image = await prepareAiImage(bytes); } catch (e) { if (e instanceof AiImageError) fail(415, e.message); throw e; }
  const key = readingKey(AI_FEATURE, PROMPT_VERSION, [image.sha256], s.row.supplierText ?? "");
  let output: SingleReading;
  let model: string;
  const cached = opts.force ? null : await cachedReading<SingleReading>(db, key);
  if (cached) {
    output = cached.output;
    model = cached.model;
    await recordAiUsage(db, { feature: AI_FEATURE, model, images: 1, inputTokens: null, outputTokens: null, cached: true, refId: id, actorEmail: actor.email, now });
  } else {
    try {
      const r = await recognizer!({ image, supplierText: s.row.supplierText });
      output = r.output;
      model = r.model;
      await recordAiUsage(db, { feature: AI_FEATURE, model, images: 1, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, refId: id, actorEmail: actor.email, now });
      if (model !== "simulado") await saveReading(db, key, AI_FEATURE, model, output, now);
    } catch (e) {
      if (e instanceof RecognizerError) {
        await db.update(singleUnits).set({ aiStatus: "error", aiError: e.message, updatedAt: now }).where(eq(singleUnits.id, id));
        throw new SaleError(e.status, e.status === 503 ? "not_configured" : "provider_error", e.message);
      }
      throw e;
    }
  }
  const keep = new Set(Object.entries(s.meta).filter(([, m]) => m && (m.source === "dueno" || m.confirmed)).map(([k]) => k));
  const applied = applyReading(output, keep);
  const meta: Record<string, FieldMeta> = {};
  for (const [k, m] of Object.entries(s.meta)) if (m && keep.has(k)) meta[k] = m;
  Object.assign(meta, applied.meta);
  const crop = applied.crop;
  await db.transaction(async (tx) => {
    await tx.update(singleUnits).set({ ...applied.values, fieldsMeta: meta, aiStatus: "analizado", aiError: null, aiModel: model, aiAnalyzedAt: now, aiNotes: [output.notes, ...applied.flags].filter(Boolean).join(" ").slice(0, 900) || null, updatedAt: now }).where(eq(singleUnits.id, id));
    const lowResolution = crop ? Math.min(image.originalWidth * crop.w, image.originalHeight * crop.h) < LOW_RES_SIDE : Math.min(image.originalWidth, image.originalHeight) < LOW_RES_SIDE;
    // El recuadro de la IA solo se usa si el dueño no fijó uno; una foto de proveedor con aspecto de catálogo queda marcada como referencia.
    await tx.update(singlePhotos).set({
      sha256: image.sha256, width: image.originalWidth, height: image.originalHeight, lowResolution,
      ...(photo.crop || photo.publicSrc ? {} : { crop, rotation: applied.rotation }),
      ...(photo.photoSource === "foto_propia" || !output.looks_like_supplier_reference ? {} : { photoSource: "proveedor_referencia" }),
    }).where(eq(singlePhotos.id, photo.id));
    await refreshIdentity(tx, id, now);
  });
  return { id, cached: Boolean(cached), flags: applied.flags, model };
}

/* ───────────── Edición ───────────── */

const nullableText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null));
const Patch = z.object({
  franchise: nullableText(60), characterName: nullableText(80), cardName: nullableText(120), setName: nullableText(120), setCode: nullableText(20),
  cardNumber: nullableText(20), rarity: nullableText(40), year: z.number().int().min(1990).max(2100).nullable().optional(),
  language: z.enum(SINGLE_LANGUAGES).nullable().optional(), variant: nullableText(80), illustrationType: nullableText(80),
  grader: z.enum(GRADERS).nullable().optional(), graderOther: nullableText(40), grade: z.string().trim().regex(/^(10\+?|[1-9](\.5)?|Authentic|AUTH)$/i, "La calificación no es válida (ej. 10, 9.5, 10+).").nullable().optional().or(z.literal("").transform(() => null)),
  gradeLabel: nullableText(40), labelType: nullableText(40), certNumber: z.string().trim().regex(/^[A-Za-z0-9-]{4,24}$/, "El número de certificación solo lleva letras, números y guiones.").nullable().optional().or(z.literal("").transform(() => null)),
  conditionNote: nullableText(200),
  customTitle: nullableText(150), customDescription: nullableText(1200),
  priceUsdMinor: z.number().int().positive("El precio tiene que ser mayor que cero.").max(100_000_000).nullable().optional(),
  manualCostUsdMinor: z.number().int().min(0).max(100_000_000).nullable().optional(),
  /** Campos que el dueño confirma tal cual (sin cambiarlos). */
  confirm: z.array(z.enum(CARD_FIELDS)).optional(),
  confirmDuplicateCert: z.boolean().optional(),
}).strict();

/** Otros singles con el mismo número de certificación de la misma empresa. */
export async function duplicateCerts(q: Q, grader: string | null, cert: string | null, exceptId?: string) {
  const k = certKey(cert);
  if (!grader || !k) return [];
  const rows = await q.select({ id: singleUnits.id, certNumber: singleUnits.certNumber, status: singleUnits.status }).from(singleUnits)
    .where(and(eq(singleUnits.grader, grader), exceptId ? ne(singleUnits.id, exceptId) : undefined, sql`${singleUnits.certNumber} is not null`));
  return rows.filter((r) => certKey(r.certNumber) === k);
}

/** Título/slug/SKU: se regeneran desde los datos confirmados mientras la carta nunca se publicó; después quedan fijos (no se rompen enlaces). */
export async function refreshIdentity(tx: Tx, id: string, now: number) {
  const [r] = await tx.select().from(singleUnits).where(eq(singleUnits.id, id));
  if (!r || r.publishedAt) return;
  const meta = (r.fieldsMeta ?? {}) as Record<string, FieldMeta>;
  const card = cardDataOf(r);
  await tx.update(singleUnits).set({ slug: buildSlug(r.customTitle || buildTitle(card, meta), id), sku: buildSku(card, id, meta), updatedAt: now }).where(eq(singleUnits.id, id));
}

export async function updateSingle(db: Db, id: string, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Patch.safeParse(body);
  if (!parsed.success) fail(400, parsed.error.issues[0].message);
  const v = parsed.data!;
  const s = await one(db, id);
  if (s.display === "vendido") {
    const allowed = ["customTitle", "customDescription", "confirm"];
    if (Object.keys(v).some((k) => !allowed.includes(k))) fail(409, "La carta ya se vendió: sus datos quedan como se vendieron.");
  }
  const grader = v.grader !== undefined ? v.grader : s.row.grader;
  const cert = v.certNumber !== undefined ? v.certNumber : s.row.certNumber;
  if ((v.grader !== undefined || v.certNumber !== undefined || v.confirm?.includes("certNumber")) && !v.confirmDuplicateCert) {
    const dup = await duplicateCerts(db, grader, cert, id);
    if (dup.length) throw new SaleError(409, "duplicate", `Ya hay otra carta con la certificación ${grader} ${cert}. Revisá que no sea la misma; si es correcto, confirmá para guardar.`, { duplicates: dup.map((d) => d.id) });
  }
  const meta: Record<string, FieldMeta> = { ...(s.meta as Record<string, FieldMeta>) };
  const values: Record<string, unknown> = {};
  for (const f of CARD_FIELDS) {
    const val = (v as Record<string, unknown>)[f];
    if (val === undefined) continue;
    values[f] = val;
    if (val === null) delete meta[f];
    else meta[f] = { confidence: "alta", source: "dueno", confirmed: true };
  }
  if (v.graderOther !== undefined) values.graderOther = v.graderOther;
  if (values.grader === "sin_gradear") Object.assign(values, { grade: null, gradeLabel: null, labelType: null, certNumber: null });
  for (const f of v.confirm ?? []) if (meta[f]) meta[f] = { ...meta[f], confirmed: true };
  for (const k of ["customTitle", "customDescription", "priceUsdMinor", "manualCostUsdMinor"] as const) if (v[k] !== undefined) values[k] = v[k];
  await db.transaction(async (tx) => {
    await lockKey(tx, `override:${s.row.productId}`);
    await tx.update(singleUnits).set({ ...values, fieldsMeta: meta, updatedAt: now }).where(eq(singleUnits.id, id));
    await refreshIdentity(tx, id, now);
    if (v.priceUsdMinor !== undefined && (s.row.status === "publicado" || s.row.status === "reservado")) await syncOverride(tx, id, actor, now);
  });
  return { id };
}

/** Precios en bloque desde la planilla (no publica nada). */
export async function setPrices(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = z.object({ prices: z.array(z.object({ id: z.string().min(1).max(20), priceUsdMinor: z.number().int().positive().max(100_000_000).nullable() })).min(1).max(500) }).safeParse(body);
  if (!parsed.success) fail(400, "Revisá los precios: tienen que ser importes en dólares mayores que cero.");
  const states = await loadSingleStates(db, { ids: parsed.data!.prices.map((p) => p.id) });
  let changed = 0;
  for (const p of parsed.data!.prices) {
    const s = states.find((x) => x.row.id === p.id);
    if (!s || s.display === "vendido" || s.row.priceUsdMinor === p.priceUsdMinor) continue;
    await db.transaction(async (tx) => {
      await lockKey(tx, `override:${s.row.productId}`);
      await tx.update(singleUnits).set({ priceUsdMinor: p.priceUsdMinor, updatedAt: now }).where(eq(singleUnits.id, s.row.id));
      if (s.row.status === "publicado" || s.row.status === "reservado") await syncOverride(tx, s.row.id, actor, now);
    });
    changed++;
  }
  return { changed };
}

/* ───────────── Stock (0/1) y propiedad ───────────── */

/** Escribe el valor del panel del single: precio USD, máximo 1, visible y stock 1 si está publicado/reservado sin venta vigente; si no, 0. Requiere `override:<id>`. */
async function syncOverride(tx: Tx, id: string, actor: Actor, now: number, reason?: string) {
  const [s] = await loadSingleStates(tx, { ids: [id] });
  if (!s) return;
  const product = singleToProduct(s);
  const want = (s.row.status === "publicado" || s.row.status === "reservado") && !s.sale ? 1 : 0;
  const [row] = await tx.select().from(productOverrides).where(eq(productOverrides.productId, product.id));
  if (!row) {
    if (want === 0 && s.row.status === "borrador") return;
    await tx.insert(productOverrides).values({ productId: product.id, priceUsdMinor: s.row.priceUsdMinor, stockQuantity: 0, maxPerOrder: 1, visible: true, orderOnly: false, title: null, description: null, updatedAt: now, updatedByEmail: actor.email });
  } else if (row.priceUsdMinor !== s.row.priceUsdMinor || row.maxPerOrder !== 1 || !row.visible) {
    await tx.update(productOverrides).set({ priceUsdMinor: s.row.priceUsdMinor, maxPerOrder: 1, visible: true, updatedAt: Math.max(now, row.updatedAt + 1), updatedByEmail: actor.email }).where(eq(productOverrides.productId, product.id));
  }
  const [cur] = await tx.select().from(productOverrides).where(eq(productOverrides.productId, product.id));
  const before = cur.stockQuantity ?? 0;
  if (before === want) return;
  const label = reason ?? (want ? "Single publicado" : "Single retirado de la venta");
  const w = await writeStock(tx, product, cur, want, actor, `${actor.email} (${label})`, now);
  await tx.insert(stockMovements).values({ productId: product.id, sku: product.sku, title: product.title, kind: "ajuste", delta: want - before, stockBefore: before, stockAfter: want, reason: label, saleId: null, userId: actor.id, userEmail: actor.email, createdAt: w.version });
}

/**
 * Antes de ofrecer una unidad de una compra de importación abierta: la asigna a stock propio (reventa, privada: no aparece en Próximamente de sellados).
 * Si las unidades libres del renglón no alcanzan (están asignadas a pedidos, ventas o uso personal), no se puede ofrecer.
 */
async function ensureOwnStock(tx: Tx, s: SingleState) {
  if (!s.item || !s.purchase) return;
  if (s.committedElsewhere >= s.item.quantity) fail(409, `«${singleToProduct(s).title}» está asignada a un pedido o a otro destino: no se puede ofrecer como stock propio.`);
  const active = (await tx.select({ id: singleUnits.id, productId: singleUnits.productId, status: singleUnits.status }).from(singleUnits).where(eq(singleUnits.itemId, s.item.id)))
    .filter((r) => r.id === s.row.id || r.status === "publicado" || r.status === "reservado").length;
  const capacity = s.item.quantity - s.committedElsewhere;
  if (active > capacity) fail(409, `El renglón tiene ${capacity} unidad(es) disponibles para stock propio y ya hay ${active - 1} carta(s) ofrecidas.`);
  if (!s.purchase.managedImport || s.purchase.status !== "borrador") return;
  if (s.ownStockUnits >= active) return;
  const own = (await tx.select().from(importAllocations).where(and(eq(importAllocations.itemId, s.item.id), eq(importAllocations.destination, "reventa"))));
  if (own.length) {
    const target = own[0];
    const shipped = await tx.select({ id: importParcels.id }).from(importParcels).where(eq(importParcels.allocationId, target.id));
    if (shipped.length && own.length === 1) {
      await tx.insert(importAllocations).values({ itemId: s.item.id, destination: "reventa", quantity: active - s.ownStockUnits, visibility: "privado" });
    } else await tx.update(importAllocations).set({ quantity: target.quantity + (active - s.ownStockUnits) }).where(eq(importAllocations.id, target.id));
  } else await tx.insert(importAllocations).values({ itemId: s.item.id, destination: "reventa", quantity: active, visibility: "privado" });
}

const Action = z.object({
  ids: z.array(z.string().min(1).max(20)).min(1).max(500),
  action: z.enum(["publicar", "reservar", "liberar", "borrador", "excluir", "incluir", "recibida", "no_recibida"]),
  reservedFor: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(200).optional(),
});

/**
 * Cambia el estado de una o varias cartas. Publicar exige la lista de revisión completa (precio, datos críticos confirmados y foto apta). Cada carta va en su
 * propia transacción: una con problemas no bloquea a las demás; el resultado dice cuáles se hicieron y por qué no las otras.
 */
export async function applyAction(db: Db, body: unknown, actor: Actor, now = Date.now()) {
  const parsed = Action.safeParse(body);
  if (!parsed.success) fail(400, "Pedido inválido.");
  const v = parsed.data!;
  const states = await loadSingleStates(db, { ids: v.ids });
  const done: string[] = [];
  const failed: Array<{ id: string; message: string }> = [];
  const rate = null;
  const costs = await singleCosts(db, states, rate);
  for (const s of states) {
    try {
      if (s.display === "vendido" && !["recibida", "no_recibida"].includes(v.action)) fail(409, "Ya se vendió: anulá la venta si hace falta cambiarla.");
      if (v.action === "publicar" || v.action === "reservar" || v.action === "liberar") {
        if (v.action === "liberar" && s.row.status !== "reservado") fail(409, "No está reservada.");
        const dup = await duplicateCerts(db, s.row.grader, s.row.certNumber, s.row.id);
        const check = readiness(s, costs.get(s.row.id), { duplicateCert: dup.length > 0 });
        if (v.action !== "reservar" && check.errors.length) fail(409, check.errors.join(" "));
        if (v.action === "reservar" && s.row.status === "excluido") fail(409, "Está excluida: volvé a incluirla primero.");
        if (s.row.priceUsdMinor === null) fail(409, "Falta el precio de venta.");
        await ensurePublicPhotos(db, s, actor);
      }
      await db.transaction(async (tx) => {
        await lockKey(tx, `override:${s.row.productId}`);
        const [fresh] = await loadSingleStates(tx, { ids: [s.row.id] });
        if (fresh.sale && !["recibida", "no_recibida"].includes(v.action)) fail(409, "Se vendió mientras tanto.");
        const set: Partial<typeof singleUnits.$inferInsert> = { updatedAt: now };
        switch (v.action) {
          case "publicar": await ensureOwnStock(tx, fresh); Object.assign(set, { status: "publicado", publishedAt: fresh.row.publishedAt ?? now, reservedFor: null, reservedAt: null, excludedReason: null }); break;
          case "reservar": await ensureOwnStock(tx, fresh); Object.assign(set, { status: "reservado", reservedFor: v.reservedFor || null, reservedAt: now, excludedReason: null }); break;
          case "liberar": if (fresh.row.status !== "reservado") fail(409, "No está reservada."); Object.assign(set, { status: "publicado", publishedAt: fresh.row.publishedAt ?? now, reservedFor: null, reservedAt: null }); break;
          case "borrador": Object.assign(set, { status: "borrador", reservedFor: null, reservedAt: null }); break;
          case "excluir": Object.assign(set, { status: "excluido", excludedReason: v.reason || null, reservedFor: null, reservedAt: null }); break;
          case "incluir": if (fresh.row.status !== "excluido") fail(409, "No está excluida."); Object.assign(set, { status: "borrador", excludedReason: null }); break;
          case "recibida": Object.assign(set, { receivedAt: now }); break;
          case "no_recibida": Object.assign(set, { receivedAt: null }); break;
        }
        await tx.update(singleUnits).set(set).where(eq(singleUnits.id, s.row.id));
        await syncOverride(tx, s.row.id, actor, now, { publicar: "Single publicado", reservar: "Single reservado", liberar: "Single liberado", borrador: "Single vuelto a borrador", excluir: "Single excluido", incluir: undefined, recibida: undefined, no_recibida: undefined }[v.action]);
      });
      done.push(s.row.id);
    } catch (e) {
      if (e instanceof SaleError) failed.push({ id: s.row.id, message: e.message });
      else throw e;
    }
  }
  for (const id of v.ids) if (!states.some((s) => s.row.id === id)) failed.push({ id, message: "No existe." });
  return { done, failed };
}

/* ───────────── Fotos ───────────── */

/** Genera la versión de tienda (archivo público NUEVO) de las fotos autorizadas que todavía no la tienen. */
async function ensurePublicPhotos(db: Db, s: SingleState, actor: Actor) {
  for (const p of s.photos.filter((x) => x.authorized && !x.publicSrc)) {
    const bytes = await photoBytes(p);
    if (!bytes) fail(404, "No se encontró el original de una foto: volvé a subirla.");
    const out = await publishPreparedImage(db, bytes!, { crop: sanitizeCrop(p.crop), rotation: p.rotation ?? 0, email: actor.email });
    await db.update(singlePhotos).set({ publicSrc: out.src, publicWidth: out.width, publicHeight: out.height }).where(eq(singlePhotos.id, p.id));
  }
}

export async function addPhoto(db: Db, singleId: string, input: { data: Buffer; view: "frente" | "reverso" | "detalle"; ownPhoto: boolean }, actor: Actor, now = Date.now()) {
  const s = await one(db, singleId);
  const stored = await storePrivateOriginal(input.data);
  const position = s.photos.length ? Math.max(...s.photos.map((p) => p.position)) + 1 : 0;
  // Una foto propia del frente pasa a ser la principal.
  const pos = input.ownPhoto && input.view === "frente" ? -1 - s.photos.length : position;
  const [row] = await db.insert(singlePhotos).values({ singleId, position: pos, view: input.view, origin: "subida", photoSource: input.ownPhoto ? "foto_propia" : "proveedor_referencia",
    privateKey: stored.key, sha256: stored.sha256, width: stored.width, height: stored.height, mime: stored.mime, rotation: 0, authorized: true,
    lowResolution: Math.min(stored.width, stored.height) < LOW_RES_SIDE, createdAt: now, createdByEmail: actor.email }).returning({ id: singlePhotos.id });
  if (input.ownPhoto && (s.row.status === "publicado" || s.row.status === "reservado")) await ensurePublicPhotos(db, (await one(db, singleId)), actor);
  return { id: row.id };
}

const PhotoPatch = z.object({
  authorized: z.boolean().optional(),
  photoSource: z.enum(["proveedor_referencia", "foto_propia"]).optional(),
  view: z.enum(["frente", "reverso", "detalle"]).optional(),
  crop: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable().optional(),
  rotation: z.number().min(-360).max(360).transform(normalizeRotation).optional(),
  main: z.boolean().optional(),
}).strict();

export async function updatePhoto(db: Db, photoId: number, body: unknown, actor: Actor) {
  const parsed = PhotoPatch.safeParse(body);
  if (!parsed.success) fail(400, "Datos de la foto inválidos.");
  const v = parsed.data!;
  const [p] = await db.select().from(singlePhotos).where(eq(singlePhotos.id, photoId));
  if (!p) fail(404, "La foto no existe.");
  const s = await one(db, p!.singleId);
  const geometry = v.crop !== undefined || v.rotation !== undefined;
  const crop: Crop | null | undefined = v.crop === undefined ? undefined : sanitizeCrop(v.crop);
  const lowResolution = crop && p!.width && p!.height ? Math.min(p!.width * crop.w, p!.height * crop.h) < LOW_RES_SIDE : undefined;
  await db.update(singlePhotos).set({
    ...(v.authorized !== undefined ? { authorized: v.authorized } : {}), ...(v.photoSource ? { photoSource: v.photoSource } : {}), ...(v.view ? { view: v.view } : {}),
    ...(crop !== undefined ? { crop } : {}), ...(v.rotation !== undefined ? { rotation: v.rotation } : {}), ...(lowResolution !== undefined ? { lowResolution } : {}),
    ...(geometry ? { publicSrc: null } : {}), ...(v.main ? { position: Math.min(0, ...s.photos.map((x) => x.position)) - 1 } : {}),
  }).where(eq(singlePhotos.id, photoId));
  if (s.row.status === "publicado" || s.row.status === "reservado") await ensurePublicPhotos(db, await one(db, s.row.id), actor);
  return { id: photoId };
}

/**
 * «Recortar con IA» (solo cuando el dueño lo pide): la IA ubica la cápsula o la carta en la foto original y se guarda ese recuadro y el giro.
 * Con `singleId` usa la foto principal. Si no encuentra el producto, no cambia nada y lo avisa. El recorte manual sigue disponible.
 */
export async function autoCropPhoto(db: Db, target: { photoId?: number; singleId?: string }, actor: Actor, opts: { force?: boolean; preview?: boolean } = {}) {
  let photoId = target.photoId;
  if (!photoId && target.singleId) {
    const s = await one(db, target.singleId);
    const main = [...s.photos].sort((a, b) => a.position - b.position || a.id - b.id)[0];
    if (!main) fail(409, "Esta carta no tiene foto.");
    photoId = main!.id;
  }
  const [p] = await db.select().from(singlePhotos).where(eq(singlePhotos.id, photoId ?? 0));
  if (!p) fail(404, "La foto no existe.");
  const bytes = await photoBytes(p!);
  if (!bytes) fail(404, "No se encontró el archivo original de la foto.");
  const { detectCrop, CropError } = await import("@/features/ia/recorte");
  let r;
  try { r = await detectCrop(db, bytes!, { refId: p!.singleId, actorEmail: actor.email, force: opts.force }); }
  catch (e) { if (e instanceof CropError) fail(e.status, e.message); throw e; }
  if (r!.crop && !opts.preview) await updatePhoto(db, p!.id, { crop: r!.crop, rotation: r!.rotation }, actor);
  return { photoId: p!.id, singleId: p!.singleId, crop: r!.crop, rotation: r!.rotation, applied: Boolean(r!.crop) && !opts.preview, note: r!.note, model: r!.model, cached: r!.cached };
}

export async function deletePhoto(db: Db, photoId: number) {
  const [p] = await db.select().from(singlePhotos).where(eq(singlePhotos.id, photoId));
  if (!p) fail(404, "La foto no existe.");
  const s = await one(db, p!.singleId);
  if ((s.row.status === "publicado" || s.row.status === "reservado") && s.photos.filter((x) => x.authorized && x.id !== photoId).length === 0)
    fail(409, "Es la única foto publicada: subí otra antes de quitarla o volvé la carta a borrador.");
  await db.delete(singlePhotos).where(eq(singlePhotos.id, photoId));
  return { id: photoId };
}

/** Original privado (o la vista previa recortada) para el panel. */
export async function photoForAdmin(db: Db, photoId: number, mode: "original" | "vista"): Promise<{ data: Buffer; mime: string } | null> {
  const [p] = await db.select().from(singlePhotos).where(eq(singlePhotos.id, photoId));
  if (!p) return null;
  const bytes = await photoBytes(p);
  if (!bytes) return null;
  if (mode === "original") return { data: bytes, mime: p.mime };
  const { prepareStoreImage } = await import("./fotos");
  const out = await prepareStoreImage(bytes, { crop: sanitizeCrop(p.crop), rotation: p.rotation ?? 0 });
  return { data: out.data, mime: "image/jpeg" };
}
