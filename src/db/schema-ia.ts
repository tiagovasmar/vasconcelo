import { bigint, check, index, integer, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ms = (name: string) => bigint(name, { mode: "number" });

/**
 * Consumo de IA por operación (compras con fotos, singles, conciliación). Solo se agrega; nunca guarda imágenes ni textos de las capturas.
 * `cost_micro_usd` es una ESTIMACIÓN con la tabla de precios de `src/features/ia/modelo.ts`.
 */
export const aiUsage = pgTable("ai_usage", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  /** compras_fotos | singles_carta | singles_ficha | … */
  feature: text("feature").notNull(),
  model: text("model").notNull(),
  images: integer("images").notNull().default(0),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  costMicroUsd: ms("cost_micro_usd"),
  /** true = se reutilizó una lectura guardada: no se llamó al proveedor. */
  cached: integer("cached").notNull().default(0),
  /** Compra, renglón o single relacionado (texto libre corto). */
  refId: text("ref_id"),
  actorEmail: text("actor_email").notNull(),
  createdAt: ms("created_at").notNull(),
}, (t) => [index("ai_usage_feature_idx").on(t.feature, t.createdAt), check("ai_usage_cached_check", sql`${t.cached} in (0, 1)`)]);

/**
 * Lecturas guardadas para no volver a analizar las mismas imágenes con el mismo prompt.
 * `key` = sha256(propósito, versión del prompt, hashes de las imágenes ordenados, extra). El reanálisis manual la ignora y la reemplaza.
 */
export const aiReadings = pgTable("ai_readings", {
  key: text("key").primaryKey(),
  purpose: text("purpose").notNull(),
  model: text("model").notNull(),
  output: jsonb("output").notNull(),
  createdAt: ms("created_at").notNull(),
}, (t) => [index("ai_readings_purpose_idx").on(t.purpose)]);
