import { aliases, holder } from "@/content/wholesale-bank";
import { createHash } from "node:crypto";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { inquiries, inquiryAttributions, inquiryEvents, inquiryLines, orderEvents, orderPayments, orderTracks, wholesaleTiers } from "@/db/schema";
import { catalog } from "@/content/catalog";
import { kindLabel, languageLabel } from "@/content/labels";
import type { Language, ProductKind } from "@/content/schema";
import { transferencia } from "@/content/transferencia";
import { PICKUP_ADDRESS } from "@/content/checkout-options";
import { mayorista } from "@/content/politicas";
import { resolveCustomer } from "@/features/customers/service";
import { confirmedBoosters } from "@/features/catalog/per-booster";
import { listAllProducts, listProducts } from "@/features/catalog/data";
import { newReference } from "@/features/inquiries/service";
import { isFullName, normalizeName } from "@/features/inquiries/schemas";
import { awaitingWholesaleWhatsapp, WHATSAPP_ORDER_STATUS } from "./whatsapp-order-status";
import { ensureTrack, trackLock } from "@/features/pedidos/service";
import { senaFor, senaUsdFor } from "@/features/pedidos/etapas";
import { reserveCampaignUses } from "@/features/promos/campaign-service";
import { SaleError, type SaleErrorCode } from "@/features/sales/errors";
import { formatUSD, type EffectiveRate } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { signText } from "@/server/secret";
import { adminEmail } from "@/server/admin";
import { enqueueNotice, siteBaseUrl } from "@/features/avisos/outbox";
import { guestWholesaleAccess, priceWholesale, wholesaleCatalog } from "./precios";
import { NEW_WHOLESALE_IDS } from "./directo-nuevos";
import { englishSetsFor } from "./colecciones-en-ingles";
import type { WholesaleRow, WholesaleRules } from "./calc";

/**
 * Landing mayorista DIRECTA (`/mayorista-directo`, pública por enlace, sin cuenta). Reglas:
 *  - Usa SOLO tramos publicados y respeta la apertura del catálogo del dueño (`guestWholesaleAccess`). El cálculo es el mismo del catálogo de cuentas aprobadas.
 *  - Precios, cantidades válidas, mínimos e importes los calcula el servidor. Si el total cambió entre lo que vio la persona y lo que se guardaría, responde
 *    `stale` con la cotización nueva para que la revise: nunca guarda un total distinto del que se mostró.
 *  - El pedido es una consulta del sistema existente (`orderKind = mayorista`, sin cuenta) con su seguimiento en «Solicitud recibida». No reserva ni descuenta stock.
 *  - El acceso al seguimiento es la cookie httpOnly de la sesión que hizo el pedido o el enlace privado firmado `?k=` (HMAC con el secreto del servidor). La referencia sola no alcanza.
 *  - Un doble toque o un reintento con la misma clave devuelve el MISMO pedido (y el mismo enlace) solo a la misma sesión.
 *  - La atribución guarda únicamente parámetros UTM, nunca datos de contacto.
 */
export const DIRECT_CHANNEL = "mayorista-directo";
const fail = (status: number, code: SaleErrorCode, message: string, details?: unknown): never => { throw new SaleError(status, code, message, details); };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
function parseOr400<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) return fail(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

/** Enlace privado del seguimiento: firmado, no se guarda en claro y es el mismo en cada reintento. */
export const directLinkToken = (reference: string) => signText(`${DIRECT_CHANNEL}:${reference}`).slice(0, 43);
export const directTrackingPath = (reference: string) => `/seguimiento/${encodeURIComponent(reference)}?k=${directLinkToken(reference)}`;

/* ---------- Catálogo para la landing ---------- */

export type DirectGroup = "pokemon-ja" | "pokemon-zh" | "one-piece" | "dragon-ball" | "lorcana";
/** Categoría de producto en la landing (formato que compra un revendedor). */
export type DirectCategory = "caja" | "slim" | "sobres" | "especial";
export type DirectRow = WholesaleRow & {
  group: DirectGroup | null; slim: boolean; code: string | null; boosters: number | null; variant: string | null;
  languageName: string; kindName: string; countsForMinimum: boolean;
  /** Colección (expansión) y sección del catálogo (`series` = juego + idioma). `sortKey` ordena de la más nueva a la más vieja. */
  collection: string; series: string; seriesOrder: number; sortKey: string; category: DirectCategory;
  englishSets?: string | null;
  /** Estado del precio: `publicado` (lo ven los clientes), `borrador` o `pendiente` (sin cotizar). Los dos últimos solo aparecen en la vista previa del administrador. */
  priceState: "publicado" | "borrador" | "pendiente";
};

export function groupFor(row: Pick<WholesaleRow, "game" | "language">): DirectGroup | null {
  const game = row.game ?? "pokemon";
  if (game === "one-piece") return "one-piece";
  if (game === "dragon-ball") return "dragon-ball";
  if (game === "lorcana") return "lorcana";
  if (row.language === "ja") return "pokemon-ja";
  if (row.language === "zh" || row.language === "zh-TW") return "pokemon-zh";
  return null;
}

/** Formato «Slim» de las cajas chinas: sale del nombre, la variante o los alias de la ficha (no hay un campo aparte). */
export const isSlim = (p: { title: string; variant?: string; aliases?: string[] }) => /\bslim\b/i.test(`${p.title} ${p.variant ?? ""} ${(p.aliases ?? []).join(" ")}`);

const categoryFor = (kind: string, slim: boolean): DirectCategory =>
  kind === "box" ? (slim ? "slim" : "caja") : kind === "booster" || kind === "pack" ? "sobres" : "especial";

const GAME_LABEL: Record<string, { label: string; order: number }> = { pokemon: { label: "Pokémon", order: 10 }, "one-piece": { label: "One Piece", order: 30 }, "dragon-ball": { label: "Dragon Ball", order: 40 }, lorcana: { label: "Disney Lorcana", order: 50 } };
const LANGUAGE_ORDER: Record<string, number> = { ja: 0, zh: 1, "zh-TW": 2, en: 3, es: 4 };

/** Sección del catálogo: juego + idioma (por pedido del dueño: no se divide por serie ni era). */
export function sectionFor(game: string | undefined, language: string, languageName: string): { label: string; order: number } {
  const g = GAME_LABEL[game ?? "pokemon"] ?? { label: game ?? "Otros", order: 80 };
  return { label: `${g.label} · ${languageName}`, order: g.order * 10 + (LANGUAGE_ORDER[language] ?? 9) };
}

/** Nombre y código de la colección: de la expansión si hay una sola; si no, del título («Paramount War · Caja de 24 sobres (OP-02)»). */
export function collectionFromTitle(title: string): { name: string; code: string | null } {
  const code = title.match(/\(((?=[^)]*\d)[A-Za-z0-9.-]{2,8})\)/)?.[1] ?? null;
  const name = title.split(" · ")[0].trim();
  return { name: code ? name.replace(`(${code})`, "").trim() : name, code };
}

/**
 * Catálogo de la landing. Para clientes: productos VISIBLES con al menos un tramo PUBLICADO; con el catálogo cerrado devuelve `open: false` sin precios.
 * `preview` (solo administrador): suma los tramos en borrador, los productos ocultos y las fichas nuevas todavía sin cotizar, para revisar el diseño. Nada de eso se puede comprar.
 */
export async function directCatalog(db: Db, { preview = false } = {}): Promise<{ open: true; rows: DirectRow[]; rules: WholesaleRules; rate10k: number | null; fx: EffectiveRate } | { open: false }> {
  if (!preview) {
    const access = await guestWholesaleAccess(db);
    if (!access.ok) return { open: false };
  }
  const source = preview ? listAllProducts(undefined, db) : listProducts(db);
  const [{ rows, rules, rate10k, fx }, products, published] = await Promise.all([
    wholesaleCatalog(db, { includeDrafts: preview, source }),
    source,
    preview ? db.selectDistinct({ id: wholesaleTiers.productId }).from(wholesaleTiers).where(eq(wholesaleTiers.state, "publicado")) : [],
  ]);
  const publishedIds = new Set(published.map((r) => r.id));
  const byId = new Map(products.map((p) => [p.id, p]));
  const expansions = new Map(catalog.expansions.map((e) => [e.id, e]));
  const out: DirectRow[] = [];
  for (const row of rows) {
    const p = byId.get(row.productId);
    if (!p) continue;
    const pending = !row.tiers.length;
    if (pending && !(preview && NEW_WHOLESALE_IDS.has(p.id))) continue;
    if (!preview && row.tiers.every((t) => t.unitArsMinor === null)) continue;
    const exps = [...new Set(p.expansionIds)].map((id) => expansions.get(id)).filter((e): e is NonNullable<typeof e> => Boolean(e));
    const fromTitle = collectionFromTitle(p.title);
    const exp = exps.length === 1 ? exps[0] : null;
    const code = exp?.code ?? fromTitle.code;
    const group = groupFor(row);
    const slim = isSlim(p);
    const languageName = languageLabel[p.language as Language] ?? p.language;
    const section = sectionFor(row.game, p.language, languageName);
    const codeNum = Number(code?.match(/\d+/)?.[0] ?? 0);
    out.push({
      ...row, group, slim, code, boosters: confirmedBoosters(p), variant: p.variant ?? null,
      languageName, kindName: kindLabel[p.kind as ProductKind] ?? p.kind, countsForMinimum: p.kind === "box",
      collection: exp?.name ?? fromTitle.name, series: section.label, seriesOrder: section.order, englishSets: englishSetsFor(p, code),
      sortKey: exp?.releaseDate ?? (codeNum ? String(codeNum).padStart(4, "0") : "0000"), category: categoryFor(p.kind, slim),
      priceState: pending ? "pendiente" : !preview || publishedIds.has(p.id) ? "publicado" : "borrador",
    });
  }
  // Dentro de cada juego + idioma: ordenado por tipo (cajas, cajas Slim, especiales y bundles, sobres) y, en cada tipo, de la colección más nueva a la más vieja.
  const catOrder: Record<DirectCategory, number> = { caja: 0, slim: 1, especial: 2, sobres: 3 };
  out.sort((a, b) => a.seriesOrder - b.seriesOrder || catOrder[a.category] - catOrder[b.category] || b.sortKey.localeCompare(a.sortKey) || a.collection.localeCompare(b.collection) || a.title.localeCompare(b.title));
  return { open: true, rows: out, rules, rate10k, fx };
}

/* ---------- Entradas ---------- */

const LINE = z.object({ productId: z.string().min(1).max(80), quantity: z.number({ error: "La cantidad debe ser un número." }).int("La cantidad debe ser un número entero.").min(1, "La cantidad mínima es 1.").max(10_000) });
const LINES = z.array(LINE).max(60).refine((l) => new Set(l.map((x) => x.productId)).size === l.length, "Un producto no puede repetirse.");
const UTM_VALUE = z.string().trim().max(80).nullish().transform((v) => (v && /^[\p{L}\p{N} ._\-+:|]+$/u.test(v) && !/@|\d{7,}/.test(v) ? v : null));
export const UtmSchema = z.object({ source: UTM_VALUE, medium: UTM_VALUE, campaign: UTM_VALUE, content: UTM_VALUE, term: UTM_VALUE }).partial().nullish();
const PHONE = z.string({ error: "Escribí tu WhatsApp." }).trim().max(24).refine((v) => /^[0-9+()\-\s]+$/.test(v) && v.replace(/\D/g, "").length >= 8, "WhatsApp: escribí el número con característica (solo números, espacios, + y guiones).");
const TEXT = (label: string, min = 1, max = 80) => z.string({ error: `${label}: obligatorio` }).trim().min(min, `${label}: obligatorio`).max(max, `${label}: demasiado largo`);
const KEY = z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/);

/**
 * Envío a domicilio, retiro en el punto configurado o punto de encuentro en CABA. Por pedido del dueño la persona solo ELIGE la modalidad:
 * la dirección, el lugar y el horario se coordinan por WhatsApp. La localidad o zona es opcional (orienta la cotización del envío o el punto de encuentro).
 */
const AREA = z.string().trim().max(120, "Localidad o zona: demasiado largo").nullish().transform((v) => (v ? v : null));
export const DirectDeliverySchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("envio"), area: AREA }),
  z.object({ method: z.literal("retiro") }),
  z.object({ method: z.literal("encuentro"), area: AREA }),
], { error: "Elegí cómo recibís el pedido." });
export type DirectDelivery = z.infer<typeof DirectDeliverySchema>;

const LEGACY_ZONE: Record<string, string> = { caba: "CABA", gba: "Alrededores de CABA (GBA)", interior: "Fuera de Buenos Aires" };

/**
 * Texto único de la entrega (pedido, seguimiento, panel y WhatsApp). `shippingCostMinor`: costo de envío cotizado por la tienda (null = pendiente).
 * Acepta los pedidos anteriores (con zona o «entrega en mano»).
 */
export function describeDirectDelivery(d: { method?: string; zone?: string; area?: string | null; meetingPoint?: string; street?: string; number?: string; unit?: string | null; locality?: string; province?: string; postalCode?: string }, shippingCostMinor: number | null = null): string {
  const zone = d.zone && LEGACY_ZONE[d.zone] ? `${LEGACY_ZONE[d.zone]}. ` : "";
  const addr = `${d.street} ${d.number}${d.unit ? `, ${d.unit}` : ""}, ${d.locality}, ${d.province} (CP ${d.postalCode})`;
  if (d.method === "retiro") return `${zone}Retiro en ${PICKUP_ADDRESS}. Horario y dirección exacta a coordinar por WhatsApp.`;
  if (d.method === "encuentro") return `Punto de encuentro en CABA${d.area ?? d.meetingPoint ? ` (zona: ${d.area ?? d.meetingPoint})` : ""}. Lugar y horario exactos a coordinar por WhatsApp.`;
  if (d.method === "entrega") return `${zone}Entrega en mano en ${addr}, según la cantidad del pedido: se confirma por WhatsApp (si no corresponde, se coordina un envío).`;
  const cost = `Costo de envío: ${shippingCostMinor === null ? "pendiente de confirmación" : formatARS(shippingCostMinor)}.`;
  if (d.method === "envio" && d.street) return `${zone}Envío a ${addr}. ${cost}`;
  if (d.method === "envio") return `Envío a domicilio${d.area ? ` (${d.area})` : ""}: la dirección se coordina por WhatsApp. ${cost}`;
  return "Entrega a coordinar.";
}

/** El dueño cotiza (o corrige) el costo de envío de un pedido de la landing con envío a domicilio. null = vuelve a «pendiente de confirmación». */
export async function setDirectShippingCost(db: Db, inquiryId: string, body: unknown, actor: { email: string }, now = Date.now()): Promise<{ changed: boolean }> {
  const v = parseOr400(z.object({ shippingCostMinor: z.number().int().min(0).max(1_000_000_000_00).nullable() }), body);
  return db.transaction(async (tx) => {
    await trackLock(tx, inquiryId);
    const [inq] = await tx.select({ delivery: inquiries.deliveryMethod }).from(inquiries).where(eq(inquiries.id, inquiryId));
    const [track] = await tx.select().from(orderTracks).where(eq(orderTracks.inquiryId, inquiryId));
    if (!inq || !track) return fail(404, "not_found", "No encontramos ese pedido.");
    if (inq.delivery !== "envio") return fail(409, "order_rule", "Este pedido no es con envío a domicilio.");
    if (track.shippingCostMinor === v.shippingCostMinor) return { changed: false };
    await tx.update(orderTracks).set({ shippingCostMinor: v.shippingCostMinor, updatedAt: now }).where(eq(orderTracks.inquiryId, inquiryId));
    await tx.insert(orderEvents).values({ inquiryId, kind: "note", publicText: v.shippingCostMinor === null ? "El costo de envío vuelve a estar pendiente de confirmación." : `Cotizamos el envío: ${formatARS(v.shippingCostMinor)}.`, internalText: `Costo de envío: ${v.shippingCostMinor === null ? "pendiente" : formatARS(v.shippingCostMinor)}`, occurredAt: now, createdAt: now, actorEmail: actor.email });
    return { changed: true };
  });
}

export const DirectOrderSchema = z.object({
  lines: LINES.refine((l) => l.length > 0, "Elegí al menos un producto."),
  expectedTotalMinor: z.number().int().nonnegative(),
  /** Total en USD que vio la persona. Si llega, es el que se compara: un cambio del dólar no es un cambio de precio. */
  expectedTotalUsdMinor: z.number().int().nonnegative().nullish(),
  contactName: z.string({ error: "Escribí tu nombre y apellido." }).transform(normalizeName).refine(isFullName, "Escribí tu nombre y apellido (solo letras)."),
  contactPhone: PHONE,
  delivery: DirectDeliverySchema,
  customerType: z.enum(["primero", "habitual"]).optional(),
  note: z.string().trim().max(500).nullish().transform((v) => (v ? v : null)),
  utm: UtmSchema,
  idempotencyKey: KEY,
});

export const DirectQuestionSchema = z.object({
  lines: LINES.default([]),
  contactName: z.string({ error: "Escribí tu nombre." }).transform(normalizeName).refine((v) => v.length >= 2 && v.length <= 60 && /^[\p{L}\p{M}][\p{L}\p{M}'’.\- ]*$/u.test(v), "Escribí tu nombre (solo letras)."),
  contactPhone: PHONE,
  question: TEXT("Tu consulta", 3, 1000),
  utm: UtmSchema,
  idempotencyKey: KEY,
});

/* ---------- Cotización ---------- */

export type DirectQuote = {
  lines: Array<{ productId: string; title: string; quantity: number; unitArsMinor: number | null; unitUsdMinor: number | null; totalArsMinor: number | null; tierMinQty: number | null; status: "ok" | "a_cotizar" }>;
  boxes: number; units: number; subtotalArsMinor: number; promotionDiscountMinor: number; totalArsMinor: number; totalUsdMinor: number; depositArsMinor: number | null; balanceArsMinor: number | null;
  /** Lo mismo en USD (moneda de los precios mayoristas). La seña se transfiere en pesos con la cotización del día en que confirmamos el pedido. */
  depositUsdMinor: number | null; balanceUsdMinor: number | null;
  /** Mínimo de cajas del panel y cuántas faltan. */
  minBoxes: number | null; missingBoxes: number;
  /** Además, pedido mínimo en USD (centavos) y cuánto falta: evita, por ejemplo, 3 cajas Slim por USD 150. Se exigen los DOS mínimos (`mayorista.minOrderUsdMinor`). */
  minUsdMinor: number; missingUsdMinor: number; ok: boolean; problems: string[];
};

async function priceDirect(db: Db, lines: Array<{ productId: string; quantity: number }>, now: number) {
  // Rigen los mínimos del panel (cajas) Y, además, el pedido mínimo en USD: los dos tienen que cumplirse.
  const priced = await priceWholesale(db, lines, undefined, now);
  const { rows, rules } = await wholesaleCatalog(db);
  const minUsd = mayorista.minOrderUsdMinor;
  const missingUsd = Math.max(0, minUsd - priced.totalUsdMinor);
  const problems = missingUsd > 0 && lines.length > 0 ? [...priced.problems, `Además, el pedido mínimo es de ${formatUSD(minUsd)} en total (llevás ${formatUSD(priced.totalUsdMinor)}).`] : priced.problems;
  const boxes = lines.reduce((n, l) => rows.some((r) => r.productId === l.productId && r.kind === "box") ? n + l.quantity : n, 0);
  const deposit = priced.totalArsMinor > 0 ? senaFor(priced.totalArsMinor, "mayorista", priced.totalUsdMinor) : null;
  const depositUsd = senaUsdFor(priced.totalUsdMinor, "mayorista");
  const quote: DirectQuote = {
    lines: priced.lines.map((l) => ({ productId: l.productId, title: l.title, quantity: l.quantity, unitArsMinor: l.unitArsMinor, unitUsdMinor: l.unitUsdMinor, totalArsMinor: l.totalArsMinor, tierMinQty: l.tier?.minQty ?? null, status: l.status })),
    boxes, units: priced.units, subtotalArsMinor: priced.subtotalArsMinor, promotionDiscountMinor: priced.pricing.promotionDiscountMinor, totalArsMinor: priced.totalArsMinor, totalUsdMinor: priced.totalUsdMinor,
    depositArsMinor: deposit, balanceArsMinor: deposit === null ? null : priced.totalArsMinor - deposit,
    depositUsdMinor: depositUsd, balanceUsdMinor: depositUsd === null ? null : priced.totalUsdMinor - depositUsd,
    minBoxes: rules.minBoxes ?? null, missingBoxes: rules.minBoxes != null ? Math.max(0, rules.minBoxes - boxes) : 0,
    minUsdMinor: minUsd, missingUsdMinor: missingUsd, ok: priced.ok && lines.length > 0 && missingUsd === 0, problems,
  };
  return { priced, quote };
}

export async function quoteDirect(db: Db, body: unknown, now = Date.now()): Promise<DirectQuote> {
  const { lines } = parseOr400(z.object({ lines: LINES }), body);
  if (!(await guestWholesaleAccess(db)).ok) return fail(403, "forbidden", "El catálogo mayorista no está disponible en este momento.");
  return (await priceDirect(db, lines, now)).quote;
}

/* ---------- Pedido ---------- */

const deliveryText = (d: DirectDelivery) => describeDirectDelivery(d);

/**
 * Resumen del pedido para el WhatsApp que abre la persona al terminar (dirigido a la tienda). Lo arma el servidor con los importes guardados.
 * Abrir WhatsApp no envía nada por sí solo: la persona tiene que tocar «Enviar».
 */
export function directWhatsappText(o: { reference: string; name: string; lines: Array<{ quantity: number; title: string; unitUsdMinor: number | null }>; totalUsdMinor: number; depositUsdMinor: number | null; delivery: string }): string {
  return [
    `Hola, les mandé un pedido mayorista desde la web. Referencia: *${o.reference}*`,
    `Nombre: ${o.name}`,
    "",
    ...o.lines.map((l) => `• ${l.quantity} × ${l.title}${l.unitUsdMinor != null ? ` — ${formatUSD(l.unitUsdMinor)} c/u` : ""}`),
    "",
    `*Total estimado: ${formatUSD(o.totalUsdMinor)}*`,
    ...(o.depositUsdMinor != null ? [`Seña del 10%: ${formatUSD(o.depositUsdMinor)}`] : []),
    `Entrega: ${o.delivery}`,
    "",
    "Quedo atento/a a la confirmación de disponibilidad e importe.",
    "",
    "Datos para transferir solo después de la aprobación:",
    holder, "Pesos (ARS): " + aliases.ARS, "Dólares (USD): " + aliases.USD,
  ].join("\n");
}

/** Texto de WhatsApp de un pedido ya guardado (también para un reintento del mismo envío). */
export async function directOrderWhatsappText(db: Db, reference: string): Promise<string | null> {
  const [inq] = await db.select().from(inquiries).where(eq(inquiries.id, reference));
  if (!inq) return null;
  const lines = await db.select().from(inquiryLines).where(eq(inquiryLines.inquiryId, reference));
  const est = await directEstimateWithUsd(db, inq);
  const [track] = await db.select({ ship: orderTracks.shippingCostMinor }).from(orderTracks).where(eq(orderTracks.inquiryId, reference));
  let delivery = "Entrega a coordinar.";
  try { delivery = describeDirectDelivery(JSON.parse(inq.deliveryJson), track?.ship ?? null); } catch { /* sin dato */ }
  return directWhatsappText({ reference, name: inq.contactName ?? "", lines: lines.map((l) => ({ quantity: l.quantity, title: l.title, unitUsdMinor: l.unitPriceUsdMinor })), totalUsdMinor: est.totalUsdMinor ?? 0, depositUsdMinor: est.depositUsdMinor ?? null, delivery });
}

async function saveAttribution(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], inquiryId: string, intent: "consulta" | "pedido", utm: z.infer<typeof UtmSchema>, now: number) {
  await tx.insert(inquiryAttributions).values({ inquiryId, channel: DIRECT_CHANNEL, intent, utmSource: utm?.source ?? null, utmMedium: utm?.medium ?? null, utmCampaign: utm?.campaign ?? null, utmContent: utm?.content ?? null, utmTerm: utm?.term ?? null, createdAt: now });
}

export type DirectOrderResult = { reference: string; replayed: boolean; trackingPath: string; quote: DirectQuote | null };

export async function createDirectOrder(db: Db, body: unknown, ctx: { sessionTokenHash: string }, now = Date.now()): Promise<DirectOrderResult> {
  const v = parseOr400(DirectOrderSchema, body);
  const status = v.customerType ? WHATSAPP_ORDER_STATUS[v.customerType] : "consulta_mayorista";
  const key = `${DIRECT_CHANNEL}-${v.idempotencyKey}`;
  const identity = [v.lines.map((l) => [l.productId, l.quantity]).sort(), v.contactName, v.contactPhone.replace(/\D/g, ""), v.delivery];
  const hash = sha(JSON.stringify(v.customerType ? [...identity, v.customerType] : identity));
  const replay = async (): Promise<DirectOrderResult | null> => {
    const [dup] = await db.select().from(inquiries).where(eq(inquiries.idempotencyKey, key));
    if (!dup) return null;
    // Solo la MISMA sesión recupera su pedido; con otra sesión la clave no revela nada.
    if (dup.contentHash !== hash || dup.sessionTokenHash !== ctx.sessionTokenHash) return fail(422, "idempotency_conflict", "Ese envío ya se usó con otros datos. Recargá la página y volvé a intentar.");
    return { reference: dup.id, replayed: true, trackingPath: directTrackingPath(dup.id), quote: null };
  };
  const again = await replay();
  if (again) return again;
  if (!(await guestWholesaleAccess(db)).ok) return fail(403, "forbidden", "El catálogo mayorista no está disponible en este momento.");
  const { priced, quote } = await priceDirect(db, v.lines, now);
  if (!quote.ok) return fail(409, "order_rule", quote.problems[0] ?? "Revisá el pedido.", { quote });
  const changed = v.expectedTotalUsdMinor != null ? v.expectedTotalUsdMinor !== quote.totalUsdMinor : v.expectedTotalMinor !== quote.totalArsMinor;
  if (changed) return fail(409, "stale", "Cambió un precio desde que armaste el pedido. Revisá el total actualizado antes de enviarlo.", { quote });
  const applied = priced.pricing;
  const id = newReference();
  const msg = [
    `Pedido MAYORISTA ${id} desde la landing directa (invitado, por pedido: no usa stock minorista).`,
    ...quote.lines.map((l) => `${l.quantity} × ${l.title} — ${l.unitUsdMinor != null ? `${formatUSD(l.unitUsdMinor)} c/u (≈ ${formatARS(l.unitArsMinor!)})` : `${formatARS(l.unitArsMinor!)} c/u`}`),
    ...(applied.promotionDiscountMinor > 0 ? [`Promociones (${applied.promotions.map((p) => p.code || p.name).join(", ")}): −${formatARS(applied.promotionDiscountMinor)}`] : []),
    `Total estimado: ${formatUSD(quote.totalUsdMinor)} (≈ ${formatARS(quote.totalArsMinor)} con la cotización de hoy). Seña estimada del 10%: ${formatUSD(quote.depositUsdMinor ?? 0)} (≈ ${formatARS(quote.depositArsMinor ?? 0)}). A confirmar disponibilidad e importe.`,
    deliveryText(v.delivery),
    ...(v.note ? [`Nota: ${v.note}`] : []),
  ].join("\n");
  const token = directLinkToken(id);
  try {
    await db.transaction(async (tx) => {
      await lockKey(tx, `wholesale-order:${key}`);
      const customer = v.customerType ? null : await resolveCustomer(tx, { customer: { name: v.contactName, phone: v.contactPhone } }, "tienda-web", now);
      await tx.insert(inquiries).values({
        id, customerId: customer?.id ?? null, idempotencyKey: key, contentHash: hash, sessionTokenHash: ctx.sessionTokenHash, userId: null, status, currency: "ARS",
        subtotalMinor: quote.subtotalArsMinor, discountMinor: 0, comboDiscountMinor: 0, promotionDiscountMinor: applied.promotionDiscountMinor, promotionsJson: JSON.stringify(applied.promotions),
        fxRate10k: priced.rate10k, fxMode: null, fxSource: null, fxAsOf: now, deliveryMethod: v.delivery.method, deliveryJson: JSON.stringify({ ...v.delivery, shippingCost: v.delivery.method === "envio" ? "a_confirmar" : null }),
        paymentPreference: "mayorista", contactName: v.contactName, contactPhone: v.contactPhone, message: msg, createdAt: now, source: "web", crmStatus: "pendiente", orderKind: "mayorista",
      });
      await reserveCampaignUses(tx, id, applied.promotions, now);
      await tx.insert(inquiryLines).values(quote.lines.map((l) => {
        const p = catalog.products.find((x) => x.id === l.productId)!;
        return { inquiryId: id, productId: p.id, sku: p.sku, title: p.title, language: p.language, quantity: l.quantity, fulfillment: "mayorista", unitPriceUsdMinor: l.unitUsdMinor, unitPriceMinor: l.unitArsMinor!, lineSubtotalMinor: l.totalArsMinor!, promotionDiscountMinor: applied.lines.find((x) => x.productId === l.productId)?.promotionDiscountMinor ?? 0, baseCurrency: "USD" };
      }));
      await tx.insert(inquiryEvents).values({ inquiryId: id, kind: "created", detail: v.customerType ? "Solicitud preparada. El envío por WhatsApp sigue pendiente." : "Pedido mayorista enviado desde la landing directa (invitado).", actorEmail: null, createdAt: now });
      await saveAttribution(tx, id, "pedido", v.utm, now);
      await trackLock(tx, id);
      await ensureTrack(tx, id, now, { text: v.customerType ? "Para enviar tu solicitud, mandá el resumen por WhatsApp. Revisaremos disponibilidad e importe cuando llegue." : "Recibimos tu pedido mayorista. Te confirmamos disponibilidad y monto antes de transferir." });
      // El importe NO se fija al crear: la tienda confirma disponibilidad e importe y recién ahí se pide la seña (circuito mayorista de siempre).
      await tx.update(orderTracks).set({ accessTokenHash: sha(token), updatedAt: now }).where(eq(orderTracks.inquiryId, id));
      // Aviso al dueño (correo de ADMIN_EMAIL) en la misma transacción: si el correo falla, el pedido queda igual y el aviso, pendiente en la cola.
      const owner = adminEmail();
      if (owner && !v.customerType) await enqueueNotice(tx, {
        dedupeKey: `mayorista-directo-pedido:${id}`, inquiryId: id, event: "pedido_mayorista_directo", toEmail: owner,
        subject: `Nuevo pedido mayorista ${id} · ${formatUSD(quote.totalUsdMinor)} · ${quote.boxes} ${quote.boxes === 1 ? "caja" : "cajas"}`,
        body: [`${v.contactName} (WhatsApp ${v.contactPhone}) envió un pedido mayorista desde la landing directa.`, "", msg].join("\n"),
        link: `${siteBaseUrl()}/admin/pedidos/${encodeURIComponent(id)}`,
      }, now);
    });
  } catch (e) {
    const raced = await replay().catch(() => null);
    if (raced) return raced;
    throw e;
  }
  return { reference: id, replayed: false, trackingPath: directTrackingPath(id), quote };
}

/* ---------- Consulta (sin mínimo) ---------- */

export async function createDirectQuestion(db: Db, body: unknown, ctx: { sessionTokenHash: string }, now = Date.now()): Promise<{ reference: string; replayed: boolean }> {
  const v = parseOr400(DirectQuestionSchema, body);
  const key = `${DIRECT_CHANNEL}-q-${v.idempotencyKey}`;
  const hash = sha(JSON.stringify([v.lines.map((l) => [l.productId, l.quantity]).sort(), v.contactName, v.contactPhone.replace(/\D/g, ""), v.question]));
  const [dup] = await db.select().from(inquiries).where(eq(inquiries.idempotencyKey, key));
  if (dup) return dup.contentHash === hash && dup.sessionTokenHash === ctx.sessionTokenHash ? { reference: dup.id, replayed: true } : fail(422, "idempotency_conflict", "Esa consulta ya se envió con otros datos. Recargá la página.");
  // El surtido se adjunta con los precios que calcula el servidor, aunque no llegue al mínimo. Con el catálogo cerrado la consulta igual se puede enviar, sin surtido.
  const open = (await guestWholesaleAccess(db)).ok;
  const priced = open && v.lines.length ? (await priceDirect(db, v.lines, now)).quote : null;
  const id = newReference();
  const msg = [
    `Consulta MAYORISTA ${id} desde la landing directa (invitado).`,
    `Pregunta: ${v.question}`,
    ...(priced ? ["Surtido armado (precios orientativos del momento):", ...priced.lines.map((l) => `${l.quantity} × ${l.title} — ${l.unitArsMinor === null ? "A cotizar" : `${formatARS(l.unitArsMinor)} c/u`}`), `Total estimado: ${formatARS(priced.totalArsMinor)}.`] : []),
  ].join("\n");
  try {
    await db.transaction(async (tx) => {
      await lockKey(tx, `wholesale-order:${key}`);
      const customer = await resolveCustomer(tx, { customer: { name: v.contactName, phone: v.contactPhone } }, "tienda-web", now);
      await tx.insert(inquiries).values({
        id, customerId: customer?.id ?? null, idempotencyKey: key, contentHash: hash, sessionTokenHash: ctx.sessionTokenHash, userId: null, status: "consulta_mayorista", currency: "ARS",
        subtotalMinor: priced?.subtotalArsMinor ?? 0, discountMinor: 0, comboDiscountMinor: 0, promotionDiscountMinor: priced?.promotionDiscountMinor ?? 0, promotionsJson: "[]",
        fxRate10k: null, fxMode: null, fxSource: null, fxAsOf: now, deliveryMethod: "a_coordinar", deliveryJson: JSON.stringify({ method: "a_coordinar" }),
        paymentPreference: "mayorista", contactName: v.contactName, contactPhone: v.contactPhone, message: msg, createdAt: now, source: "web", crmStatus: "pendiente", orderKind: "mayorista",
      });
      if (priced?.lines.length) await tx.insert(inquiryLines).values(priced.lines.map((l) => {
        const p = catalog.products.find((x) => x.id === l.productId)!;
        // «A cotizar» se guarda con importes en 0 (= no cotizado), igual que los encargos.
        return { inquiryId: id, productId: p.id, sku: p.sku, title: p.title, language: p.language, quantity: l.quantity, fulfillment: "mayorista", unitPriceUsdMinor: l.unitUsdMinor, unitPriceMinor: l.unitArsMinor ?? 0, lineSubtotalMinor: l.totalArsMinor ?? 0, baseCurrency: "USD" };
      }));
      await tx.insert(inquiryEvents).values({ inquiryId: id, kind: "created", detail: "Consulta mayorista enviada desde la landing directa (invitado).", actorEmail: null, createdAt: now });
      await saveAttribution(tx, id, "consulta", v.utm, now);
    });
  } catch (e) {
    const [raced] = await db.select().from(inquiries).where(eq(inquiries.idempotencyKey, key));
    if (raced && raced.contentHash === hash && raced.sessionTokenHash === ctx.sessionTokenHash) return { reference: raced.id, replayed: true };
    throw e;
  }
  return { reference: id, replayed: false };
}

/* ---------- Seguimiento y panel ---------- */

/** Total y seña ESTIMADOS (los que vio la persona al enviar). El importe definitivo es el que confirma el dueño en el panel. */
export function directEstimate(inq: Pick<typeof inquiries.$inferSelect, "subtotalMinor" | "discountMinor" | "comboDiscountMinor" | "promotionDiscountMinor">) {
  const total = inq.subtotalMinor - inq.discountMinor - inq.comboDiscountMinor - inq.promotionDiscountMinor;
  return { totalMinor: total, depositMinor: total > 0 ? senaFor(total, "mayorista") : null };
}

/** Estimado del pedido también en USD (moneda de los precios mayoristas), a partir de los precios guardados en cada línea. */
export async function directEstimateWithUsd(db: Db, inq: typeof inquiries.$inferSelect) {
  const base = directEstimate(inq);
  const lines = await db.select({ quantity: inquiryLines.quantity, usd: inquiryLines.unitPriceUsdMinor }).from(inquiryLines).where(eq(inquiryLines.inquiryId, inq.id));
  const sumUsd = lines.every((l) => l.usd != null) ? lines.reduce((n, l) => n + l.usd! * l.quantity, 0) : null;
  const totalUsdMinor = sumUsd && inq.subtotalMinor > 0 ? Math.round(sumUsd * base.totalMinor / inq.subtotalMinor) : null;
  const depositMinor = totalUsdMinor ? senaFor(base.totalMinor, "mayorista", totalUsdMinor) : base.depositMinor;
  return { ...base, depositMinor, totalUsdMinor, depositUsdMinor: senaUsdFor(totalUsdMinor, "mayorista") };
}

export async function attributionFor(db: Db, inquiryId: string) {
  const [row] = await db.select().from(inquiryAttributions).where(eq(inquiryAttributions.inquiryId, inquiryId));
  return row ?? null;
}

export const transferData = () => ({ alias: transferencia.alias, titular: transferencia.titular });

/**
 * Métricas de la landing por campaña UTM. Separa: consultas, pedidos ENVIADOS (creados en el período) y señas CONFIRMADAS (pedidos cuyo total de pagos
 * confirmados alcanzó la seña del importe acordado). Abrir WhatsApp o enviar un pedido no cuenta como venta.
 */
export async function directMetrics(db: Db, opts: { days?: number; from?: number; to?: number } = {}, now = Date.now()) {
  const range = { from: opts.from ?? now - (opts.days ?? 30) * 86_400_000, to: opts.to ?? now + 60_000 };
  const rows = await db.select({ id: inquiryAttributions.inquiryId, intent: inquiryAttributions.intent, source: inquiryAttributions.utmSource, medium: inquiryAttributions.utmMedium, campaign: inquiryAttributions.utmCampaign, status: inquiries.status })
    .from(inquiryAttributions).innerJoin(inquiries, eq(inquiries.id, inquiryAttributions.inquiryId))
    .where(and(eq(inquiryAttributions.channel, DIRECT_CHANNEL), gte(inquiryAttributions.createdAt, range.from), lt(inquiryAttributions.createdAt, range.to)))
    .then(rows => rows.filter(row => !awaitingWholesaleWhatsapp(row.status)));
  const orderIds = rows.filter((r) => r.intent === "pedido").map((r) => r.id);
  const [tracks, paid, inqs] = orderIds.length ? await Promise.all([
    db.select({ id: orderTracks.inquiryId, agreed: orderTracks.agreedMinor, agreedUsd: orderTracks.agreedUsdMinor, cancelled: orderTracks.cancelledAt }).from(orderTracks).where(inArray(orderTracks.inquiryId, orderIds)),
    db.select({ id: orderPayments.inquiryId, total: sql<string>`coalesce(sum(${orderPayments.amountMinor}), 0)` }).from(orderPayments).where(and(inArray(orderPayments.inquiryId, orderIds), eq(orderPayments.status, "confirmado"))).groupBy(orderPayments.inquiryId),
    db.select({ id: inquiries.id, subtotal: inquiries.subtotalMinor, promo: inquiries.promotionDiscountMinor }).from(inquiries).where(inArray(inquiries.id, orderIds)),
  ]) : [[], [], []];
  const paidBy = new Map(paid.map((p) => [p.id, Number(p.total)]));
  const confirmedDeposit = new Set(tracks.filter((t) => {
    const sena = senaFor(t.agreed, "mayorista", t.agreedUsd);
    return t.cancelled === null && sena !== null && (paidBy.get(t.id) ?? 0) >= sena;
  }).map((t) => t.id));
  const estimated = new Map(inqs.map((i) => [i.id, i.subtotal - i.promo]));
  const byCampaign = new Map<string, { label: string; questions: number; orders: number; deposits: number; orderedMinor: number; depositedMinor: number }>();
  for (const r of rows) {
    const label = [r.source ?? "sin fuente", r.medium ?? "sin medio", r.campaign ?? "sin campaña"].join(" · ");
    const m = byCampaign.get(label) ?? { label, questions: 0, orders: 0, deposits: 0, orderedMinor: 0, depositedMinor: 0 };
    if (r.intent === "consulta") m.questions++;
    else { m.orders++; m.orderedMinor += estimated.get(r.id) ?? 0; if (confirmedDeposit.has(r.id)) { m.deposits++; m.depositedMinor += paidBy.get(r.id) ?? 0; } }
    byCampaign.set(label, m);
  }
  const list = [...byCampaign.values()].sort((a, b) => b.orders - a.orders || b.questions - a.questions || a.label.localeCompare(b.label));
  const sum = (k: "questions" | "orders" | "deposits") => list.reduce((n, m) => n + m[k], 0);
  return { campaigns: list, totals: { questions: sum("questions"), orders: sum("orders"), deposits: sum("deposits") } };
}
