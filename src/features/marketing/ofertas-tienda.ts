import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings, productAudit } from "@/db/schema";
import { listAllProducts } from "@/features/catalog/data";
import { applyStoreOffers, catalogPrices, OFFER_DAY, parseStoreOffers, STORE_OFFERS_KEY, storeToday, type StoreOffer, type StoreOffers } from "@/features/catalog/ofertas-tienda";
import { loadStoreOffers } from "@/features/catalog/overrides";
import { currentRate } from "@/features/fx/service";
import { CampaignError } from "./campanas";
import { applyOffer } from "./ofertas";
import { storyItemFromProduct } from "./privacidad";
import type { ActiveStoreOffer } from "./tipos";

const productId = z.string().min(1).max(120).regex(/^[A-Za-z0-9_.:-]+$/);
const ApplySchema = z.object({
  until: z.string({ error: "Elegí hasta qué día vale la oferta." }).regex(OFFER_DAY, "Elegí hasta qué día vale la oferta."),
  offers: z.array(z.object({ productId, mode: z.enum(["pct", "usd", "ars"]), value: z.number().int().positive().max(100_000_000_000) }).strict()).min(1, "Elegí al menos un producto.").max(200, "Son demasiados productos juntos."),
}).strict();
const RemoveSchema = z.object({ productId }).strict();
type Actor = { id: string; email: string };

const invalid = (e: z.ZodError) => new CampaignError(400, "invalid_input", e.issues[0]?.message ?? "Revisá la oferta.");

/** Ofertas vigentes con el precio que se está cobrando. `applies: false` = el catálogo ya vale lo mismo o menos y se cobra ese. */
export async function activeStoreOffers(db: Db, now = Date.now()): Promise<ActiveStoreOffer[]> {
  const offers = await loadStoreOffers(db);
  const today = storeToday(now);
  const ids = Object.keys(offers).filter((id) => offers[id].until >= today);
  if (!ids.length) return [];
  const fx = await currentRate(db);
  const base = catalogPrices(await listAllProducts(fx, db));
  const live = new Map(applyStoreOffers(base, offers, fx.rate10k, now).map((p) => [p.id, p]));
  return ids.map((id) => {
    const p = live.get(id), o = offers[id];
    const before = !p ? null : o.currency === "usd" ? (p.offer?.previousUsdMinor ?? p.priceUsdMinor ?? null) : (p.offer?.previousMinor ?? p.priceMinor);
    return { productId: id, title: p?.title ?? id, currency: o.currency, beforeMinor: before, priceMinor: o.priceMinor, until: o.until, applies: Boolean(p?.offer) };
  }).sort((a, b) => a.until.localeCompare(b.until) || a.title.localeCompare(b.title, "es"));
}

async function change(db: Db, actor: Actor, now: number, edit: (all: StoreOffers) => Array<{ id: string; sku: string; next: StoreOffer | null }>) {
  await db.transaction(async (tx) => {
    await lockKey(tx, `setting:${STORE_OFFERS_KEY}`);
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, STORE_OFFERS_KEY));
    const today = storeToday(now);
    // Las vencidas ya no rigen: se limpian al guardar.
    const all = Object.fromEntries(Object.entries(parseStoreOffers(row?.value)).filter(([, o]) => o.until >= today));
    const changes = edit(all);
    if (!changes.length) return;
    const audit = changes.map(({ id, sku, next }) => {
      const old = all[id] ?? null;
      if (next) all[id] = next; else delete all[id];
      return { productId: id, sku, field: "store_offer", oldValue: JSON.stringify(old), newValue: JSON.stringify(next), userId: actor.id, userEmail: actor.email, createdAt: now };
    });
    const values = { value: JSON.stringify(all), updatedAt: now, updatedByEmail: actor.email };
    await tx.insert(adminSettings).values({ key: STORE_OFFERS_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    await tx.insert(productAudit).values(audit);
  });
}

/** Pone en oferta los productos elegidos (o reemplaza la oferta que tenían). El precio lo calcula el servidor sobre el catálogo vigente; si uno no baja de precio, no se aplica ninguno. */
export async function applyOffersToStore(db: Db, raw: unknown, actor: Actor, now = Date.now()): Promise<ActiveStoreOffer[]> {
  const parsed = ApplySchema.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error);
  const { until, offers } = parsed.data;
  if (until < storeToday(now)) throw new CampaignError(400, "invalid_input", "Esa fecha ya pasó: elegí hasta qué día vale la oferta.");
  if (new Set(offers.map((o) => o.productId)).size !== offers.length) throw new CampaignError(400, "invalid_input", "Un producto está repetido.");
  const fx = await currentRate(db);
  const products = new Map(catalogPrices(await listAllProducts(fx, db)).map((p) => [p.id, p]));
  const next = offers.map(({ productId: id, mode, value }) => {
    const p = products.get(id);
    if (!p || p.retired) throw new CampaignError(400, "invalid_input", p ? `«${p.title}» está retirado de la tienda.` : "Uno de los productos no está publicado en la tienda.");
    // Los pesos van sin centavos, como el resto de la tienda.
    const item = applyOffer(storyItemFromProduct(p), { mode, value: mode === "ars" ? Math.floor(value / 100) * 100 : value }, fx.rate10k);
    const currency = mode !== "ars" && p.priceUsdMinor ? "usd" as const : "ars" as const;
    const price = currency === "usd" ? item.priceUsdMinor : item.priceArsMinor;
    const base = currency === "usd" ? p.priceUsdMinor : p.priceMinor;
    const offer: StoreOffer | null = item.offerPct === undefined || !price || !base ? null : { currency, priceMinor: price, baseMinor: base, pct: item.offerPct, until, at: now };
    if (!offer || !applyStoreOffers([p], { [id]: offer }, fx.rate10k, now)[0].offer) throw new CampaignError(400, "invalid_input", `El precio de oferta de «${p.title}» tiene que ser menor al del catálogo.`);
    return { id, sku: p.sku, next: offer };
  });
  await change(db, actor, now, () => next);
  return activeStoreOffers(db, now);
}

export async function removeStoreOffer(db: Db, raw: unknown, actor: Actor, now = Date.now()): Promise<ActiveStoreOffer[]> {
  const parsed = RemoveSchema.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error);
  const id = parsed.data.productId;
  const product = (await listAllProducts(undefined, db)).find((p) => p.id === id);
  await change(db, actor, now, (all) => (Object.hasOwn(all, id) ? [{ id, sku: product?.sku ?? id, next: null }] : []));
  return activeStoreOffers(db, now);
}
