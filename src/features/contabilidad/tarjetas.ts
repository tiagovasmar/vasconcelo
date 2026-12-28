import { activeExpense, removedReason } from "./active-expense";
import { getEffectiveRate } from "../fx/service";
import { usdToArsExactMinor } from "../fx/convert";
import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey, type Tx } from "@/db/lock";
import { accountingExpenses, importDisbursements, cardAccounts, cardCharges, cardAiProposals, cardAiReadings, cardCycleFiles, cardCycles, cardImports, cardMatches, expenseDetails } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { StorageError } from "@/server/storage";
import { getReceiptStore } from "@/server/receipt-store";
import { CHARGE_KINDS, chargeKey, distinctCharge, rowFingerprint } from "./card-parse";
import { registerExpense } from "./service";

/**
 * Conciliación de tarjeta por ciclo. REGLA PRINCIPAL: importar filas, confirmar, rechazar, vincular o deshacer SOLO escribe en las tablas card_*.
 * No crea gastos, no mueve caja, no cambia costos, márgenes ni saldos. El único camino que crea un gasto es `registerExpenseFromCharge`
 * (acción explícita, revisada y confirmada por el dueño, idempotente por cargo).
 */
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const Ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Key = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const DAY = 86_400_000;
const ymdMs = (ymd: string) => Date.parse(`${ymd}T12:00:00-03:00`);
const arDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

export async function createCard(db: Db, body: unknown) {
  const parsed = z.object({ alias: z.string().trim().min(2).max(40), last4: z.string().trim().regex(/^\d{4}$/).optional().nullable().or(z.literal("")) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Escribí un alias y, si querés, solo los últimos 4 dígitos.");
  if (/\d{5,}/.test(parsed.data.alias.replace(/[\s-]/g, ""))) throw new SaleError(400, "invalid_input", "El alias no puede contener números de tarjeta. Usá un nombre (ej.: «Visa negocio») y los últimos 4 dígitos aparte.");
  const id = `TJ-${sha(`${parsed.data.alias}|${parsed.data.last4 ?? ""}`).slice(0, 8).toUpperCase()}`;
  await db.insert(cardAccounts).values({ id, alias: parsed.data.alias, last4: parsed.data.last4 || null, createdAt: Date.now() }).onConflictDoNothing();
  return { cardId: id };
}

export async function createCycle(db: Db, body: unknown, email: string) {
  const DateIn = z.union([Ymd, z.number().int().min(0).transform((n) => arDay.format(new Date(n)))]);
  const parsed = z.object({ idempotencyKey: Key, cardId: z.string().min(3).max(40), startsOn: DateIn, endsOn: DateIn, reportedArsMinor: z.number().int().optional().nullable(), reportedUsdMinor: z.number().int().optional().nullable(), note: z.string().trim().max(300).optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá la tarjeta y las fechas del ciclo.");
  const v = parsed.data;
  if (v.endsOn < v.startsOn) throw new SaleError(400, "invalid_input", "El cierre no puede ser anterior al inicio del ciclo.");
  const [card] = await db.select().from(cardAccounts).where(eq(cardAccounts.id, v.cardId));
  if (!card) throw new SaleError(404, "not_found", "La tarjeta no existe.");
  const id = `CI-${sha(v.idempotencyKey).slice(0, 10).toUpperCase()}`;
  await db.insert(cardCycles).values({ id, cardId: v.cardId, startsOn: v.startsOn, endsOn: v.endsOn, reportedArsMinor: v.reportedArsMinor ?? null, reportedUsdMinor: v.reportedUsdMinor ?? null, note: v.note || null, createdAt: Date.now(), createdByEmail: email }).onConflictDoNothing();
  return { cycleId: id };
}

export async function updateCycleTotals(db: Db, body: unknown) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), reportedArsMinor: z.number().int().optional().nullable(), reportedUsdMinor: z.number().int().optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá los totales informados.");
  await db.update(cardCycles).set({ reportedArsMinor: parsed.data.reportedArsMinor ?? null, reportedUsdMinor: parsed.data.reportedUsdMinor ?? null }).where(eq(cardCycles.id, parsed.data.cycleId));
  return { saved: true };
}

/** Límites: Claude acepta imágenes de hasta 5 MB y Netlify corta los pedidos de más de 6 MB (el PDF va con ese margen). */
export const CARD_FILE_LIMITS = { image: 5 * 1024 * 1024, pdf: 5.5 * 1024 * 1024, text: 2 * 1024 * 1024 } as const;
const mb = (n: number) => `${(n / 1024 / 1024).toLocaleString("es-AR", { maximumFractionDigits: 1 })} MB`;

/**
 * Tipo real del archivo según sus primeros bytes (no según el nombre ni lo que diga el navegador: WhatsApp y algunos celulares
 * mandan `image/jpg`, `application/octet-stream` o nada). Devuelve null si no es un formato admitido.
 */
export function sniffCardFileType(data: Buffer, declared: string, filename: string): { type: string; kind: "image" | "pdf" | "text" } | { error: string } {
  const b = data;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: "image/jpeg", kind: "image" };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: "image/png", kind: "image" };
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { type: "image/webp", kind: "image" };
  if (b.length >= 5 && b.toString("latin1", 0, 5) === "%PDF-") return { type: "application/pdf", kind: "pdf" };
  if (b.length >= 12 && b.toString("latin1", 4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1|heim|heis|avif)/.test(b.toString("latin1", 8, 12)))
    return { error: "es una foto HEIC/AVIF (formato del iPhone), que no se puede leer. Mandala como captura de pantalla o exportala como JPG." };
  if (b.length >= 6 && /^GIF8[79]a/.test(b.toString("latin1", 0, 6))) return { error: "es un GIF. Subí JPG, PNG, WEBP o PDF." };
  const looksText = /\.(csv|txt)$/i.test(filename) || declared === "text/csv" || declared === "text/plain";
  if (looksText && !b.subarray(0, 4096).includes(0)) return { type: declared === "text/plain" ? "text/plain" : "text/csv", kind: "text" };
  if (b.length === 0) return { error: "el archivo está vacío (0 bytes). Volvé a elegirlo." };
  return { error: `no es un JPG, PNG, WEBP ni PDF válido${declared ? ` (el navegador lo informó como «${declared}»)` : ""}. Si viene de WhatsApp, guardalo en el teléfono y subilo de nuevo.` };
}

/**
 * Captura o archivo del resumen, guardado en el almacén PRIVADO. Idempotente: subir la misma captura dos veces (o reintentar
 * una carga cortada) no duplica ni el archivo ni la fila, y devuelve el mismo `fileId`.
 * La identidad de un archivo es (ciclo, contenido): la misma captura puede estar en dos ciclos distintos.
 */
export async function uploadCycleFile(db: Db, cycleId: string, file: File) {
  const filename = (file.name || "captura").replace(/[\u0000-\u001f]/g, "").slice(0, 120) || "captura";
  if (file.size === 0) throw new SaleError(400, "invalid_input", "El archivo está vacío (0 bytes). Volvé a elegirlo.");
  if (file.size > CARD_FILE_LIMITS.pdf) throw new SaleError(413, "too_large", `Pesa ${mb(file.size)}: el máximo es ${mb(CARD_FILE_LIMITS.image)} para imágenes y ${mb(CARD_FILE_LIMITS.pdf)} para PDF. Mandá una captura de pantalla o dividí el PDF.`);
  const [cycle] = await db.select().from(cardCycles).where(eq(cardCycles.id, cycleId));
  if (!cycle) throw new SaleError(404, "not_found", "El ciclo de la tarjeta no existe (¿se borró o cambió la página?). Recargá la página.");
  const data = Buffer.from(await file.arrayBuffer());
  const sniffed = sniffCardFileType(data, (file.type || "").toLowerCase(), filename);
  if ("error" in sniffed) throw new SaleError(415, "unsupported", `Formato no admitido: ${sniffed.error}`);
  const limit = CARD_FILE_LIMITS[sniffed.kind];
  if (data.length > limit) throw new SaleError(413, "too_large", `Pesa ${mb(data.length)} y el máximo para ${sniffed.kind === "image" ? "imágenes" : sniffed.kind === "pdf" ? "PDF" : "CSV"} es ${mb(limit)}${sniffed.kind === "image" ? " (límite de lectura de Claude)" : ""}.`);
  const hash = sha(data.toString("base64"));
  const contentType = sniffed.type;
  return db.transaction(async (tx) => {
    await lockKey(tx, "card-upload:" + cycleId + ":" + hash);
    const [valid] = await tx.select({ id: cardCycles.id }).from(cardCycles).where(eq(cardCycles.id, cycleId)).for("key share");
    if (!valid) throw new SaleError(404, "not_found", "La conciliación fue eliminada.");
    const existing = async () => (await tx.select().from(cardCycleFiles).where(and(eq(cardCycleFiles.cycleId, cycleId), eq(cardCycleFiles.sha256, hash))))[0];
    const dup = await existing();
    if (dup) {
      await getReceiptStore().put(dup.storageKey, data, dup.contentType, { ifExists: "keep" });
      return { fileId: dup.id, duplicate: true, filename: dup.filename, contentType: dup.contentType, bytes: dup.bytes };
    }
    // El id incluye el ciclo: antes era solo el contenido y la misma captura subida a un segundo ciclo chocaba con la del primero.
    const id = `AR-${sha(`${cycleId}|${hash}`).slice(0, 12).toUpperCase()}`;
    const storageKey = `tarjeta-${cycleId}-${hash.slice(0, 24)}`;
    // La clave depende del contenido: si ya está en el almacén (una carga anterior que se cortó antes de registrarse), se reutiliza.
    await getReceiptStore().put(storageKey, data, contentType, { ifExists: "keep" });
    const inserted = await tx.insert(cardCycleFiles).values({ id, cycleId, storageKey, filename, contentType, bytes: data.length, sha256: hash, createdAt: Date.now() }).onConflictDoNothing().returning({ id: cardCycleFiles.id });
    if (inserted.length) return { fileId: id, duplicate: false, filename, contentType, bytes: data.length };
    // Dos cargas simultáneas del mismo archivo: la otra lo registró primero.
    const again = await existing();
    if (again) return { fileId: again.id, duplicate: true, filename: again.filename, contentType: again.contentType, bytes: again.bytes };
    const [byKey] = await tx.select().from(cardCycleFiles).where(eq(cardCycleFiles.storageKey, storageKey));
    if (byKey?.cycleId === cycleId && byKey.sha256 === hash) return { fileId: byKey.id, duplicate: true, filename: byKey.filename, contentType: byKey.contentType, bytes: byKey.bytes };
    throw new SaleError(500, "internal", "El archivo se guardó en el almacenamiento pero no se pudo registrar en el ciclo. Reintentá: no se va a duplicar.");
  });
}

/** Quita el comprobante y sus propuestas. Los consumos y sus gastos siguen contabilizados. */
export async function deleteCardFile(db: Db, body: unknown) {
  const input = z.object({ cycleId: z.string().min(3).max(40), fileId: z.string().min(3).max(40), createdAt: z.number().int() }).safeParse(body);
  if (!input.success) throw new SaleError(400, "invalid_input", "Seleccioná el archivo que querés borrar.");
  const { cycleId, fileId, createdAt } = input.data;
  return db.transaction(async tx => {
    await lockKey(tx, "card-cycle:" + cycleId);
    const [file] = await tx.select().from(cardCycleFiles).where(and(eq(cardCycleFiles.id, fileId), eq(cardCycleFiles.cycleId, cycleId)));
    if (!file) return { deleted: false };
    if (createdAt !== file.createdAt) throw new SaleError(409, "order_rule", "Se volvió a cargar este archivo. Actualizá la página.");
    await lockKey(tx, "card-upload:" + cycleId + ":" + file.sha256);
    await lockKey(tx, "card-ai-file:" + fileId);
    const readings = tx.select({ id: cardAiReadings.id }).from(cardAiReadings).where(eq(cardAiReadings.fileId, fileId));
    await tx.update(cardImports).set({ fileId: null }).where(eq(cardImports.fileId, fileId));
    await tx.delete(cardAiProposals).where(inArray(cardAiProposals.readingId, readings));
    await tx.delete(cardAiReadings).where(eq(cardAiReadings.fileId, fileId));
    await tx.delete(cardCycleFiles).where(eq(cardCycleFiles.id, fileId));
    try {
      await getReceiptStore().remove(file.storageKey);
    } catch (e) {
      throw new SaleError(502, "order_rule", e instanceof StorageError ? e.message : "No hubo conexión con el almacenamiento. Reintentá el borrado.");
    }
    return { deleted: true };
  });
}

export async function readCycleFile(db: Db, fileId: string) {
  const [f] = await db.select().from(cardCycleFiles).where(eq(cardCycleFiles.id, fileId));
  if (!f) return null;
  const data = await getReceiptStore().get(f.storageKey);
  return data ? { file: f, data } : null;
}

const RowInput = z.object({
  occurredOn: Ymd, postedOn: Ymd.optional().nullable().or(z.literal("")), description: z.string().trim().min(1, "Falta el concepto.").max(200),
  merchant: z.string().trim().max(120).optional().nullable(), installmentNo: z.number().int().min(1).max(99).optional().nullable(), installmentTotal: z.number().int().min(1).max(99).optional().nullable(),
  amountMinor: z.number().int().refine((n) => n !== 0, "El importe no puede ser cero."), currency: z.enum(["ARS", "USD"]), kind: z.enum(Object.keys(CHARGE_KINDS) as [keyof typeof CHARGE_KINDS, ...Array<keyof typeof CHARGE_KINDS>]),
});

/**
 * Guarda las filas revisadas del borrador. Antes de duplicar avisa:
 * - mismo contenido ya importado en el ciclo (archivo reimportado);
 * - filas que ya existen (capturas superpuestas): se devuelven para que el dueño decida; `keep` = índices que son cargos gemelos reales.
 */
export async function importCharges(db: Db | Tx, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), idempotencyKey: Key, fileId: z.string().max(40).optional().nullable(), rows: z.array(z.unknown()).min(1).max(500), keep: z.array(z.number().int()).default([]), skip: z.array(z.number().int()).default([]) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "No hay filas para importar.");
  const v = parsed.data;
  const rows = v.rows.map((r, i) => {
    const p = RowInput.safeParse(r);
    if (!p.success) throw new SaleError(400, "invalid_input", `Fila ${i + 1}: ${p.error.issues[0]?.message ?? "revisá fecha, concepto e importe"}. Nunca se completa un importe por aproximación: escribilo vos.`);
    if (/\d{12,}/.test(p.data.description.replace(/[\s-]/g, ""))) throw new SaleError(400, "invalid_input", `Fila ${i + 1}: el concepto parece tener un número de tarjeta. Borralo antes de guardar.`);
    return p.data;
  });
  const contentHash = sha(JSON.stringify(rows.map((r) => rowFingerprint(r))));
  const importId = `IM-${sha(v.idempotencyKey).slice(0, 12).toUpperCase()}`;
  return db.transaction(async (tx) => {
    await lockKey(tx, `card-cycle:${v.cycleId}`);
    const [prior] = await tx.select().from(cardImports).where(eq(cardImports.id, importId));
    if (prior) return { replayed: true, importId, imported: prior.rows };
    const [cycle] = await tx.select().from(cardCycles).where(eq(cardCycles.id, v.cycleId));
    if (!cycle) throw new SaleError(404, "not_found", "El ciclo no existe.");
    const existing = await tx.select().from(cardCharges).where(and(eq(cardCharges.cycleId, v.cycleId), isNull(cardCharges.discardedAt)));
    const sameImport = (await tx.select({ id: cardImports.id }).from(cardImports).where(and(eq(cardImports.cycleId, v.cycleId), eq(cardImports.contentHash, contentHash))))[0];
    const seen = new Set(existing.map(chargeKey));
    const duplicates = rows.map((r,i)=>({r,i})).filter(({r,i})=>{
      if (v.skip.includes(i)) return false;
      const key = chargeKey(r);
      const hit = seen.has(key);
      seen.add(key);
      return hit && !v.keep.includes(i);
    });
    if (sameImport && !v.keep.length && !v.skip.length) throw new SaleError(409, "duplicate", "Ese mismo contenido ya se importó en este ciclo. Si de verdad son otras filas, revisalas una por una.", { duplicates: rows.map((_, i) => i), sameImport: true });
    if (duplicates.length) throw new SaleError(409, "duplicate", "Duplicado a confirmar. Coinciden fecha, moneda e importe. Elegí qué filas conservar.", { duplicates: duplicates.map((d) => d.i) });
    const toInsert = rows.map((r,i)=>({...r, note:v.keep.includes(i)?distinctCharge:null})).filter((_,i)=>!v.skip.includes(i));
    const now = Date.now();
    await tx.insert(cardImports).values({ id: importId, cycleId: v.cycleId, fileId: v.fileId || null, contentHash, rows: toInsert.length, createdAt: now, createdByEmail: email });
    if (toInsert.length) await tx.insert(cardCharges).values(toInsert.map((r) => ({
      cycleId: v.cycleId, importId, note: r.note, kind: r.kind, occurredOn: r.occurredOn, postedOn: r.postedOn || null, description: r.description, merchant: r.merchant || null,
      installmentNo: r.installmentNo ?? null, installmentTotal: r.installmentTotal ?? null, amountMinor: r.amountMinor, currency: r.currency, createdAt: now,
    })));
    return { replayed: false, importId, imported: toInsert.length, skipped: v.skip.length };
  });
}

/* ---------------- Comparación ---------------- */

type Charge = typeof cardCharges.$inferSelect;
type Expense = { id: string; spentAt: number; day: string; amountMinor: number; description: string; category: string; paymentMethod: string; currency: "ARS" | "USD"; amountUsdMinor: number | null; cardId: string | null };
export type Suggestion = { chargeId: number; expenseId: string; score: number; reasons: string[]; ambiguous: boolean };

const words = (s: string) => new Set(s.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^A-Z0-9]+/).filter((w) => w.length >= 3));
const comparable = (c: Charge) => !["saldo_anterior", "pago"].includes(c.kind);

function score(c: Charge, e: Expense): { score: number; reasons: string[] } | null {
  const amount = e.currency === "USD" ? e.amountUsdMinor : e.amountMinor;
  if (e.currency !== c.currency || amount === null) return null;
  const reasons: string[] = [];
  let s = 10;
  reasons.push(`misma moneda (${c.currency})`);
  if (e.cardId) { s += 10; reasons.push("gasto cargado con esta tarjeta"); } else if (e.paymentMethod === "tarjeta") { s += 5; reasons.push("gasto pagado con tarjeta"); }
  const abs = Math.abs(c.amountMinor);
  if (abs === amount) { s += 45; reasons.push("mismo importe"); }
  else if (c.installmentTotal && c.installmentTotal > 1 && Math.abs(abs * c.installmentTotal - amount) <= c.installmentTotal * 100) { s += 40; reasons.push(`la cuota ${c.installmentNo ?? "?"}/${c.installmentTotal} × ${c.installmentTotal} coincide con el gasto total`); }
  else if (Math.abs(abs - amount) <= Math.max(abs, amount) * 0.1) { s += 20; reasons.push(`importe parecido (diferencia ${((abs - amount) / 100).toLocaleString("es-AR", { minimumFractionDigits: 2 })})`); }
  else return null;
  const days = Math.abs(ymdMs(c.occurredOn) - ymdMs(e.day)) / DAY;
  if (days <= 3) { s += 20; reasons.push(days === 0 ? "misma fecha" : `${Math.round(days)} día(s) de diferencia`); }
  else if (days <= 10) { s += 8; reasons.push(`${Math.round(days)} días de diferencia`); }
  else if (!c.installmentTotal) return null;
  const common = [...words(`${c.description} ${c.merchant ?? ""}`)].filter((w) => words(e.description).has(w));
  if (common.length) { s += 15; reasons.push(`concepto en común: ${common.slice(0, 3).join(", ")}`); }
  return { score: s, reasons };
}

export async function cycleComparison(db: Db, cycleId: string) {
  const [cycle] = await db.select().from(cardCycles).where(eq(cardCycles.id, cycleId));
  if (!cycle) return null;
  const [[card], charges, matches, files, imports] = await Promise.all([
    db.select().from(cardAccounts).where(eq(cardAccounts.id, cycle.cardId)),
    db.select().from(cardCharges).where(eq(cardCharges.cycleId, cycleId)).orderBy(cardCharges.occurredOn, cardCharges.id),
    db.select().from(cardMatches).where(eq(cardMatches.cycleId, cycleId)),
    db.select().from(cardCycleFiles).where(eq(cardCycleFiles.cycleId, cycleId)).orderBy(cardCycleFiles.createdAt),
    db.select().from(cardImports).where(eq(cardImports.cycleId, cycleId)).orderBy(cardImports.createdAt),
  ]);
  const removed = new Set(charges.filter(c=>c.discardedAt).map(c=>c.id));
  const confirmed = matches.filter((m) => !removed.has(m.chargeId) && m.decision === "confirmado" && m.undoneAt === null);
  const rejected = matches.filter((m) => m.decision === "rechazado" && m.undoneAt === null);
  // «Mis gastos registrados» del ciclo: pagados con tarjeta (o cargados con esta tarjeta) entre 7 días antes del inicio y 3 después del cierre, más los ya vinculados.
  const from = ymdMs(cycle.startsOn) - 7 * DAY, to = ymdMs(cycle.endsOn) + 3 * DAY;
  const linkedIds = [...new Set(confirmed.map((m) => m.expenseId))];
  const rows = await db.select({ e: accountingExpenses, d: expenseDetails }).from(accountingExpenses).leftJoin(expenseDetails, eq(expenseDetails.expenseId, accountingExpenses.id))
    .where(and(activeExpense, or(
      and(sql`${accountingExpenses.spentAt} between ${from} and ${to}`, or(eq(expenseDetails.cardId, cycle.cardId), and(eq(accountingExpenses.paymentMethod, "tarjeta"), isNull(expenseDetails.cardId)))),
      linkedIds.length ? inArray(accountingExpenses.id, linkedIds) : sql`false`,
    )));
  const expenses: Expense[] = rows.map(({ e, d }) => ({ id: e.id, spentAt: e.spentAt, day: arDay.format(new Date(e.spentAt)), amountMinor: e.amountMinor, description: e.description, category: e.category, paymentMethod: e.paymentMethod,
    currency: (d?.currency === "USD" ? "USD" : "ARS") as "ARS" | "USD", amountUsdMinor: d?.amountUsdMinor ?? null, cardId: d?.cardId ?? null }))
    .sort((a, b) => a.spentAt - b.spentAt);
  const matchedCharge = new Map(confirmed.map((m) => [m.chargeId, m]));
  const matchedExpense = new Set(confirmed.map((m) => m.expenseId));
  const live = charges.filter((c) => c.discardedAt === null);

  const suggestions: Suggestion[] = [];
  for (const c of live) {
    if (matchedCharge.has(c.id) || c.personal || !comparable(c)) continue;
    const cands = expenses.filter((e) => !matchedExpense.has(e.id) && !rejected.some((r) => r.chargeId === c.id && r.expenseId === e.id))
      .map((e) => ({ e, r: score(c, e) })).filter((x): x is { e: Expense; r: { score: number; reasons: string[] } } => x.r !== null && x.r.score >= 45)
      .sort((a, b) => b.r.score - a.r.score);
    if (!cands.length) continue;
    const ambiguous = cands.length > 1 && cands[1].r.score >= cands[0].r.score - 5;
    for (const x of ambiguous ? cands.slice(0, 3) : cands.slice(0, 1)) suggestions.push({ chargeId: c.id, expenseId: x.e.id, score: x.r.score, reasons: x.r.reasons, ambiguous });
  }

  const expenseAmount = (e: Expense) => (e.currency === "USD" ? e.amountUsdMinor ?? 0 : e.amountMinor);
  const groups = new Map<string, number[]>();
  for (const m of confirmed) groups.set(m.expenseId, [...(groups.get(m.expenseId) ?? []), m.chargeId]);
  const chargeState = (c: Charge) => {
    if (c.discardedAt) return "descartada" as const;
    if (c.personal) return "personal" as const;
    if (!comparable(c)) return c.kind as "saldo_anterior" | "pago";
    const m = matchedCharge.get(c.id);
    if (!m) return "solo_tarjeta" as const;
    const e = expenses.find((x) => x.id === m.expenseId);
    const sum = (groups.get(m.expenseId) ?? []).reduce((n, id) => n + Math.abs(live.find((x) => x.id === id)?.amountMinor ?? 0), 0);
    const isInstallment = c.installmentTotal && c.installmentTotal > 1 && e && Math.abs(Math.abs(c.amountMinor) * c.installmentTotal - expenseAmount(e)) <= c.installmentTotal * 100;
    return e && (sum === expenseAmount(e) || isInstallment) ? "coincide" as const : "diferencia" as const;
  };
  const expenseState = (e: Expense) => {
    const ids = groups.get(e.id);
    if (!ids) return "solo_registros" as const;
    return ids.some((id) => { const c = live.find((x) => x.id === id); return c && chargeState(c) === "coincide"; }) ? "coincide" as const : "diferencia" as const;
  };

  const totals = (["ARS", "USD"] as const).map((cur) => {
    const cs = live.filter((c) => c.currency === cur);
    const cycleRows = cs.filter((c) => comparable(c) && !c.personal);
    const linked = cycleRows.filter((c) => matchedCharge.has(c.id));
    const es = expenses.filter((e) => e.currency === cur);
    const diffs = [...groups.entries()].map(([eid, ids]) => {
      const e = es.find((x) => x.id === eid);
      if (!e) return 0;
      const sum = ids.reduce((n, id) => n + Math.abs(live.find((x) => x.id === id && x.currency === cur)?.amountMinor ?? 0), 0);
      const c = live.find((x) => x.id === ids[0]);
      if (c?.installmentTotal && c.installmentTotal > 1 && ids.length === 1 && Math.abs(Math.abs(c.amountMinor) * c.installmentTotal - expenseAmount(e)) <= c.installmentTotal * 100) return 0;
      return sum - expenseAmount(e);
    }).filter((d) => d !== 0);
    return {
      currency: cur,
      rowsTotal: cs.reduce((n, c) => n + c.amountMinor, 0),
      cycleConsumption: cycleRows.reduce((n, c) => n + c.amountMinor, 0),
      previousBalance: cs.filter((c) => c.kind === "saldo_anterior").reduce((n, c) => n + c.amountMinor, 0),
      payments: cs.filter((c) => c.kind === "pago").reduce((n, c) => n + c.amountMinor, 0),
      personal: cs.filter((c) => c.personal).reduce((n, c) => n + c.amountMinor, 0),
      linked: linked.reduce((n, c) => n + c.amountMinor, 0),
      differences: diffs.reduce((n, d) => n + d, 0), differenceCount: diffs.length,
      onlyCard: cycleRows.filter((c) => !matchedCharge.has(c.id)).reduce((n, c) => n + c.amountMinor, 0),
      onlyCardCount: cycleRows.filter((c) => !matchedCharge.has(c.id)).length,
      onlyMine: es.filter((e) => !matchedExpense.has(e.id)).reduce((n, e) => n + expenseAmount(e), 0),
      onlyMineCount: es.filter((e) => !matchedExpense.has(e.id)).length,
      reported: cur === "ARS" ? cycle.reportedArsMinor : cycle.reportedUsdMinor,
    };
  });
  return { cycle, card: card!, charges, files, imports, expenses, confirmed, suggestions, chargeState, expenseState, totals, groups };
}

/* ---------------- Decisiones (solo conciliación) ---------------- */

export async function confirmMatch(db: Db, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeIds: z.array(z.number().int()).min(1).max(50), expenseId: z.string().min(3).max(80) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí los cargos y el gasto a vincular.");
  const v = parsed.data;
  return db.transaction(async (tx) => {
    await lockKey(tx, `card-cycle:${v.cycleId}`);
    const charges = await tx.select().from(cardCharges).where(and(eq(cardCharges.cycleId, v.cycleId), inArray(cardCharges.id, v.chargeIds)));
    if (charges.length !== v.chargeIds.length) throw new SaleError(404, "not_found", "Algún cargo no pertenece a este ciclo.");
    if (charges.some((c) => c.discardedAt)) throw new SaleError(409, "order_rule", "Un cargo descartado no se puede vincular.");
    await lockKey(tx, "card-expense:"+v.expenseId);
    const [expense] = await tx.select().from(accountingExpenses).where(and(activeExpense, eq(accountingExpenses.id, v.expenseId)));
    if (!expense) throw new SaleError(404, "not_found", "El gasto no existe.");
    const active = await tx.select().from(cardMatches).where(and(inArray(cardMatches.chargeId, v.chargeIds), eq(cardMatches.decision, "confirmado"), isNull(cardMatches.undoneAt)));
    const already = active.filter((m) => m.expenseId === v.expenseId).map((m) => m.chargeId);
    const other = active.filter((m) => m.expenseId !== v.expenseId);
    if (other.length) throw new SaleError(409, "already_linked", "Alguna línea de la tarjeta ya está vinculada a otro gasto: una línea no se cuenta dos veces. Deshacé ese vínculo primero.");
    const now = Date.now();
    const fresh = v.chargeIds.filter((id) => !already.includes(id));
    if (fresh.length) await tx.insert(cardMatches).values(fresh.map((chargeId) => ({ cycleId: v.cycleId, chargeId, expenseId: v.expenseId, decision: "confirmado", createdAt: now, createdByEmail: email })));
    return { linked: fresh.length, replayed: fresh.length === 0 };
  });
}

export async function rejectSuggestion(db: Db, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeId: z.number().int(), expenseId: z.string().min(3).max(80) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Sugerencia inválida.");
  const v = parsed.data;
  const [exists] = await db.select().from(cardMatches).where(and(eq(cardMatches.chargeId, v.chargeId), eq(cardMatches.expenseId, v.expenseId), eq(cardMatches.decision, "rechazado"), isNull(cardMatches.undoneAt)));
  if (!exists) await db.insert(cardMatches).values({ cycleId: v.cycleId, chargeId: v.chargeId, expenseId: v.expenseId, decision: "rechazado", createdAt: Date.now(), createdByEmail: email });
  return { rejected: true };
}

export async function undoMatch(db: Db, body: unknown) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeId: z.number().int() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Vínculo inválido.");
  const [charge] = await db.select().from(cardCharges).where(eq(cardCharges.id, parsed.data.chargeId));
  const updated = await db.update(cardMatches).set({ undoneAt: Date.now() })
    .where(and(eq(cardMatches.cycleId, parsed.data.cycleId), eq(cardMatches.chargeId, parsed.data.chargeId), isNull(cardMatches.undoneAt))).returning({ id: cardMatches.id });
  return { undone: updated.length, note: charge?.createdExpenseId ? "El gasto creado desde este cargo sigue registrado en Contabilidad: deshacer el vínculo no lo borra." : undefined };
}

export async function setChargeFlags(db: Db, body: unknown) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeId: z.number().int(), personal: z.boolean().optional(), note: z.string().trim().max(300).optional().nullable(), discard: z.boolean().optional(), discardReason: z.string().trim().max(200).optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá la marca del cargo.");
  const v = parsed.data;
  const set: Partial<typeof cardCharges.$inferInsert> = {};
  if (v.personal !== undefined) set.personal = v.personal;
  if (v.note !== undefined) set.note = v.note || null;
  if (v.discard === true) { set.discardedAt = Date.now(); set.discardReason = v.discardReason || "Fila duplicada"; }
  if (v.discard === false) { set.discardedAt = null; set.discardReason = null; }
  if (v.discard === true) {
    const [m] = await db.select().from(cardMatches).where(and(eq(cardMatches.chargeId, v.chargeId), eq(cardMatches.decision, "confirmado"), isNull(cardMatches.undoneAt)));
    if (m) throw new SaleError(409, "already_linked", "Deshacé el vínculo antes de descartar la fila.");
  }
  await db.update(cardCharges).set(set).where(and(eq(cardCharges.id, v.chargeId), eq(cardCharges.cycleId, v.cycleId)));
  return { saved: true };
}

export async function cardCostInPesos(db: Pick<Db, "select" | "insert">, usdMinor: number) {
  const { rate10k } = await getEffectiveRate(db);
  if (!rate10k) throw new SaleError(409, "order_rule", "Falta la cotización de la tienda. Actualizala en Configuración antes de confirmar los gastos en USD.");
  return usdToArsExactMinor(usdMinor, rate10k);
}

/**
 * «Registrar este gasto»: la ÚNICA acción de la conciliación que crea un gasto. El dueño revisa y confirma los datos.
 * Idempotente por cargo: un segundo clic, otra pestaña o una reimportación no crean otro gasto (el id del gasto sale del cargo).
 */
export async function registerExpenseFromCharge(db: Db, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeId: z.number().int(), description: z.string().trim().min(1).max(300), category: z.enum(["general", "publicidad", "mercaderia", "envio", "impuestos"]), spentAt: z.number().int().min(0), amountMinor: z.number().int().positive().optional().nullable(), note: z.string().trim().max(300).optional().nullable() }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Revisá concepto, categoría, fecha e importe.");
  const v = parsed.data;
  return db.transaction(async (tx) => {
    await lockKey(tx, `card-charge:${v.chargeId}`);
    const [charge] = await tx.select().from(cardCharges).where(and(eq(cardCharges.id, v.chargeId), eq(cardCharges.cycleId, v.cycleId)));
    if (!charge) throw new SaleError(404, "not_found", "El cargo no existe en este ciclo.");
    if (charge.createdExpenseId) return { replayed: true, expenseId: charge.createdExpenseId };
    if (charge.discardedAt || charge.amountMinor <= 0 || !["consumo", "cuota", "impuesto", "comision"].includes(charge.kind)) throw new SaleError(409, "order_rule", "Solo se registra como gasto un consumo, cuota, impuesto o comisión vigente.");
    const [linked] = await tx.select().from(cardMatches).where(and(eq(cardMatches.chargeId, charge.id), eq(cardMatches.decision, "confirmado"), isNull(cardMatches.undoneAt)));
    if (linked) throw new SaleError(409, "already_linked", "Ese cargo ya está vinculado a un gasto registrado.");
    const [cycle] = await tx.select().from(cardCycles).where(eq(cardCycles.id, v.cycleId));
    let amountMinor = charge.amountMinor;
    if (charge.currency === "USD") {
      amountMinor = v.amountMinor ?? await cardCostInPesos(tx, charge.amountMinor);
    }
    const expenseId = `tarjeta-cargo-${charge.id}-${cycle!.id}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
    await registerExpense(tx, { idempotencyKey: expenseId, spentAt: v.spentAt, amountMinor, description: v.description, category: v.category, paymentMethod: "tarjeta" }, email);
    await tx.insert(expenseDetails).values({ expenseId, accountId: "tarjeta-credito-ars", cardId: cycle!.cardId, note: v.note || `Desde el resumen de tarjeta: ${charge.description}`, currency: charge.currency, amountUsdMinor: charge.currency === "USD" ? charge.amountMinor : null }).onConflictDoNothing();
    await tx.update(cardCharges).set({ createdExpenseId: expenseId }).where(eq(cardCharges.id, charge.id));
    await tx.insert(cardMatches).values({ cycleId: v.cycleId, chargeId: charge.id, expenseId, decision: "confirmado", createdAt: Date.now(), createdByEmail: email });
    return { replayed: false, expenseId };
  });
}

/**
 * Clasifica de una vez las líneas tildadas: mercadería, impuestos o envío. Lo que no estaba registrado se registra como gasto (mismo camino
 * idempotente que «Registrar este gasto»); lo ya registrado desde el cargo solo cambia de categoría. Es todo o nada.
 */
export async function classifyCharges(db: Db, body: unknown, email: string) {
  const parsed = z.object({ cycleId: z.string().min(3).max(40), chargeIds: z.array(z.number().int()).min(1).max(100), category: z.enum(["mercaderia", "impuestos", "envio"]) }).safeParse(body);
  if (!parsed.success) throw new SaleError(400, "invalid_input", "Elegí las líneas y si son mercadería, impuestos o envío.");
  const { cycleId, category } = parsed.data;
  const ids = [...new Set(parsed.data.chargeIds)].sort((a, b) => a - b);
  return db.transaction(async (tx) => {
    for (const id of ids) await lockKey(tx, `card-charge:${id}`);
    const charges = await tx.select().from(cardCharges).where(and(eq(cardCharges.cycleId, cycleId), inArray(cardCharges.id, ids))).orderBy(cardCharges.id);
    if (charges.length !== ids.length) throw new SaleError(404, "not_found", "Alguna línea no pertenece a este ciclo.");
    let registered = 0, changed = 0, relinked = 0;
    for (const c of charges) {
      if (c.discardedAt || c.personal) throw new SaleError(409, "order_rule", `«${c.description}» está descartada o marcada como personal. Restaurala antes de clasificarla.`);
      if (!c.createdExpenseId) {
        await registerExpenseFromCharge(tx as unknown as Db, { cycleId, chargeId: c.id, description: c.description.slice(0, 300), category, spentAt: Date.parse(`${c.occurredOn}T12:00:00-03:00`) }, email);
        registered++;
        continue;
      }
      const [expense] = await tx.select().from(accountingExpenses).where(eq(accountingExpenses.id, c.createdExpenseId));
      if (!expense) continue;
      const [linked] = await tx.select().from(cardMatches).where(and(eq(cardMatches.chargeId, c.id), eq(cardMatches.decision, "confirmado"), isNull(cardMatches.undoneAt)));
      if (linked && linked.expenseId !== expense.id) throw new SaleError(409, "already_linked", `«${c.description}» está vinculado a otro gasto. Deshacé ese vínculo antes de clasificarlo.`);
      // Si se había deshecho el vínculo, el gasto seguía existiendo: se vuelve a unir en vez de crear otro.
      if (!linked) { await tx.insert(cardMatches).values({ cycleId, chargeId: c.id, expenseId: expense.id, decision: "confirmado", createdAt: Date.now(), createdByEmail: email }); relinked++; }
      if (expense.category === category) continue;
      const [purchase] = await tx.select().from(importDisbursements).where(eq(importDisbursements.expenseId, expense.id));
      if (purchase) throw new SaleError(409, "already_linked", `«${c.description}» está asignado a una compra. Revisá ese vínculo antes de cambiar la categoría.`);
      await tx.update(accountingExpenses).set({ category }).where(eq(accountingExpenses.id, expense.id));
      changed++;
    }
    return { registered, changed, replayed: registered + changed + relinked === 0 };
  });
}

export async function listCards(db: Db) {
  const [cards, cycles] = await Promise.all([db.select().from(cardAccounts).orderBy(cardAccounts.alias), db.select().from(cardCycles).orderBy(sql`${cardCycles.endsOn} desc`)]);
  return cards.map((c) => ({ ...c, cycles: cycles.filter((x) => x.cardId === c.id) }));
}

export async function reviewCharge(db: Db, body: unknown) {
  const parsed = z.object({cycleId:z.string().min(3).max(40),chargeId:z.number().int(),decision:z.enum(["remove","restore","distinct"])}).safeParse(body);
  if (!parsed.success) throw new SaleError(400,"invalid_input","Revisá el movimiento.");
  const {cycleId,chargeId,decision}=parsed.data;
  return db.transaction(async tx=>{
    await lockKey(tx,"card-cycle:"+cycleId);
    await lockKey(tx,"card-charge:"+chargeId);
    const [c]=await tx.select().from(cardCharges).where(and(eq(cardCharges.id,chargeId),eq(cardCharges.cycleId,cycleId)));
    if (!c) throw new SaleError(404,"not_found","No se encontró el cargo.");
    if (decision==="remove" && !c.discardedAt) {
      if(c.createdExpenseId){
        await lockKey(tx,"card-expense:"+c.createdExpenseId);
        await lockKey(tx,"import-disbursement:"+c.createdExpenseId);
        const [purchase]=await tx.select().from(importDisbursements).where(eq(importDisbursements.expenseId,c.createdExpenseId));
        if(purchase) throw new SaleError(409,"already_linked","Este gasto está asignado a una compra. Revisá ese vínculo primero.");
      }
      const links=await tx.select().from(cardMatches).where(and(eq(cardMatches.decision,"confirmado"),isNull(cardMatches.undoneAt),
        or(eq(cardMatches.chargeId,c.id),c.createdExpenseId?eq(cardMatches.expenseId,c.createdExpenseId):undefined)));
      if(links.some(m=>m.chargeId!==c.id || m.expenseId!==c.createdExpenseId))
        throw new SaleError(409,"already_linked","Hay un gasto independiente o compartido. Revisá los vínculos en la comparación del ciclo.");
    }
    const change = decision==="remove" ? {discardedAt:Date.now(),discardReason:removedReason}
      : decision==="restore" ? {discardedAt:null,discardReason:null}
      : {note:[c.note,distinctCharge].filter(Boolean).join(" ")};
    if(decision==="restore" ? !!c.discardedAt : !c.discardedAt && (decision!=="distinct" || !c.note?.includes(distinctCharge)))
      await tx.update(cardCharges).set(change).where(eq(cardCharges.id,c.id));
    return {saved:true};
  });
}
