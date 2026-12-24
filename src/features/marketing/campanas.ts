import { desc, eq } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings, marketingCampaigns, marketingExports } from "@/db/schema";
import { instagramProfile } from "@/features/admin/storefront";
import { TEMPLATES } from "./plantillas";
import type { CampaignSettings, FxSnapshot, PriceSnapshot, StoryDesign, StorySourceKind } from "./tipos";

/**
 * Campañas de historias guardadas como borrador. Solo la receta (ids, orden, plantillas, ajustes, cotización y precios usados). Nunca imágenes.
 */
const templateIds = TEMPLATES.map((t) => t.id) as [StoryDesign["template"], ...StoryDesign["template"][]];
const text = (max: number) => z.string().max(max);
const num = (min: number, max: number) => z.number().finite().min(min).max(max);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const OverridesSchema = z.object({
  title: text(80), subtitle: text(160), eyebrow: text(60), cta: text(120), priceText: text(40),
  priceScale: num(0.4, 2), bgMode: z.enum(["auto", "marca", "manual"]), bgColor: color,
  cardScale: num(0.5, 1.6), cardX: num(-400, 400), cardY: num(-400, 400), cardTilt: num(-20, 20), shadow: num(0, 1),
  stamp: z.enum(["vendido", "reservado", "agotado"]).nullable(), variant: z.enum(["proximamente"]).nullable(),
  showLogo: z.boolean(), showWeb: z.boolean(), showGrade: z.boolean(), showSet: z.boolean(), showLanguage: z.boolean(), showPrice: z.boolean(), showInstagram: z.boolean(), followLine: z.boolean(),
  showTitle: z.boolean(), showSubtitle: z.boolean(), showEyebrow: z.boolean(), showCta: z.boolean(), showName: z.boolean(),
  titleScale: num(0.4, 2), nameScale: num(0.4, 2),
  sign: text(30), signShape: z.enum(["estrella", "cinta", "circulo"]), signColor: z.enum(["rojo", "lima", "dorado"]), signScale: num(0.4, 2), signX: num(-1000, 1000), signY: num(-1000, 1200),
}).partial().strict();

const itemKey = z.string().regex(/^(single|producto|demo):[A-Za-z0-9_.:-]{1,120}$/);
const StorySchema = z.object({ uid: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), template: z.enum(templateIds), itemKeys: z.array(itemKey).max(9), overrides: OverridesSchema }).strict();
const SettingsSchema = z.object({
  priceMode: z.enum(["usd", "ars", "ambas", "ninguno"]), order: z.enum(["precio-asc", "precio-desc", "recientes", "personalizado", "destacados"]),
  noRepeat: z.boolean(), featuredKeys: z.array(itemKey).max(60), instagram: z.string().max(60), web: z.string().max(60),
  theme: z.enum(["proximos", "stock", "nuevos", "precios"]).nullable().optional(),
  format: z.enum(["historia", "publicacion", "cuadrado"]).optional(),
  offers: z.record(itemKey, z.union([
    z.object({ mode: z.literal("pct"), value: z.number().int().min(1).max(90) }).strict(),
    z.object({ mode: z.enum(["usd", "ars"]), value: z.number().int().positive().max(1_000_000_000_000) }).strict(),
  ])).optional(),
  offerUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
}).strict();
const priceValue = z.number().int().positive().nullable();

export const CampaignInputSchema = z.object({
  name: z.string().trim().min(1, "Poné un nombre a la campaña.").max(80),
  template: z.union([z.enum(templateIds), z.literal("campana")]),
  items: z.array(z.object({ source: z.enum(["single", "producto", "demo"]), id: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/) }).strict()).min(1, "Elegí al menos un producto.").max(60),
  stories: z.array(StorySchema).min(1).max(40),
  settings: SettingsSchema,
  fx: z.object({ rate10k: z.number().int().positive().nullable(), asOf: z.number().int().nonnegative().nullable() }).strict(),
  prices: z.record(itemKey, z.object({ usdMinor: priceValue, arsMinor: priceValue }).strict()),
}).strict();
export type CampaignInput = z.infer<typeof CampaignInputSchema>;

export type CampaignRecord = {
  id: string; name: string; status: "borrador" | "archivada"; template: string;
  items: Array<{ source: StorySourceKind; id: string }>; stories: StoryDesign[]; settings: CampaignSettings;
  fx: Pick<FxSnapshot, "rate10k" | "asOf">; prices: PriceSnapshot; duplicatedFrom: string | null;
  createdAt: number; createdByEmail: string; updatedAt: number; updatedByEmail: string;
};

export class CampaignError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const toRecord = (r: typeof marketingCampaigns.$inferSelect): CampaignRecord => ({
  id: r.id, name: r.name, status: r.status === "archivada" ? "archivada" : "borrador", template: r.template,
  items: r.items as CampaignRecord["items"], stories: r.stories as StoryDesign[], settings: r.settings as CampaignSettings,
  fx: { rate10k: r.fxRate10k, asOf: r.fxAsOf }, prices: r.prices as PriceSnapshot, duplicatedFrom: r.duplicatedFrom,
  createdAt: r.createdAt, createdByEmail: r.createdByEmail, updatedAt: r.updatedAt, updatedByEmail: r.updatedByEmail,
});

/** Las historias solo pueden mostrar productos de la campaña. */
function checkConsistency(input: CampaignInput) {
  const keys = new Set(input.items.map((i) => `${i.source}:${i.id}`));
  for (const s of input.stories) for (const k of s.itemKeys) if (!keys.has(k)) throw new CampaignError(400, "invalid_input", "Una historia usa un producto que no está en la campaña.");
}

const newId = () => `camp-${randomBytes(6).toString("hex")}`;

export async function saveCampaign(db: Db, raw: unknown, actor: { email: string }, id?: string, now = Date.now()): Promise<CampaignRecord> {
  const parsed = CampaignInputSchema.safeParse(raw);
  if (!parsed.success) throw new CampaignError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la campaña.");
  const input = parsed.data;
  checkConsistency(input);
  const values = {
    name: input.name, template: input.template, items: input.items, stories: input.stories, settings: input.settings,
    fxRate10k: input.fx.rate10k, fxAsOf: input.fx.asOf, prices: input.prices, updatedAt: now, updatedByEmail: actor.email,
  };
  if (id) {
    const [row] = await db.update(marketingCampaigns).set(values).where(eq(marketingCampaigns.id, id)).returning();
    if (!row) throw new CampaignError(404, "not_found", "No existe esa campaña.");
    return toRecord(row);
  }
  const [row] = await db.insert(marketingCampaigns).values({ id: newId(), ...values, status: "borrador", createdAt: now, createdByEmail: actor.email }).returning();
  return toRecord(row);
}

export async function getCampaign(db: Db, id: string): Promise<CampaignRecord | null> {
  const [row] = await db.select().from(marketingCampaigns).where(eq(marketingCampaigns.id, id));
  return row ? toRecord(row) : null;
}

export async function listCampaigns(db: Db, limit = 100): Promise<CampaignRecord[]> {
  return (await db.select().from(marketingCampaigns).orderBy(desc(marketingCampaigns.updatedAt)).limit(Math.min(limit, 500))).map(toRecord);
}

/** Copia una campaña como borrador nuevo («(copia)»), con las mismas historias y ajustes. */
export async function duplicateCampaign(db: Db, id: string, actor: { email: string }, now = Date.now()): Promise<CampaignRecord> {
  const src = await getCampaign(db, id);
  if (!src) throw new CampaignError(404, "not_found", "No existe esa campaña.");
  const [row] = await db.insert(marketingCampaigns).values({
    id: newId(), name: `${src.name} (copia)`.slice(0, 80), status: "borrador", template: src.template, items: src.items, stories: src.stories, settings: src.settings,
    fxRate10k: src.fx.rate10k, fxAsOf: src.fx.asOf, prices: src.prices, duplicatedFrom: src.id,
    createdAt: now, createdByEmail: actor.email, updatedAt: now, updatedByEmail: actor.email,
  }).returning();
  return toRecord(row);
}

export async function setCampaignStatus(db: Db, id: string, status: "borrador" | "archivada", actor: { email: string }, now = Date.now()) {
  const [row] = await db.update(marketingCampaigns).set({ status, updatedAt: now, updatedByEmail: actor.email }).where(eq(marketingCampaigns.id, id)).returning();
  if (!row) throw new CampaignError(404, "not_found", "No existe esa campaña.");
  return toRecord(row);
}

/* ------------------------------------------------------------- historial de diseños ------------------------------------------------------------- */

export const ExportInputSchema = z.object({
  campaignId: z.string().regex(/^camp-[a-f0-9]{12}$/).nullable(),
  kind: z.enum(["zip", "png", "compartir"]),
  fileNames: z.array(z.string().regex(/^[A-Za-z0-9._-]{1,90}\.(png|zip)$/)).min(1).max(40),
  itemKeys: z.array(itemKey).max(60),
  templates: z.array(z.enum(templateIds)).max(40),
  final: z.boolean(),
  visualPriceEdits: z.boolean(),
}).strict();

export async function recordExport(db: Db, raw: unknown, actor: { email: string }, now = Date.now()) {
  const parsed = ExportInputSchema.safeParse(raw);
  if (!parsed.success) throw new CampaignError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá la exportación.");
  const e = parsed.data;
  if (e.campaignId && !(await getCampaign(db, e.campaignId))) throw new CampaignError(404, "not_found", "No existe esa campaña.");
  const [row] = await db.insert(marketingExports).values({
    campaignId: e.campaignId, kind: e.kind, fileNames: e.fileNames, itemIds: e.itemKeys, templates: e.templates,
    final: e.final ? 1 : 0, visualPriceEdits: e.visualPriceEdits ? 1 : 0, createdAt: now, actorEmail: actor.email,
  }).returning();
  return row;
}

export async function listExports(db: Db, limit = 100) {
  return db.select({ e: marketingExports, campaignName: marketingCampaigns.name }).from(marketingExports)
    .leftJoin(marketingCampaigns, eq(marketingCampaigns.id, marketingExports.campaignId))
    .orderBy(desc(marketingExports.createdAt), desc(marketingExports.id)).limit(Math.min(limit, 500));
}

/* --------------------------------------------------------------- usuario de Instagram --------------------------------------------------------------- */

/** Usuario de Instagram que se imprime en las historias. Se guarda en `admin_settings`; sin dato, el del perfil de la tienda (si está configurado). */
export const INSTAGRAM_KEY = "marketing_instagram";

export async function getStoryInstagram(db: Db, storefrontInstagram: string): Promise<string> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, INSTAGRAM_KEY));
  const saved = row ? instagramProfile(row.value) : null;
  return saved ?? (instagramProfile(storefrontInstagram) ?? "");
}

export async function setStoryInstagram(db: Db, value: string, actor: { email: string }, now = Date.now()): Promise<string> {
  const trimmed = value.trim();
  const profile = trimmed ? instagramProfile(trimmed) : "";
  if (profile === null) throw new CampaignError(400, "invalid_input", "Escribí el @usuario de Instagram (letras, números, punto o guion bajo).");
  const values = { value: profile, updatedAt: now, updatedByEmail: actor.email };
  await db.insert(adminSettings).values({ key: INSTAGRAM_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
  return profile;
}
