import { bigint, check, index, integer, jsonb, pgTable, real, text, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { costPurchaseItems, costPurchases } from "./schema-pedidos";

const ms = (name: string) => bigint(name, { mode: "number" });

/**
 * Fotos por renglón de compra (Agente 1 produce, Agente 3 consume; contrato en `docs/CONTRATOS-IA-SINGLES.md`, sección 3).
 *
 * - `role = 'captura'`: captura COMPLETA del proveedor (pedido de Taobao, lista de WhatsApp, factura…). Siempre PRIVADA: solo sale por
 *   `GET /api/admin/compras/fotos/[mediaId]` (administrador). Una fila por renglón que aparece en esa captura (el archivo se guarda una sola vez).
 * - `role = 'producto'`: recorte del artículo dentro de la captura (`crop` en fracciones 0–1) o foto propia subida desde el detalle de la compra.
 * - `unit_index`: 1…cantidad del renglón cuando la foto es de un ejemplar (cartas gradeadas: una foto por ejemplar); null = todo el renglón.
 * - `ai_data`: lo que la IA leyó del renglón (nombres, variante, calificación…), todo opcional. Nunca datos personales.
 * Idempotente: mismo renglón + rol + sha256 + unidad no se repite (reintentos y reanálisis no duplican).
 */
export const costPurchaseItemMedia = pgTable("cost_purchase_item_media", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  purchaseId: text("purchase_id").notNull().references(() => costPurchases.id, { onDelete: "cascade" }),
  itemId: integer("item_id").notNull().references(() => costPurchaseItems.id, { onDelete: "cascade" }),
  unitIndex: integer("unit_index"),
  /** captura | producto */
  role: text("role").notNull(),
  /** Nombre del archivo en el almacén PRIVADO (`src/server/receipt-store.ts`). */
  storageKey: text("storage_key").notNull(),
  sha256: text("sha256").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  mime: text("mime").notNull(),
  /** Recuadro del artículo dentro de la captura: { x, y, w, h } en fracciones 0–1. */
  crop: jsonb("crop").$type<{ x: number; y: number; w: number; h: number } | null>(),
  /** proveedor_referencia | foto_propia */
  source: text("source").notNull(),
  aiData: jsonb("ai_data").$type<Record<string, unknown> | null>(),
  /** Captura de origen del recorte (otra fila de esta tabla), si existe. */
  captureSha256: text("capture_sha256"),
  /** Confianza del recuadro que dio la IA (0–1), informativa. */
  cropScore: real("crop_score"),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
}, (t) => [
  index("cost_purchase_item_media_purchase_idx").on(t.purchaseId),
  index("cost_purchase_item_media_item_idx").on(t.itemId),
  uniqueIndex("cost_purchase_item_media_once").on(t.itemId, t.role, t.sha256, sql`coalesce(${t.unitIndex}, 0)`),
  check("cost_purchase_item_media_role", sql`${t.role} in ('captura', 'producto')`),
  check("cost_purchase_item_media_source", sql`${t.source} in ('proveedor_referencia', 'foto_propia')`),
  check("cost_purchase_item_media_unit", sql`${t.unitIndex} is null or ${t.unitIndex} > 0`),
]);
