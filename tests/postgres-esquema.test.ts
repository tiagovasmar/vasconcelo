import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TABLES } from "@/db/portable";
import { buildLegacySqlite } from "./helpers/legacy-sqlite";
import { openTestDb } from "./helpers/pg";

/**
 * El esquema PostgreSQL debe ser EQUIVALENTE al SQLite original: mismas tablas, mismas columnas, mismas claves únicas, relaciones (con su borrado en cascada)
 * e índices. Se compara contra el SQLite que se arma de verdad con las migraciones originales (`drizzle-sqlite-legacy/`).
 */
let dir: string;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "esquema-")); });
// En Windows el archivo SQLite puede seguir tomado un instante: no borrar la carpeta temporal no es una falla del esquema.
afterAll(() => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* carpeta temporal del sistema */ } });

const NUEVAS = ["assistant_questions", "sales", "sale_lines", "stock_movements", "inquiry_events", "inquiry_sales", "restock_alerts", "order_tracks", "order_events", "order_payments", "payment_receipts", "order_incidents", "order_refunds", "shipments", "shipment_items", "line_deliveries", "marketing_exports", "notification_outbox", "cost_purchases", "cost_purchase_items", "cost_expenses", "cost_expense_shares", "applied_costs", "sale_commissions", "wholesale_tiers", "accounting_expenses", "storefront_visits",
  "import_allocations", "import_parcels", "import_receipts", "import_documents", "import_disbursements", "import_reservations", "wholesale_order_costs",
  // tandas de noviembre y diciembre de 2026 (clientes, promociones, cobros, contabilidad, tarjeta, despachos, atribución)
  "account_transfers", "accounting_accounts", "admin_record_archives", "card_accounts", "card_charges", "card_cycle_files", "card_cycles", "card_imports", "card_matches", "card_ai_readings", "card_ai_proposals",
  "customer_credit_entries", "customers", "expense_details", "import_dispatch_operations", "import_purchase_suggestions", "import_transit_parcels", "internal_articles", "inquiry_attributions", "meta_conversion_events", "meta_order_attributions",
  "order_loss_lines", "order_losses", "promotion_campaigns", "promotion_uses", "sale_collection_plans", "sale_documents", "sale_payments", "wholesale_additions",
  // compras con IA y singles (12/2026)
  "ai_usage", "ai_readings", "cost_purchase_item_media", "single_units", "single_photos", "marketing_campaigns", "marketing_exports", "store_metrics", "inventory_counts", "market_picks"];
// Columnas e índices que la consulta del dueño (migración 0002) agregó a `inquiries`: no existen en el SQLite original.
const COLUMNAS_NUEVAS: Record<string, string[]> = { inquiries: ["contact_phone", "source", "crm_status", "contact_confirmed_at", "lost_reason", "combo_discount_minor", "order_kind", "customer_id", "promotion_discount_minor", "promotions_json"], inquiry_lines: ["base_currency", "combo_units", "combo_discount_minor", "transfer_discount_minor", "pack_size", "addition_id", "promotion_discount_minor"], product_overrides: ["price_ars_minor"] };
const NOT_NULL_NUEVAS: Record<string, string[]> = { inquiries: ["source", "crm_status", "combo_discount_minor", "order_kind", "promotion_discount_minor", "promotions_json"], inquiry_lines: ["combo_units", "combo_discount_minor", "transfer_discount_minor", "promotion_discount_minor"] };
const INDICES_NUEVOS: Record<string, string[]> = { inquiries: ["created_at", "crm_status"] };
// Relaciones agregadas después (clientes, 11/2026) sobre tablas del SQLite original.
const FKS_NUEVAS: Record<string, string[]> = { inquiries: ["customer_id->customers.id:no action"], inquiry_lines: ["addition_id->wholesale_additions.id:no action"] };
const sin = (todo: string[], quitar: string[] = []) => todo.filter((x) => !quitar.includes(x));

describe("esquema PostgreSQL equivalente al SQLite original", () => {
  it("mismas tablas y mismas columnas (nombres)", async () => {
    const lite = buildLegacySqlite(path.join(dir, "legacy.db"));
    const liteTables = (lite.prepare("select name from sqlite_master where type='table' and name not like '\\_\\_%' escape '\\' and name not like 'sqlite_%'").all() as Array<{ name: string }>).map((t) => t.name).sort();
    const db = await openTestDb();
    const pgTables = ((await db.execute(sql`select table_name from information_schema.tables where table_schema='public' order by 1`)) as unknown as Array<{ table_name: string }>).map((r) => r.table_name).sort();
    // Las tablas posteriores a la migración desde SQLite (ventas y movimientos de stock) no existen en el SQLite original: se prueban aparte.
    expect(pgTables.filter((t) => !NUEVAS.includes(t))).toEqual(liteTables);
    expect(TABLES.map((t) => t.name).filter((t) => !NUEVAS.includes(t)).sort()).toEqual(liteTables); // la lista de tablas de respaldo/migración cubre todas
    expect(TABLES.map((t) => t.name).sort()).toEqual(pgTables); // y también las nuevas
    for (const t of liteTables) {
      const liteCols = (lite.prepare(`pragma table_info("${t}")`).all() as Array<{ name: string; notnull: number }>).map((c) => c.name).sort();
      const pgCols = ((await db.execute(sql`select column_name from information_schema.columns where table_schema='public' and table_name=${t}`)) as unknown as Array<{ column_name: string }>).map((c) => c.column_name).sort();
      expect(sin(pgCols, COLUMNAS_NUEVAS[t]), t).toEqual(liteCols);
    }
    lite.close();
  });

  it("mismas columnas obligatorias (NOT NULL) y mismas claves primarias", async () => {
    const lite = buildLegacySqlite(path.join(dir, "legacy2.db"));
    const db = await openTestDb();
    for (const t of TABLES.map((x) => x.name).filter((n) => !NUEVAS.includes(n))) {
      const info = lite.prepare(`pragma table_info("${t}")`).all() as Array<{ name: string; notnull: number; pk: number }>;
      const liteNotNull = info.filter((c) => c.notnull === 1 || c.pk > 0).map((c) => c.name).sort();
      const pgNotNull = ((await db.execute(sql`select column_name from information_schema.columns where table_schema='public' and table_name=${t} and is_nullable='NO'`)) as unknown as Array<{ column_name: string }>).map((c) => c.column_name).sort();
      expect(sin(pgNotNull, NOT_NULL_NUEVAS[t]), `NOT NULL de ${t}`).toEqual(liteNotNull);
      const pk = ((await db.execute(sql`select a.attname from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) where i.indrelid=${`public."${t}"`}::regclass and i.indisprimary`)) as unknown as Array<{ attname: string }>).map((r) => r.attname).sort();
      expect(pk, `PK de ${t}`).toEqual(info.filter((c) => c.pk > 0).map((c) => c.name).sort());
    }
    lite.close();
  });

  it("mismas claves únicas, índices y relaciones con borrado en cascada", async () => {
    const lite = buildLegacySqlite(path.join(dir, "legacy3.db"));
    const db = await openTestDb();
    for (const t of TABLES.map((x) => x.name).filter((n) => !NUEVAS.includes(n))) {
      const idx = lite.prepare(`pragma index_list("${t}")`).all() as Array<{ name: string; unique: number; origin: string }>;
      const liteIdx = idx.filter((i) => i.origin !== "pk").map((i) => ({ cols: (lite.prepare(`pragma index_info("${i.name}")`).all() as Array<{ name: string }>).map((c) => c.name).join(","), unique: i.unique === 1 })).sort((a, b) => a.cols.localeCompare(b.cols));
      const pgRows = (await db.execute(sql`select i.indisunique as uniq, array_to_string(array(select a.attname from unnest(i.indkey) with ordinality k(n,o) join pg_attribute a on a.attrelid=i.indrelid and a.attnum=k.n order by k.o), ',') as cols from pg_index i where i.indrelid=${`public."${t}"`}::regclass and not i.indisprimary`)) as unknown as Array<{ uniq: boolean; cols: string }>;
      const pgIdx = pgRows.filter((r) => !(INDICES_NUEVOS[t] ?? []).includes(r.cols)).map((r) => ({ cols: r.cols, unique: r.uniq })).sort((a, b) => a.cols.localeCompare(b.cols));
      expect(pgIdx, `índices de ${t}`).toEqual(liteIdx);
      const fks = (lite.prepare(`pragma foreign_key_list("${t}")`).all() as Array<{ from: string; table: string; to: string; on_delete: string }>).map((f) => `${f.from}->${f.table}.${f.to}:${f.on_delete.toLowerCase()}`).sort();
      const pgFks = ((await db.execute(sql`select kcu.column_name as c, ccu.table_name as t, ccu.column_name as r, rc.delete_rule as d from information_schema.table_constraints tc join information_schema.key_column_usage kcu on kcu.constraint_name=tc.constraint_name join information_schema.constraint_column_usage ccu on ccu.constraint_name=tc.constraint_name join information_schema.referential_constraints rc on rc.constraint_name=tc.constraint_name where tc.constraint_type='FOREIGN KEY' and tc.table_name=${t} and tc.table_schema='public'`)) as unknown as Array<{ c: string; t: string; r: string; d: string }>).map((f) => `${f.c}->${f.t}.${f.r}:${f.d.toLowerCase()}`).sort();
      expect(sin(pgFks, FKS_NUEVAS[t]), `relaciones de ${t}`).toEqual(fks);
    }
    lite.close();
  });

  it("los tiempos en milisegundos y los importes caben (bigint) y la identidad es por defecto (admite ids explícitos)", async () => {
    const db = await openTestDb();
    const types = ((await db.execute(sql`select table_name||'.'||column_name as c, data_type as t from information_schema.columns where table_schema='public' and (column_name like '%_at' or column_name like '%minor' or column_name like '%10k') and table_name not in ('user','session','account','verification')`)) as unknown as Array<{ c: string; t: string }>);
    const bad = types.filter((x) => x.t !== "bigint" && !x.c.startsWith("inquiry_lines.unit_price_usd_minor") && !x.c.startsWith("product_overrides.price_usd_minor") && !x.c.startsWith("sale_lines.catalog_price_usd_minor") && !x.c.startsWith("wholesale_tiers.unit_price_usd_minor"));
    expect(bad).toEqual([]);
    const idt = ((await db.execute(sql`select table_name as t, is_identity as i, identity_generation as g from information_schema.columns where table_schema='public' and is_identity='YES' order by 1`)) as unknown as Array<{ t: string; g: string }>);
    expect(idt.map((x) => x.t)).toEqual(["ai_usage", "applied_costs", "card_ai_proposals", "card_charges", "card_matches", "cost_expenses", "cost_purchase_item_media", "cost_purchase_items", "fx_log", "import_allocations", "import_parcels", "import_purchase_suggestions", "import_transit_parcels", "inquiry_events", "inquiry_lines", "inquiry_sales", "line_deliveries", "marketing_exports", "notification_outbox", "order_events", "order_loss_lines", "product_audit", "sale_commissions", "sale_lines", "shipment_items", "single_photos", "stock_movements"]);
    expect(idt.every((x) => x.g === "BY DEFAULT")).toBe(true);
  });
});
