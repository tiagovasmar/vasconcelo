import { bigint, check, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ms = (name: string) => bigint(name, { mode: "number" });

/**
 * Campañas de historias de Instagram (Marketing y contenido). Guardan SOLO la receta: qué productos/singles (ids), en qué orden, con qué plantillas
 * y ajustes visuales, y la cotización y los precios que se usaron al generarlas (para avisar si cambiaron antes de exportar).
 * Nunca guardan imágenes (ni las fotos privadas de proveedor ni las reemplazadas a mano): las historias se vuelven a componer en el navegador.
 * Un precio escrito a mano en una historia es una modificación VISUAL: no toca la ficha ni el precio real.
 */
export const marketingCampaigns = pgTable("marketing_campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** borrador | archivada */
  status: text("status").notNull().default("borrador"),
  /** Plantilla principal elegida (o «campana» si se generó la secuencia automática). */
  template: text("template").notNull(),
  /** [{ source: "single" | "producto" | "demo", id }] en el orden elegido. */
  items: jsonb("items").notNull(),
  /** Historias: plantilla, ids de los productos que muestra y ajustes visuales (sin imágenes). */
  stories: jsonb("stories").notNull(),
  /** Ajustes generales: modo de precio, orden, no repetir, destacados, Instagram, web. */
  settings: jsonb("settings").notNull(),
  /** Cotización usada (× 10.000) y su fecha; null = sin cotización utilizable (pesos pendientes). */
  fxRate10k: ms("fx_rate10k"),
  fxAsOf: ms("fx_as_of"),
  /** Precios de catálogo usados: { [id]: { usdMinor, arsMinor } }. */
  prices: jsonb("prices").notNull(),
  duplicatedFrom: text("duplicated_from"),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  updatedAt: ms("updated_at").notNull(),
  updatedByEmail: text("updated_by_email").notNull(),
}, (t) => [
  index("marketing_campaigns_updated_idx").on(t.updatedAt),
  check("marketing_campaigns_status_check", sql`${t.status} in ('borrador', 'archivada')`),
]);

/**
 * Historial de diseños: cada descarga o «compartir» de historias. Solo nombres de archivo, ids y plantillas (nunca la imagen).
 * `final` = exportación definitiva (todas las fotos autorizadas y precios confirmados); false = borrador con marca de agua.
 */
export const marketingExports = pgTable("marketing_exports", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  campaignId: text("campaign_id").references(() => marketingCampaigns.id, { onDelete: "set null" }),
  /** zip | png | compartir */
  kind: text("kind").notNull(),
  fileNames: jsonb("file_names").notNull(),
  itemIds: jsonb("item_ids").notNull(),
  templates: jsonb("templates").notNull(),
  final: integer("final").notNull().default(0),
  /** Hubo precios escritos a mano (modificación visual) confirmados antes de exportar. */
  visualPriceEdits: integer("visual_price_edits").notNull().default(0),
  createdAt: ms("created_at").notNull(),
  actorEmail: text("actor_email").notNull(),
}, (t) => [
  index("marketing_exports_created_idx").on(t.createdAt),
  check("marketing_exports_kind_check", sql`${t.kind} in ('zip', 'png', 'compartir')`),
  check("marketing_exports_final_check", sql`${t.final} in (0, 1)`),
  check("marketing_exports_visual_check", sql`${t.visualPriceEdits} in (0, 1)`),
]);
