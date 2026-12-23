import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings, assistantQuestions } from "@/db/schema";
import { currentAccountingMonth } from "@/features/contabilidad/period";
import { simulatedAiAllowed } from "@/features/ia/modelo";
import { SaleError } from "@/features/sales/errors";
import { signText, verifyText } from "@/server/secret";
import { storeKnowledge, toCard } from "./datos";
import { AssistantError, getResponder, promptFor, reserveFor, type Turn } from "./ia";
import { figures, figuresKnown, redact } from "./limpieza";
import type { AssistantMode, AssistantReply, ChatInput } from "./modelo";

/** Asistente de la tienda: apagado hasta que el dueño lo activa y le pone un tope mensual en dólares. */
const KEY = "store_assistant";
const KEEP_MS = 90 * 86_400_000;
export type AssistantSettings = { enabled: boolean; capUsdMinor: number | null };
const Saved = z.object({ enabled: z.boolean(), capUsdMinor: z.number().int().min(100).max(50_000).nullable() });

export async function readSettings(db: Pick<Db, "select">): Promise<AssistantSettings> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, KEY));
  if (row) try { const p = Saved.safeParse(JSON.parse(row.value)); if (p.success) return p.data; } catch { /* ilegible: queda apagado */ }
  return { enabled: false, capUsdMinor: null };
}

export async function saveSettings(db: Db, body: unknown, email: string, now = Date.now()): Promise<AssistantSettings> {
  const p = z.object({ enabled: z.boolean(), capUsdMinor: z.number({ error: "Ingresá el tope mensual en dólares." }).int().min(100, "El tope mínimo es USD 1.").max(50_000, "El tope máximo es USD 500.") }).strict().safeParse(body);
  if (!p.success) throw new SaleError(400, "invalid_input", p.error.issues[0]?.message ?? "Revisá los datos.");
  if (p.data.enabled && !getResponder()) throw new SaleError(409, "not_configured", "Falta la clave de la IA en Netlify (ANTHROPIC_API_KEY): sin ella no se puede activar.");
  const values = { value: JSON.stringify(p.data), updatedAt: now, updatedByEmail: email };
  await db.insert(adminSettings).values({ key: KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return p.data;
}

const monthStart = (now: number) => Date.parse(`${currentAccountingMonth(new Date(now)).month}-01T00:00:00-03:00`);
async function spentMicro(db: Pick<Db, "select">, now: number): Promise<number> {
  const [r] = await db.select({ total: sql<string>`coalesce(sum(${assistantQuestions.costMicroUsd}), 0)` }).from(assistantQuestions).where(gte(assistantQuestions.createdAt, monthStart(now)));
  return Number(r.total);
}
/** Por debajo de esto no entra ni una pregunta más: la tienda muestra solo el botón de WhatsApp. */
const MIN_ROOM_MICRO = 20_000;
const capMicro = (s: AssistantSettings) => (s.capUsdMinor ?? 0) * 10_000;

/** Lo que muestra la tienda: nada (apagado), el chat, o solo WhatsApp si se llegó al tope o falta la clave. */
export async function publicMode(db: Db, now = Date.now()): Promise<AssistantMode | null> {
  const s = await readSettings(db);
  if (!s.enabled) return null;
  if (!getResponder() || await spentMicro(db, now) + MIN_ROOM_MICRO > capMicro(s)) return "whatsapp";
  return "chat";
}

const signed = (conversation: string, text: string) => `asistente\n${conversation}\n${text}`;
const TROUBLE = "Ahora no puedo responderte. Escribinos por WhatsApp y te ayudamos.";
const NO_ROOM = "El chat automático no está disponible por ahora. Escribinos por WhatsApp y te ayudamos.";

export async function ask(db: Db, input: ChatInput, { admin = false, now = Date.now() }: { admin?: boolean; now?: number } = {}): Promise<AssistantReply> {
  const s = await readSettings(db);
  if (!s.enabled && !admin) throw new SaleError(404, "not_found", "El chat no está activo.");
  if (admin && s.capUsdMinor === null) throw new SaleError(409, "not_configured", "Guardá primero el tope mensual para poder probarlo.");
  const responder = getResponder();
  const done = (text: string, extra: Partial<AssistantReply> = {}): AssistantReply => ({ text, sig: signText(signed(input.conversation, text)), products: [], handover: false, mode: "chat", ...extra });
  if (!responder) return done(NO_ROOM, { handover: true, mode: "whatsapp" });

  const question = redact(input.message);
  const all: Turn[] = [
    ...input.history.flatMap((h): Turn[] => h.role === "user" ? [{ role: "user", text: redact(h.text) }]
      : h.sig && verifyText(signed(input.conversation, h.text), h.sig) ? [{ role: "assistant", text: h.text }] : []),
    { role: "user", text: question },
  ];
  const turns = all.filter((t) => t.text.trim());
  while (turns[0]?.role === "assistant") turns.shift();
  const knowledge = await storeKnowledge(db);
  const reserve = reserveFor(promptFor(knowledge.text).length + turns.reduce((n, t) => n + t.text.length, 0));

  const id = randomUUID();
  const room = await db.transaction(async (tx) => {
    await lockKey(tx, KEY);
    if (await spentMicro(tx, now) + reserve > capMicro(s)) return false;
    await tx.insert(assistantQuestions).values({ id, conversation: input.conversation, question, status: "pending", test: admin, costMicroUsd: reserve, createdAt: now });
    return true;
  });
  if (!room) return done(NO_ROOM, { handover: true, mode: "whatsapp" });
  await db.update(assistantQuestions).set({ question: null, reply: null }).where(and(lt(assistantQuestions.createdAt, now - KEEP_MS), isNotNull(assistantQuestions.question)));

  let result;
  try { result = await responder({ knowledge: knowledge.text, turns }); }
  catch (e) {
    console.error("[asistente]", e instanceof AssistantError ? e.message : "error inesperado");
    await db.update(assistantQuestions).set({ status: "failed", ...(e instanceof AssistantError && !e.charged ? { costMicroUsd: 0 } : {}) }).where(eq(assistantQuestions.id, id));
    return done(TROUBLE, { handover: true });
  }
  const o = result.output;
  const products = [...new Set(o?.products ?? [])].flatMap((slug) => knowledge.products.get(slug) ?? []).slice(0, 4).map(toCard);
  let text = o?.reply.trim().slice(0, 1500) ?? "";
  let handover = o?.handover ?? true;
  const status = !text ? "failed" : "ok";
  if (!text) text = TROUBLE;
  // Un importe o porcentaje que no está en los datos no se muestra: la persona ve los productos con su precio real, o sigue con la tienda.
  else if (!figuresKnown(text, figures(knowledge.text), turns.filter((t) => t.role === "user").map((t) => t.text))) {
    text = products.length ? "Te dejo abajo los productos con su precio actual." : "Ese importe te lo confirma la tienda por WhatsApp.";
    handover ||= !products.length;
  } else text = text.replace(/https?:\/\/\S+/g, "").trim() || TROUBLE;
  // Si el texto lo manda a WhatsApp, el botón tiene que estar.
  handover ||= /whatsapp/i.test(text);
  const wanted = redact(o?.wanted ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
  await db.update(assistantQuestions).set({ status, reply: text, wanted, handover, costMicroUsd: result.costMicroUsd }).where(eq(assistantQuestions.id, id));
  return done(text, { products, handover });
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** Lo que buscaron y la tienda no tiene, en el período. Una conversación cuenta una vez por producto. */
export async function wantedProducts(db: Db, from: number, to: number): Promise<Array<{ name: string; people: number }>> {
  const rows = await db.select({ wanted: assistantQuestions.wanted, conversation: assistantQuestions.conversation }).from(assistantQuestions)
    .where(and(gte(assistantQuestions.createdAt, from), lt(assistantQuestions.createdAt, to), eq(assistantQuestions.test, false), isNotNull(assistantQuestions.wanted)));
  const groups = new Map<string, { name: string; who: Set<string> }>();
  for (const r of rows) {
    const g = groups.get(plain(r.wanted!)) ?? { name: r.wanted!, who: new Set() };
    g.who.add(r.conversation); groups.set(plain(r.wanted!), g);
  }
  return [...groups.values()].map((g) => ({ name: g.name, people: g.who.size })).sort((a, b) => b.people - a.people || a.name.localeCompare(b.name));
}

export async function assistantPanel(db: Db, now = Date.now()) {
  const settings = await readSettings(db);
  const spent = await spentMicro(db, now);
  const [c] = await db.select({
    questions: sql<number>`count(*)::int`, people: sql<number>`count(distinct ${assistantQuestions.conversation})::int`,
    handover: sql<number>`count(distinct ${assistantQuestions.conversation}) filter (where ${assistantQuestions.handover})::int`,
  }).from(assistantQuestions).where(and(gte(assistantQuestions.createdAt, monthStart(now)), eq(assistantQuestions.test, false)));
  const wanted = await wantedProducts(db, now - KEEP_MS, now + 1);
  const recent = await db.select({ id: assistantQuestions.id, question: assistantQuestions.question, reply: assistantQuestions.reply, handover: assistantQuestions.handover, createdAt: assistantQuestions.createdAt })
    .from(assistantQuestions).where(and(eq(assistantQuestions.test, false), isNotNull(assistantQuestions.question))).orderBy(desc(assistantQuestions.createdAt)).limit(30);
  return { settings, spentUsd: spent / 1_000_000, full: settings.capUsdMinor !== null && spent + MIN_ROOM_MICRO > capMicro(settings), ready: getResponder() !== null, simulated: simulatedAiAllowed(), ...c, wanted: wanted.slice(0, 10), recent };
}
