import { sql } from "drizzle-orm";
import { bigint, boolean, check, index, integer, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { accountingExpenses, sales } from "./schema";
import { shipments } from "./schema-pedidos";

/**
 * Despachos por renglón, comprobantes, cobros de ventas y cuentas propias (migración 0030).
 * Nada de esto reemplaza registros anteriores: las ventas, pagos de pedidos, gastos y tramos de importación siguen siendo la fuente.
 * Los registros anteriores se leen tal como estaban (una venta sin cobros registrados se considera cobrada al registrarla, como hasta ahora).
 */
const ms = (name: string) => bigint(name, { mode: "number" });

/** Operación de armado de despacho por renglones: un doble clic, otra pestaña o un reintento con la misma clave no vuelve a asignar unidades. */
export const importDispatchOperations = pgTable("import_dispatch_operations", {
  operationKey: text("operation_key").primaryKey(),
  contentHash: text("content_hash").notNull(),
  shipmentId: text("shipment_id").notNull().references(() => shipments.id),
  quantity: integer("quantity").notNull(),
  createdAt: ms("created_at").notNull(),
  actorEmail: text("actor_email").notNull(),
});

/** Cuentas propias (banco, efectivo, billetera). Cada una tiene una sola moneda. El saldo inicial es opcional y queda registrado. */
export const accountingAccounts = pgTable("accounting_accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  currency: text("currency").notNull(),
  kind: text("kind").notNull(),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
  openingMinor: ms("opening_minor").notNull().default(0),
  openingAt: ms("opening_at"),
  createdAt: ms("created_at").notNull(),
}, (t) => [check("accounting_accounts_currency_check", sql`${t.currency} in ('ARS', 'USD')`)]);

/** Venta con cobro en partes: desde que tiene plan, lo cobrado sale de `sale_payments` y no del total de la venta. */
export const saleCollectionPlans = pgTable("sale_collection_plans", {
  saleId: text("sale_id").primaryKey().references(() => sales.id),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
});

/** Cobros de una venta (seña, saldo). Se anulan con constancia; nunca se borran. Registrar un comprobante no crea cobros. */
export const salePayments = pgTable("sale_payments", {
  id: text("id").primaryKey(),
  saleId: text("sale_id").notNull().references(() => sales.id),
  kind: text("kind").notNull(),
  /** Equivalente contable en ARS. */
  amountMinor: ms("amount_minor").notNull(),
  currency: text("currency").notNull().default("ARS"),
  amountUsdMinor: ms("amount_usd_minor"),
  exchangeRate10k: ms("exchange_rate_10k"),
  accountId: text("account_id").references(() => accountingAccounts.id),
  method: text("method").notNull(),
  paidAt: ms("paid_at").notNull(),
  note: text("note"),
  status: text("status").notNull().default("confirmado"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  voidedAt: ms("voided_at"),
  voidedByEmail: text("voided_by_email"),
  voidReason: text("void_reason"),
}, (t) => [index("sale_payments_sale_idx").on(t.saleId), check("sale_payments_amount_check", sql`${t.amountMinor} > 0`)]);

/**
 * Comprobantes asociados a una venta. `externo` = emitido por otro medio (se registra su tipo y número tal cual).
 * `interno` = documento interno imprimible SIN validez fiscal (numeración propia DI-…). No hay integración fiscal: no se generan CAE ni numeración fiscal.
 */
export const saleDocuments = pgTable("sale_documents", {
  id: text("id").primaryKey(),
  saleId: text("sale_id").notNull().references(() => sales.id),
  origin: text("origin").notNull(),
  docType: text("doc_type").notNull(),
  number: text("number").notNull(),
  issuer: text("issuer"),
  issuedAt: ms("issued_at").notNull(),
  amountMinor: ms("amount_minor").notNull(),
  currency: text("currency").notNull().default("ARS"),
  note: text("note"),
  status: text("status").notNull().default("vigente"),
  replacesId: text("replaces_id"),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  voidedAt: ms("voided_at"),
  voidedByEmail: text("voided_by_email"),
  voidReason: text("void_reason"),
}, (t) => [
  index("sale_documents_sale_idx").on(t.saleId),
  uniqueIndex("sale_documents_one_active").on(t.saleId).where(sql`${t.status} = 'vigente'`),
  check("sale_documents_origin_check", sql`${t.origin} in ('externo', 'interno')`),
]);

/** Transferencias entre cuentas propias: mueven saldos, no son ingreso ni gasto. Si las monedas difieren, cada lado guarda su importe. */
export const accountTransfers = pgTable("account_transfers", {
  id: text("id").primaryKey(),
  fromAccountId: text("from_account_id").notNull().references(() => accountingAccounts.id),
  toAccountId: text("to_account_id").notNull().references(() => accountingAccounts.id),
  amountFromMinor: ms("amount_from_minor").notNull(),
  amountToMinor: ms("amount_to_minor").notNull(),
  occurredAt: ms("occurred_at").notNull(),
  note: text("note"),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  voidedAt: ms("voided_at"),
  voidedByEmail: text("voided_by_email"),
  voidReason: text("void_reason"),
}, (t) => [check("account_transfers_amount_check", sql`${t.amountFromMinor} > 0 and ${t.amountToMinor} > 0 and ${t.fromAccountId} <> ${t.toAccountId}`)]);

/** Datos agregados a un gasto ya existente sin tocar su fila: cuenta, observación y moneda original. */
export const expenseDetails = pgTable("expense_details", {
  expenseId: text("expense_id").primaryKey().references(() => accountingExpenses.id),
  accountId: text("account_id").references(() => accountingAccounts.id),
  note: text("note"),
  currency: text("currency").notNull().default("ARS"),
  amountUsdMinor: ms("amount_usd_minor"),
  exchangeRate10k: ms("exchange_rate_10k"),
  /** Tarjeta con la que se pagó (alias), para conciliar contra su resumen. */
  cardId: text("card_id").references(() => cardAccounts.id),
});

/* ---------- Conciliación de tarjeta por ciclo ----------
 * Importar, confirmar o vincular un cargo SOLO modifica la conciliación: no crea gastos, no mueve caja ni cambia costos o saldos.
 * Un gasto se crea únicamente con la acción explícita «Registrar este gasto» (idempotente por cargo).
 * De la tarjeta se guardan alias y, opcionalmente, los últimos cuatro dígitos: nunca el número completo ni códigos de seguridad. */
export const cardAccounts = pgTable("card_accounts", {
  id: text("id").primaryKey(),
  alias: text("alias").notNull(),
  last4: text("last4"),
  createdAt: ms("created_at").notNull(),
}, (t) => [check("card_accounts_last4_check", sql`${t.last4} is null or ${t.last4} ~ '^[0-9]{4}$'`)]);

export const cardCycles = pgTable("card_cycles", {
  id: text("id").primaryKey(),
  cardId: text("card_id").notNull().references(() => cardAccounts.id),
  startsOn: text("starts_on").notNull(),
  endsOn: text("ends_on").notNull(),
  /** Totales informados por el resumen (opcionales), para detectar capturas faltantes. */
  reportedArsMinor: ms("reported_ars_minor"),
  reportedUsdMinor: ms("reported_usd_minor"),
  note: text("note"),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
}, (t) => [index("card_cycles_card_idx").on(t.cardId)]);

/** Capturas o archivos del resumen, en almacenamiento PRIVADO. */
export const cardCycleFiles = pgTable("card_cycle_files", {
  id: text("id").primaryKey(),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  storageKey: text("storage_key").notNull().unique(),
  filename: text("filename").notNull(),
  contentType: text("content_type").notNull(),
  bytes: integer("bytes").notNull(),
  sha256: text("sha256").notNull(),
  createdAt: ms("created_at").notNull(),
}, (t) => [uniqueIndex("card_cycle_files_dup").on(t.cycleId, t.sha256)]);

/** Importaciones de filas (tabla pegada o CSV). La huella del contenido avisa si se vuelve a importar lo mismo. */
export const cardImports = pgTable("card_imports", {
  id: text("id").primaryKey(),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  fileId: text("file_id").references(() => cardCycleFiles.id),
  contentHash: text("content_hash").notNull(),
  rows: integer("rows").notNull(),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
}, (t) => [index("card_imports_cycle_idx").on(t.cycleId)]);

export const cardCharges = pgTable("card_charges", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  importId: text("import_id").notNull().references(() => cardImports.id),
  /** consumo | cuota | devolucion | impuesto | comision | saldo_anterior | pago */
  kind: text("kind").notNull(),
  occurredOn: text("occurred_on").notNull(),
  postedOn: text("posted_on"),
  description: text("description").notNull(),
  merchant: text("merchant"),
  installmentNo: integer("installment_no"),
  installmentTotal: integer("installment_total"),
  /** Importe firmado en centavos de su moneda: devoluciones y pagos son negativos. */
  amountMinor: ms("amount_minor").notNull(),
  currency: text("currency").notNull(),
  personal: boolean("personal").notNull().default(false),
  note: text("note"),
  /** Fila descartada por duplicada (queda como historia). */
  discardedAt: ms("discarded_at"),
  discardReason: text("discard_reason"),
  /** Gasto creado expresamente desde este cargo («Registrar este gasto»). */
  createdExpenseId: text("created_expense_id").unique().references(() => accountingExpenses.id),
  createdAt: ms("created_at").notNull(),
}, (t) => [index("card_charges_cycle_idx").on(t.cycleId), check("card_charges_currency_check", sql`${t.currency} in ('ARS', 'USD')`)]);

/** Decisiones sobre vínculos cargo ↔ gasto. Una línea de tarjeta tiene como máximo UN vínculo confirmado vigente. */
export const cardMatches = pgTable("card_matches", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  chargeId: integer("charge_id").notNull().references(() => cardCharges.id),
  expenseId: text("expense_id").notNull().references(() => accountingExpenses.id),
  /** confirmado | rechazado */
  decision: text("decision").notNull(),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
  undoneAt: ms("undone_at"),
}, (t) => [
  uniqueIndex("card_matches_one_confirmed").on(t.chargeId).where(sql`${t.decision} = 'confirmado' and ${t.undoneAt} is null`),
  index("card_matches_cycle_idx").on(t.cycleId),
]);

/* ---------- Lectura automática con IA (migración 0036) ----------
 * El dueño manda a leer una captura o PDF ya guardado en el almacén privado; el proveedor (Claude Haiku 5.5, de Anthropic) devuelve PROPUESTAS.
 * Una propuesta no es un cargo ni un gasto: no toca la conciliación, la caja, los costos ni los saldos hasta que el dueño la confirma.
 * Al confirmar se crea el cargo en el ciclo (con la marca «personal» si no es del negocio) y, solo si tildó «Figura en costos»,
 * el gasto con el circuito existente e idempotente («Registrar este gasto»). */
export const cardAiReadings = pgTable("card_ai_readings", {
  id: text("id").primaryKey(),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  fileId: text("file_id").notNull().references(() => cardCycleFiles.id),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  /** ok | error */
  status: text("status").notNull(),
  error: text("error"),
  /** Observaciones generales del lector (por ejemplo «la captura está cortada»). */
  notes: text("notes"),
  /** Totales que el lector vio impresos en el resumen (para avisar si faltan filas). */
  statementTotalArsMinor: ms("statement_total_ars_minor"),
  statementTotalUsdMinor: ms("statement_total_usd_minor"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  /** Lectura reemplazada por otra del mismo archivo: sus propuestas pendientes quedan descartadas. */
  supersededAt: ms("superseded_at"),
  createdAt: ms("created_at").notNull(),
  createdByEmail: text("created_by_email").notNull(),
}, (t) => [
  index("card_ai_readings_cycle_idx").on(t.cycleId),
  check("card_ai_readings_status_check", sql`${t.status} in ('ok', 'error')`),
]);

export const cardAiProposals = pgTable("card_ai_proposals", {
  id: integer("id").primaryKey().generatedByDefaultAsIdentity(),
  readingId: text("reading_id").notNull().references(() => cardAiReadings.id),
  cycleId: text("cycle_id").notNull().references(() => cardCycles.id),
  position: integer("position").notNull(),
  /** consumo | cuota | devolucion | impuesto | comision | saldo_anterior | pago (como card_charges) */
  kind: text("kind").notNull(),
  occurredOn: text("occurred_on"),
  postedOn: text("posted_on"),
  description: text("description").notNull(),
  merchant: text("merchant"),
  installmentNo: integer("installment_no"),
  installmentTotal: integer("installment_total"),
  /** Importe firmado en centavos (null si el lector no pudo leerlo: nunca se completa por aproximación). */
  amountMinor: ms("amount_minor"),
  currency: text("currency").notNull(),
  /** alta | media | baja */
  confidence: text("confidence").notNull(),
  doubt: text("doubt"),
  /** Sugerencia del lector (el dueño decide). */
  suggestedCategory: text("suggested_category"),
  /** pendiente | confirmada | descartada */
  status: text("status").notNull().default("pendiente"),
  business: boolean("business"),
  inCosts: boolean("in_costs"),
  category: text("category"),
  chargeId: integer("charge_id").unique().references(() => cardCharges.id),
  expenseId: text("expense_id").references(() => accountingExpenses.id),
  discardReason: text("discard_reason"),
  decidedAt: ms("decided_at"),
  decidedByEmail: text("decided_by_email"),
}, (t) => [
  index("card_ai_proposals_cycle_idx").on(t.cycleId),
  uniqueIndex("card_ai_proposals_position").on(t.readingId, t.position),
  check("card_ai_proposals_currency_check", sql`${t.currency} in ('ARS', 'USD')`),
  check("card_ai_proposals_status_check", sql`${t.status} in ('pendiente', 'confirmada', 'descartada')`),
  check("card_ai_proposals_confidence_check", sql`${t.confidence} in ('alta', 'media', 'baja')`),
  check("card_ai_proposals_costs_check", sql`${t.inCosts} is not true or ${t.business} is true`),
]);
