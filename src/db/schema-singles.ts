import { bigint, boolean, check, index, integer, jsonb, pgTable, real, text, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { costPurchaseItems, costPurchases } from "./schema-pedidos";

const ms = (name: string) => bigint(name, { mode: "number" });

/**
 * Singles (cartas individuales, gradeadas o no). Cada fila es UN ejemplar físico: aunque haya dos cartas idénticas, cada una tiene su fila,
 * sus fotos, su certificación, su costo, su precio y su estado. La cadena persistente es
 * compra (`purchase_id`) → renglón (`item_id`) → unidad (`unit_index`) → single (`id`) → producto de la tienda (`product_id` = `single-<id>`) → venta (`sale_lines.product_id`).
 *
 * `status` guarda la INTENCIÓN del dueño: borrador · publicado · reservado · excluido. Los estados «próximamente» (publicado y todavía sin llegar) y
 * «vendido» (con una venta vigente) se DERIVAN en `src/features/singles/estado.ts`: así anular una venta o registrar una recepción los actualiza solos.
 *
 * Datos privados (nunca se publican): `supplier_text`, costos de la compra, `reserved_for`, notas y el original de cada foto.
 */
export const singleUnits = pgTable("single_units", {
  id: text("id").primaryKey(),
  productId: text("product_id").notNull(),
  /** compra = sale de un renglón de compra · fotos = creado desde fotos sueltas (sin compra registrada). */
  source: text("source").notNull(),
  purchaseId: text("purchase_id").references(() => costPurchases.id),
  itemId: integer("item_id").references(() => costPurchaseItems.id, { onDelete: "set null" }),
  /** Qué unidad del renglón (1…cantidad). Único por renglón: reejecutar la creación no duplica. */
  unitIndex: integer("unit_index"),
  status: text("status").notNull().default("borrador"),

  franchise: text("franchise"),
  characterName: text("character_name"),
  cardName: text("card_name"),
  setName: text("set_name"),
  setCode: text("set_code"),
  cardNumber: text("card_number"),
  rarity: text("rarity"),
  year: integer("year"),
  /** ja · en · es · zh · zh-TW · ko · otro (null = sin dato). */
  language: text("language"),
  variant: text("variant"),
  illustrationType: text("illustration_type"),
  /** PSA · BGS · CGC · PCG · TAG · otra · sin_gradear (null = sin dato). */
  grader: text("grader"),
  graderOther: text("grader_other"),
  /** Calificación tal como figura (texto: «10», «9.5», «10+»). */
  grade: text("grade"),
  /** Etiqueta especial: «Black Label», «Pristine», «Gem Mint»… */
  gradeLabel: text("grade_label"),
  labelType: text("label_type"),
  certNumber: text("cert_number"),
  conditionNote: text("condition_note"),
  /** Por campo: { confidence: alta|media|baja, source: ia|dueno|proveedor, confirmed: boolean }. Lo dudoso NO es dato confirmado. */
  fieldsMeta: jsonb("fields_meta").notNull().default({}),

  /** Descripción original del proveedor (PRIVADA: solo panel). */
  supplierText: text("supplier_text"),
  /** Título manual del dueño (null = se arma solo con los datos confirmados). */
  customTitle: text("custom_title"),
  customDescription: text("custom_description"),
  slug: text("slug").notNull(),
  sku: text("sku").notNull(),
  priceUsdMinor: ms("price_usd_minor"),
  /** Precio sugerido (centavos de USD) que trae la planilla de importación. Solo orienta: nunca se usa como precio de venta sin que el dueño lo elija. */
  suggestedPriceUsdMinor: ms("suggested_price_usd_minor"),
  /** Solo singles creados desde fotos (sin compra): costo cargado a mano, en centavos de USD. */
  manualCostUsdMinor: ms("manual_cost_usd_minor"),
  /** Nota privada de reserva (comprador, contacto). */
  reservedFor: text("reserved_for"),
  reservedAt: ms("reserved_at"),
  /** Llegada confirmada a mano (compras sin seguimiento de despacho). */
  receivedAt: ms("received_at"),
  excludedReason: text("excluded_reason"),

  /** sin_analizar · analizado · error */
  aiStatus: text("ai_status").notNull().default("sin_analizar"),
  aiError: text("ai_error"),
  aiModel: text("ai_model"),
  aiAnalyzedAt: ms("ai_analyzed_at"),
  aiNotes: text("ai_notes"),

  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  updatedAt: ms("updated_at").notNull(),
  publishedAt: ms("published_at"),
}, (t) => [
  uniqueIndex("single_units_product_unique").on(t.productId),
  uniqueIndex("single_units_slug_unique").on(t.slug),
  uniqueIndex("single_units_sku_unique").on(t.sku),
  uniqueIndex("single_units_item_unit_unique").on(t.itemId, t.unitIndex),
  index("single_units_purchase_idx").on(t.purchaseId),
  index("single_units_cert_idx").on(t.grader, t.certNumber),
  check("single_units_status_check", sql`${t.status} in ('borrador', 'publicado', 'reservado', 'excluido')`),
  check("single_units_source_check", sql`${t.source} in ('compra', 'fotos')`),
  check("single_units_ai_check", sql`${t.aiStatus} in ('sin_analizar', 'analizado', 'error')`),
  check("single_units_product_check", sql`${t.productId} = 'single-' || ${t.id}`),
  check("single_units_compra_check", sql`${t.source} <> 'compra' or (${t.purchaseId} is not null and ${t.unitIndex} is not null and ${t.unitIndex} > 0)`),
  check("single_units_price_check", sql`${t.priceUsdMinor} is null or ${t.priceUsdMinor} > 0`),
]);

/**
 * Fotos de cada single. El ORIGINAL vive siempre en el almacén PRIVADO (`private_key`, mismo almacén que los comprobantes) y nunca se publica.
 * Lo que ve la tienda es un archivo NUEVO (`public_src`, almacén público de fotos) preparado con recorte/rotación/encuadre geométrico, sin metadatos.
 * Una foto del proveedor (`proveedor_referencia`) no se publica mientras el dueño no confirme que puede usarla (`authorized`).
 */
export const singlePhotos = pgTable("single_photos", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  singleId: text("single_id").notNull().references(() => singleUnits.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  /** frente · reverso · detalle */
  view: text("view").notNull().default("frente"),
  /** renglon (foto del renglón de la compra) · adjunto (adjunto de la compra) · subida (subida desde Singles) */
  origin: text("origin").notNull(),
  /** proveedor_referencia · foto_propia */
  photoSource: text("photo_source").notNull(),
  privateKey: text("private_key").notNull(),
  /** Se completan al analizar o al subir (una foto referenciada desde la compra todavía no se leyó). */
  sha256: text("sha256"),
  width: integer("width"),
  height: integer("height"),
  mime: text("mime").notNull(),
  /** Recuadro del artículo dentro de la foto, fracciones 0–1 { x, y, w, h }. */
  crop: jsonb("crop"),
  /** Rotación aplicada para enderezar (grados, sentido horario). */
  rotation: real("rotation").notNull().default(0),
  publicSrc: text("public_src"),
  publicWidth: integer("public_width"),
  publicHeight: integer("public_height"),
  /** Apta para la tienda: foto propia, o del proveedor con permiso confirmado por el dueño. */
  authorized: boolean("authorized").notNull().default(false),
  lowResolution: boolean("low_resolution").notNull().default(false),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
}, (t) => [
  index("single_photos_single_idx").on(t.singleId, t.position),
  check("single_photos_view_check", sql`${t.view} in ('frente', 'reverso', 'detalle')`),
  check("single_photos_origin_check", sql`${t.origin} in ('renglon', 'adjunto', 'subida')`),
  check("single_photos_source_check", sql`${t.photoSource} in ('proveedor_referencia', 'foto_propia')`),
]);
