import { eq, like, or } from "drizzle-orm";
import { z } from "zod";
import { catalog } from "@/content/catalog";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { sha } from "@/features/pedidos/service";
import { suggestMatch } from "./coincidencias";
import type { Offer } from "./lectura";
import { readStore, storeUrl } from "./red";

/**
 * Precios de otras tiendas (25/12/2026). Vive en `admin_settings` con prefijo `mercado:` (sin migración): una entrada por tienda con su última lectura,
 * una por precio cargado a mano y una con lo que el dueño confirmó. Nunca cambia un precio propio.
 */
const DAY = 86_400_000;
const SOURCE = "mercado:tienda:", MANUAL = "mercado:manual:", MATCHES = "mercado:coincidencias";
export const FRESH_DAYS = 21;
export const IGNORED = "no";
export type Source = { id: string; name: string; url: string; addedAt: number; triedAt: number | null; readAt: number | null; error: string | null; offers: Offer[] };
export type ManualPrice = { id: string; productId: string; store: string; amountMinor: number; currency: "ARS" | "USD"; url: string | null; seenAt: number };
const offerKey = (o: Pick<Offer, "url" | "name">) => sha(`${o.url}|${o.name}`).slice(0, 24);
const parse = <T,>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  if (!r.success) throw new SaleError(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá los datos.");
  return r.data;
};
const product = z.string().refine((id) => catalog.products.some((p) => p.id === id && !p.retired), "Elegí un producto de la tienda.");
const safe = <T,>(text: string): T | null => { try { return JSON.parse(text) as T; } catch { return null; } };

export async function loadMarket(db: Db) {
  const rows = await db.select().from(adminSettings).where(or(like(adminSettings.key, "mercado:%")));
  const of = <T,>(prefix: string) => rows.filter((r) => r.key.startsWith(prefix)).flatMap((r) => safe<T>(r.value) ?? []) as T[];
  return {
    sources: of<Source>(SOURCE).sort((a, b) => a.name.localeCompare(b.name, "es")),
    manual: of<ManualPrice>(MANUAL).sort((a, b) => b.seenAt - a.seenAt),
    matches: safe<Record<string, string>>(rows.find((r) => r.key === MATCHES)?.value ?? "{}") ?? {},
  };
}

const put = (db: Pick<Db, "insert">, key: string, value: unknown, email: string, now: number) => {
  const row = { value: JSON.stringify(value), updatedAt: now, updatedByEmail: email };
  return db.insert(adminSettings).values({ key, ...row }).onConflictDoUpdate({ target: adminSettings.key, set: row });
};

export async function addSource(db: Db, body: unknown, email: string, read = readStore, now = Date.now()) {
  const v = parse(z.object({ name: z.string().trim().min(2, "Poné el nombre de la tienda.").max(60), url: z.string().trim().min(8, "Pegá el enlace.").max(400) }), body);
  const url = storeUrl(v.url).href, id = sha(url).slice(0, 16);
  const { sources } = await loadMarket(db);
  if (sources.some((s) => s.id === id)) throw new SaleError(409, "order_rule", "Esa página ya está en la lista.");
  if (sources.length >= 60) throw new SaleError(409, "order_rule", "Llegaste al máximo de 60 páginas.");
  // Se lee antes de guardar: una página sin precios no queda en la lista.
  const offers = await read(url);
  const source: Source = { id, name: v.name, url, addedAt: now, triedAt: now, readAt: now, error: null, offers };
  await put(db, SOURCE + id, source, email, now);
  return { id, offers: offers.length };
}

export async function refreshSource(db: Db, id: string, email: string, read = readStore, now = Date.now()) {
  const key = SOURCE + parse(z.string().regex(/^[a-f0-9]{16}$/, "La tienda no existe."), id);
  const load = async (q: Pick<Db, "select">) => { const [row] = await q.select().from(adminSettings).where(eq(adminSettings.key, key)); return row ? safe<Source>(row.value) : null; };
  const source = await load(db);
  if (!source) throw new SaleError(404, "not_found", "La tienda no existe.");
  if (source.triedAt && now - source.triedAt < 10 * 60_000) throw new SaleError(429, "order_rule", `«${source.name}» se leyó hace menos de 10 minutos.`);
  let result: { offers: Offer[] } | { error: string };
  try { result = { offers: await read(source.url) }; } catch (e) { result = { error: e instanceof SaleError ? e.message : "No se pudo leer la tienda." }; }
  await db.transaction(async (tx) => {
    await lockKey(tx, `setting:${key}`);
    // Si la quitaron mientras se leía, no vuelve a aparecer. Con un error se conserva la última lectura buena, con su fecha.
    const current = await load(tx);
    if (!current) return;
    await put(tx, key, "offers" in result ? { ...current, offers: result.offers, readAt: now, triedAt: now, error: null } : { ...current, triedAt: now, error: result.error }, email, now);
  });
  return "offers" in result ? { ok: true, offers: result.offers.length, error: null } : { ok: false, offers: 0, error: result.error };
}

/** Lectura diaria: las que hace más tiempo no se leen, de a pocas por corrida. */
export async function refreshDue(db: Db, limit = 1, read = readStore, now = Date.now()) {
  const due = (await loadMarket(db)).sources.filter((s) => (s.triedAt ?? 0) < now - 20 * 3_600_000).sort((a, b) => (a.triedAt ?? 0) - (b.triedAt ?? 0)).slice(0, limit);
  const out = [];
  for (const s of due) out.push({ id: s.id, ...await refreshSource(db, s.id, "sistema", read, now) });
  return out;
}

export async function removeSource(db: Db, id: string) {
  await db.delete(adminSettings).where(eq(adminSettings.key, SOURCE + parse(z.string().regex(/^[a-f0-9]{16}$/), id)));
  return { ok: true };
}

/** Confirma (producto), descarta («no») o deshace (null) a qué producto corresponde cada artículo de otra tienda. */
export async function saveMatches(db: Db, body: unknown, email: string, now = Date.now()) {
  const v = parse(z.object({ matches: z.array(z.object({ offer: z.string().regex(/^[a-f0-9]{24}$/), productId: z.union([product, z.literal(IGNORED), z.null()]) })).min(1).max(500) }), body);
  return db.transaction(async (tx) => {
    await lockKey(tx, `setting:${MATCHES}`);
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, MATCHES));
    const map = new Map(Object.entries(safe<Record<string, string>>(row?.value ?? "{}") ?? {}));
    for (const m of v.matches) if (m.productId === null) map.delete(m.offer); else map.set(m.offer, m.productId);
    await put(tx, MATCHES, Object.fromEntries(map), email, now);
    return { ok: true, count: v.matches.length };
  });
}

export async function addManualPrice(db: Db, body: unknown, email: string, now = Date.now()) {
  const v = parse(z.object({
    productId: product, store: z.string().trim().min(2, "Poné dónde lo viste.").max(60), amountMinor: z.number({ error: "Escribí el precio." }).int().positive("El precio tiene que ser mayor que cero.").max(1e12),
    currency: z.enum(["ARS", "USD"]), url: z.string().trim().max(400).refine((u) => /^https?:\/\//i.test(u), "El enlace tiene que empezar con https://.").nullish(),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  }), body);
  const id = sha(`mercado-manual:${v.idempotencyKey}`).slice(0, 16);
  const row: ManualPrice = { id, productId: v.productId, store: v.store, amountMinor: v.amountMinor, currency: v.currency, url: v.url ?? null, seenAt: now };
  const done = await db.insert(adminSettings).values({ key: MANUAL + id, value: JSON.stringify(row), updatedAt: now, updatedByEmail: email }).onConflictDoNothing().returning({ key: adminSettings.key });
  return { id, replayed: !done.length };
}
export async function removeManualPrice(db: Db, id: string) {
  await db.delete(adminSettings).where(eq(adminSettings.key, MANUAL + parse(z.string().regex(/^[a-f0-9]{16}$/), id)));
  return { ok: true };
}

export type MarketPrice = { key: string; store: string; name: string; url: string | null; arsMinor: number; available: boolean | null; at: number; manual: boolean; old: boolean };
export type MarketRow = { productId: string; prices: MarketPrice[]; stores: number; min: number | null; median: number | null; max: number | null };
export type PendingOffer = { key: string; store: string; name: string; url: string; amountMinor: number; currency: "ARS" | "USD"; available: boolean | null; suggested: string | null };

/** Compara solo lo confirmado, con stock y visto hace poco. De cada tienda cuenta su precio más bajo, así una con muchas publicaciones no pesa más. */
export function compareMarket({ sources, manual, matches }: Awaited<ReturnType<typeof loadMarket>>, rate10k: number | null, now = Date.now()): { rows: MarketRow[]; pending: PendingOffer[]; ignored: number } {
  const ars = (amount: number, currency: string) => currency === "ARS" ? amount : rate10k ? Math.round(amount * rate10k / 10_000) : null;
  const byProduct = new Map<string, MarketPrice[]>(), pending: PendingOffer[] = [];
  const add = (productId: string, price: Omit<MarketPrice, "arsMinor" | "old">, amount: number, currency: string) => {
    const arsMinor = ars(amount, currency);
    if (arsMinor !== null) byProduct.set(productId, [...(byProduct.get(productId) ?? []), { ...price, arsMinor, old: price.at < now - FRESH_DAYS * DAY }]);
  };
  let ignored = 0;
  const seen = new Set<string>();
  for (const s of sources) for (const o of s.offers) {
    const key = offerKey(o), match = matches[key];
    if (seen.has(key)) continue;
    seen.add(key);
    if (match === IGNORED) ignored++;
    else if (match) add(match, { key, store: s.name, name: o.name, url: o.url, available: o.available, at: s.readAt ?? s.addedAt, manual: false }, o.amountMinor, o.currency);
    else pending.push({ key, store: s.name, ...o, suggested: suggestMatch(o.name, s.url) });
  }
  for (const m of manual) add(m.productId, { key: m.id, store: m.store, name: m.store, url: m.url, available: null, at: m.seenAt, manual: true }, m.amountMinor, m.currency);
  const rows = [...byProduct].map(([productId, prices]): MarketRow => {
    const cheapest = new Map<string, number>();
    for (const p of prices) if (p.available !== false && !p.old) cheapest.set(p.store.toLowerCase(), Math.min(p.arsMinor, cheapest.get(p.store.toLowerCase()) ?? Infinity));
    const sorted = [...cheapest.values()].sort((a, b) => a - b), mid = sorted.length >> 1;
    return { productId, prices: prices.sort((a, b) => Number(a.available === false || a.old) - Number(b.available === false || b.old) || a.arsMinor - b.arsMinor), stores: sorted.length,
      min: sorted[0] ?? null, max: sorted.at(-1) ?? null, median: !sorted.length ? null : sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2) };
  });
  return { rows, pending: pending.sort((a, b) => Number(!a.suggested) - Number(!b.suggested) || a.name.localeCompare(b.name, "es")), ignored };
}
