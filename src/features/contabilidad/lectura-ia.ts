import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { cardAiProposals, cardAiReadings, cardCharges, cardCycleFiles, cardCycles, cardImports } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { getReceiptStore } from "@/server/receipt-store";
import { chargeKey, distinctCharge, rowFingerprint } from "./card-parse";
import { AI_PROVIDER, CATEGORIES, KINDS, ReaderError, type ReaderOutput, type StatementReader } from "./lector-ia";
import { cardCostInPesos, registerExpenseFromCharge } from "./tarjetas";

/**
 * Bandeja de propuestas leídas con IA.
 * - Leer un archivo SOLO crea propuestas (tablas card_ai_*): no crea cargos, gastos, ni mueve caja, costos o saldos.
 * - Confirmar una propuesta crea el cargo del ciclo (marcado «personal» si no es del negocio).
 * - Para consumos del negocio sin gasto previo se crea el gasto con `registerExpenseFromCharge` (idempotente por cargo).
 */
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const Ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ymdMs = (ymd: string) => Date.parse(`${ymd}T12:00:00-03:00`);
const READABLE = new Set(["image/png", "image/jpeg", "image/webp", "application/pdf", "text/csv", "text/plain"]);
const COST_KINDS = ["consumo", "cuota", "impuesto", "comision"];

/** Nunca se guarda un número de tarjeta completo: cualquier secuencia de 12 o más dígitos se tapa. */
export function redactCardNumbers(s: string) {
  return s.replace(/\d(?:[\s-]?\d){11,}/g, "[número omitido]");
}

/** Importe en texto decimal («12450.50», «-300») a centavos. Cualquier otra forma se rechaza (null): nunca se aproxima. */
export function amountToMinor(text: string | null): number | null {
  if (text === null) return null;
  const t = text.trim();
  const m = /^(-)?(\d{1,12})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const minor = Number(m[2]) * 100 + Number((m[3] ?? "0").padEnd(2, "0"));
  if (minor === 0) return null;
  return m[1] ? -minor : minor;
}

const validDate = (s: string | null) => (s && Ymd.safeParse(s).success && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) ? s : null);
const clip = (s: string | null | undefined, n: number) => (s ? redactCardNumbers(s).trim().slice(0, n) || null : null);

/** Convierte la salida del lector en filas de propuesta, sin inventar: lo dudoso queda vacío y con confianza baja. */
export function normalizeOutput(out: ReaderOutput) {
  return out.rows.slice(0, 300).map((r, position) => {
    const doubts: string[] = r.doubt ? [r.doubt] : [];
    const amountMinor = amountToMinor(r.amount);
    if (r.amount !== null && amountMinor === null) doubts.push(`importe ilegible («${String(r.amount).slice(0, 20)}»)`);
    const occurredOn = validDate(r.occurred_on);
    if (r.occurred_on && !occurredOn) doubts.push("fecha ilegible");
    let installmentNo = r.installment_no, installmentTotal = r.installment_total;
    if (installmentNo === null || installmentTotal === null || installmentNo < 1 || installmentTotal < 1 || installmentNo > installmentTotal || installmentTotal > 99) { installmentNo = null; installmentTotal = null; }
    const description = clip(r.description, 200) ?? "(sin concepto)";
    const incomplete = amountMinor === null || occurredOn === null;
    return {
      position, kind: r.kind, occurredOn, postedOn: validDate(r.posted_on), description, merchant: clip(r.merchant, 120),
      installmentNo, installmentTotal, amountMinor, currency: r.currency,
      confidence: incomplete ? "baja" as const : r.confidence,
      doubt: clip(doubts.join(" · "), 300), suggestedCategory: r.suggested_category,
    };
  });
}

/**
 * «Leer con IA»: manda el archivo (ya guardado en privado) al proveedor y guarda las propuestas.
 * Un archivo ya leído no se vuelve a mandar salvo que el dueño pida «Volver a leer» (force); la lectura anterior queda reemplazada.
 */
export async function readFileWithAi(db: Db, body: unknown, email: string, reader: StatementReader | null) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), fileId: z.string().min(3).max(40), force: z.boolean().optional() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí el archivo a leer.");
  const v = parsed.data;
  if (!reader) throw new SaleError(503, "not_configured", "La lectura con IA no está configurada: falta la clave del proveedor (ANTHROPIC_API_KEY) en Netlify. Podés seguir cargando las filas a mano.");
  const [file] = await db.select().from(cardCycleFiles).where(and(eq(cardCycleFiles.id, v.fileId), eq(cardCycleFiles.cycleId, v.cycleId)));
  if (!file) throw new SaleError(404, "not_found", "El archivo no existe en este ciclo.");
  if (!READABLE.has(file.contentType)) throw new SaleError(415, "unsupported", "Ese tipo de archivo no se puede leer con IA.");
  const [cycle] = await db.select().from(cardCycles).where(eq(cardCycles.id, v.cycleId));
  const current = async () => (await db.select().from(cardAiReadings).where(and(eq(cardAiReadings.fileId, v.fileId), eq(cardAiReadings.status, "ok"), isNull(cardAiReadings.supersededAt))))[0];
  const prior = await current();
  if (prior && !v.force) return { replayed: true, readingId: prior.id };
  const data = await getReceiptStore().get(file.storageKey);
  if (!data) throw new SaleError(404, "not_found", "No encontré el archivo en el almacén privado.");

  const id = `IA-${randomBytes(6).toString("hex").toUpperCase()}`;
  async function checkFile(tx: Parameters<typeof lockKey>[0]) {
    await lockKey(tx, "card-ai-file:" + v.fileId);
    const [live] = await tx.select().from(cardCycleFiles).where(eq(cardCycleFiles.id, v.fileId));
    if (!live || live.createdAt !== file.createdAt) throw new SaleError(409, "order_rule", "El archivo cambió durante la lectura. Volvé a abrir el resumen.");
  }
  const base = { id, cycleId: v.cycleId, fileId: v.fileId, provider: AI_PROVIDER, createdAt: Date.now(), createdByEmail: email };
  let result;
  try {
    result = await reader({ data, contentType: file.contentType, filename: file.filename, cycle: { startsOn: cycle!.startsOn, endsOn: cycle!.endsOn } });
  } catch (e) {
    const message = e instanceof ReaderError ? e.message : "No se pudo leer el archivo con IA. Reintentá o cargá las filas a mano.";
    await db.transaction(async tx => { await checkFile(tx); await tx.insert(cardAiReadings).values({ ...base, model: "—", status: "error", error: message }); });
    throw new SaleError(e instanceof ReaderError && e.code === "not_configured" ? 503 : 502, e instanceof ReaderError && e.code === "not_configured" ? "not_configured" : "provider_error", message);
  }
  const rows = result.output.is_financial_document ? normalizeOutput(result.output) : [];
  const notes = clip([result.output.is_financial_document ? null : "El lector indicó que el archivo no parece un resumen ni un comprobante de gasto.", result.output.notes].filter(Boolean).join(" "), 500);
  return db.transaction(async (tx) => {
    await checkFile(tx);
    const now = Date.now();
    const olds = await tx.select({ id: cardAiReadings.id }).from(cardAiReadings).where(and(eq(cardAiReadings.fileId, v.fileId), isNull(cardAiReadings.supersededAt)));
    if (olds.length && !v.force) {
      const other = await tx.select().from(cardAiReadings).where(and(eq(cardAiReadings.fileId, v.fileId), eq(cardAiReadings.status, "ok"), isNull(cardAiReadings.supersededAt)));
      if (other[0]) return { replayed: true, readingId: other[0].id };
    }
    if (olds.length) {
      const ids = olds.map((o) => o.id);
      await tx.update(cardAiReadings).set({ supersededAt: now }).where(inArray(cardAiReadings.id, ids));
      await tx.update(cardAiProposals).set({ status: "descartada", discardReason: "Reemplazada por una nueva lectura del mismo archivo", decidedAt: now, decidedByEmail: email })
        .where(and(inArray(cardAiProposals.readingId, ids), eq(cardAiProposals.status, "pendiente")));
    }
    await tx.insert(cardAiReadings).values({ ...base, model: result.model.slice(0, 60), status: "ok", notes,
      statementTotalArsMinor: amountToMinor(result.output.statement_total_ars), statementTotalUsdMinor: amountToMinor(result.output.statement_total_usd),
      inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens });
    if (rows.length) await tx.insert(cardAiProposals).values(rows.map((r) => ({ ...r, readingId: id, cycleId: v.cycleId })));
    return { replayed: false, readingId: id, proposals: rows.length };
  });
}

const Decision = z.object({
  cycleId: z.string().min(3).max(40),
  proposalId: z.number().int(),
  business: z.boolean(),
  inCosts: z.boolean().optional(),
  category: z.enum(CATEGORIES).optional().nullable(),
  kind: z.enum(KINDS),
  occurredOn: Ymd,
  description: z.string().trim().min(1, "Falta el concepto.").max(200),
  merchant: z.string().trim().max(120).optional().nullable(),
  installmentNo: z.number().int().min(1).max(99).optional().nullable(),
  installmentTotal: z.number().int().min(1).max(99).optional().nullable(),
  amountMinor: z.number().int().refine((n) => n !== 0, "El importe no puede ser cero."),
  currency: z.enum(["ARS", "USD"]),
  /** Pesos que representa un cargo en dólares (con la cotización del resumen): opcional para compatibilidad con versiones anteriores. */
  arsAmountMinor: z.number().int().positive().optional().nullable(),
  allowDuplicate: z.boolean().optional(),
});

/**
 * Confirmar una propuesta revisada por el dueño.
 * Crea el cargo en el ciclo; si «Figura en costos», además el gasto con el circuito existente («Registrar este gasto»).
 * Repetir la confirmación no duplica nada: el cargo queda atado a la propuesta y el gasto al cargo.
 */
export async function confirmProposal(db: Db, body: unknown, email: string) {
  const parsed = Decision.safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", `${parsed.error.issues[0]?.message ?? "Revisá fecha, concepto e importe"}. Nunca se completa un importe por aproximación: escribilo vos.`);
  const v = { ...parsed.data, inCosts: parsed.data.inCosts ?? parsed.data.business };
  if (/\d{12,}/.test(v.description.replace(/[\s-]/g, ""))) throw new SaleError(400, "invalid_input", "El concepto parece tener un número de tarjeta. Borralo antes de confirmar.");
  if (!v.business && v.inCosts) throw new SaleError(400, "invalid_input", "Un cargo que no es del negocio no puede figurar en los costos.");
  if (v.inCosts) {
    if (!COST_KINDS.includes(v.kind) || v.amountMinor <= 0) throw new SaleError(400, "invalid_input", "Solo figura en costos un consumo, cuota, impuesto o comisión con importe positivo.");
    if (!v.category) throw new SaleError(400, "invalid_input", "Elegí la categoría del gasto.");
    if (v.currency === "USD" && !v.arsAmountMinor) v.arsAmountMinor = await cardCostInPesos(db, v.amountMinor);
  }
  if ((v.installmentNo == null) !== (v.installmentTotal == null) || (v.installmentNo && v.installmentTotal && v.installmentNo > v.installmentTotal)) throw new SaleError(400, "invalid_input", "Revisá la cuota (por ejemplo 2 de 6).");

  const step = await db.transaction(async (tx) => {
    await lockKey(tx, `card-cycle:${v.cycleId}`);
    const [p] = await tx.select().from(cardAiProposals).where(and(eq(cardAiProposals.id, v.proposalId), eq(cardAiProposals.cycleId, v.cycleId)));
    if (!p) throw new SaleError(404, "not_found", "La propuesta no existe en este ciclo.");
    if (p.status === "descartada") throw new SaleError(409, "order_rule", "Esa propuesta fue descartada.");
    if (p.status === "confirmada" && p.chargeId) return { proposal: p, chargeId: p.chargeId, replayed: true };
    const live = await tx.select().from(cardCharges).where(and(eq(cardCharges.cycleId, v.cycleId), isNull(cardCharges.discardedAt)));
    const fp = rowFingerprint(v);
    if (!v.allowDuplicate && live.some((c) => chargeKey(c) === chargeKey(v))) {
      throw new SaleError(409, "duplicate", "Duplicado a confirmar. Coinciden fecha, moneda e importe. Descartá la propuesta o confirmá que es otro cargo real.", { duplicate: true });
    }
    const [reading] = await tx.select().from(cardAiReadings).where(eq(cardAiReadings.id, p.readingId));
    const now = Date.now();
    const importId = `IM-IA-${p.id}`;
    await tx.insert(cardImports).values({ id: importId, cycleId: v.cycleId, fileId: reading?.fileId ?? null, contentHash: sha(`ia|${fp}|${p.id}`), rows: 1, createdAt: now, createdByEmail: email });
    const [charge] = await tx.insert(cardCharges).values({
      cycleId: v.cycleId, importId, kind: v.kind, occurredOn: v.occurredOn, postedOn: p.postedOn, description: v.description, merchant: v.merchant || null,
      installmentNo: v.installmentNo ?? null, installmentTotal: v.installmentTotal ?? null, amountMinor: v.amountMinor, currency: v.currency,
      personal: !v.business, note: (v.allowDuplicate ? distinctCharge+" " : "") + `Leído con IA (${reading?.model ?? "lector"}) y confirmado: ${v.business ? (v.inCosts ? "del negocio, figura en costos" : "del negocio, no figura en costos") : "no es del negocio"}.`, createdAt: now,
    }).returning({ id: cardCharges.id });
    const [updated] = await tx.update(cardAiProposals).set({ status: "confirmada", business: v.business, inCosts: v.inCosts, category: v.inCosts ? v.category! : null, chargeId: charge.id, decidedAt: now, decidedByEmail: email })
      .where(eq(cardAiProposals.id, p.id)).returning();
    return { proposal: updated, chargeId: charge.id, replayed: false };
  });

  const p = step.proposal;
  let expenseId = p.expenseId;
  if (p.inCosts && !expenseId) {
    // Mismo circuito que «Registrar este gasto»: idempotente por cargo (un reintento no crea otro gasto).
    const r = await registerExpenseFromCharge(db, {
      cycleId: v.cycleId, chargeId: step.chargeId, description: v.description, category: p.category ?? v.category, spentAt: ymdMs(v.occurredOn),
      amountMinor: v.currency === "USD" ? v.arsAmountMinor : null, note: `Desde el resumen de tarjeta, leído con IA: ${v.description}`,
    }, email);
    expenseId = r.expenseId;
    await db.update(cardAiProposals).set({ expenseId }).where(eq(cardAiProposals.id, p.id));
  }
  return { replayed: step.replayed, chargeId: step.chargeId, expenseId: expenseId ?? null, personal: !p.business };
}

export async function discardProposal(db: Db, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), proposalId: z.number().int(), reason: z.string().trim().max(200).optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Propuesta inválida.");
  const v = parsed.data;
  const [p] = await db.select().from(cardAiProposals).where(and(eq(cardAiProposals.id, v.proposalId), eq(cardAiProposals.cycleId, v.cycleId)));
  if (!p) throw new SaleError(404, "not_found", "La propuesta no existe en este ciclo.");
  if (p.status === "confirmada") throw new SaleError(409, "order_rule", "Esa propuesta ya se confirmó: si el cargo está mal, descartalo en la comparación del ciclo.");
  if (p.status === "pendiente") await db.update(cardAiProposals).set({ status: "descartada", discardReason: v.reason || "Descartada por el dueño", decidedAt: Date.now(), decidedByEmail: email }).where(eq(cardAiProposals.id, p.id));
  return { discarded: true };
}

/** Lecturas y propuestas del ciclo, para la bandeja. Marca las pendientes que ya parecen estar en el ciclo. */
export async function cycleAiInbox(db: Db, cycleId: string) {
  const [readings, proposals, live] = await Promise.all([
    db.select().from(cardAiReadings).where(eq(cardAiReadings.cycleId, cycleId)).orderBy(asc(cardAiReadings.createdAt)),
    db.select().from(cardAiProposals).where(eq(cardAiProposals.cycleId, cycleId)).orderBy(asc(cardAiProposals.readingId), asc(cardAiProposals.position)),
    db.select().from(cardCharges).where(and(eq(cardCharges.cycleId, cycleId), isNull(cardCharges.discardedAt))),
  ]);
  const seen = new Set(live.map(chargeKey));
  return {
    readings,
    proposals: proposals.map((p) => {
      if (p.status !== "pendiente" || !p.occurredOn || p.amountMinor === null) return { ...p, possibleDuplicate: false };
      const key = chargeKey({ ...p, occurredOn: p.occurredOn });
      const possibleDuplicate = seen.has(key);
      seen.add(key);
      return { ...p, possibleDuplicate };
    }),
  };
}
