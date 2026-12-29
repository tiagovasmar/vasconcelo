import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { z } from "zod";
import { banners, featuredBannerIds } from "@/content/banners";
import { catalog } from "@/content/catalog";
import { store } from "@/content/store";
import { getDb, type Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";

const key = "storefront_display";
const visibility = z.enum(["mostrar", "ocultar"]);
const profileName = /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/i;

export function instagramProfile(value: string): string | null {
  const input = value.trim();
  if (profileName.test(input.replace(/^@/, ""))) return input.replace(/^@/, "");
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || !["instagram.com", "www.instagram.com"].includes(url.host) || url.username || url.password) return null;
    const name = url.pathname.replace(/^\/|\/$/g, "");
    return profileName.test(name) ? name : null;
  } catch {
    return null;
  }
}

function whatsappInvite(value: string): string | null {
  try {
    const url = new URL(value);
    const code = /^\/([A-Za-z0-9_-]{8,100})\/?$/.exec(url.pathname)?.[1];
    if (url.protocol !== "https:" || url.host !== "chat.whatsapp.com" || url.username || url.password || !code) return null;
    return "https://chat.whatsapp.com/" + code;
  } catch {
    return null;
  }
}

const homeDefaults = {
  games: true, inStock: true, singles: true, upcoming: true, formats: true, cards: true,
  carousel: true, collections: true, featured: true, community: true, buyingGuide: true, wholesale: true,
};
const bannerIds = banners.map((banner) => banner.expansionId);
const previousBanners = bannerIds.filter(id => !featuredBannerIds.includes(id));
const carouselDefaults = { order: bannerIds, hidden: previousBanners, autoplay: true, placement: "top" as const };
const bannerIdList = z.array(z.string().min(1).max(100)).max(100);
const configSchema = z.object({
  instagram: z.string().trim().max(300).refine((s) => !s || instagramProfile(s) !== null, "Ingresá el @usuario o el enlace HTTPS del perfil de Instagram."),
  upcomingEnabled: z.boolean(),
  whatsappGroupUrl: z.string().trim().max(300).refine(value => whatsappInvite(value) !== null, "Ingresá un enlace de invitación de chat.whatsapp.com.").default(store.whatsappGroupUrl),
  homeSections: z.object({
    games: z.boolean().default(true),
    community: z.boolean().default(true),
    inStock: z.boolean().default(true),
    singles: z.boolean().default(true),
    upcoming: z.boolean().default(true),
    formats: z.boolean().default(true),
    cards: z.boolean().default(true),
    carousel: z.boolean().default(true),
    collections: z.boolean().default(true),
    featured: z.boolean().default(true),
    buyingGuide: z.boolean().default(true),
    wholesale: z.boolean().default(true),
  }).default(homeDefaults),
  homeCarousel: z.object({
    order: bannerIdList.default([]),
    hidden: bannerIdList.default([]),
    autoplay: z.boolean().default(true),
    placement: z.enum(["top", "after-cards"]).default("top"),
  }).default(carouselDefaults),
  products: z.record(z.string(), visibility),
});
export type StorefrontConfig = z.infer<typeof configSchema>;
const defaults: StorefrontConfig = { instagram: "vasconcelo.tcg", upcomingEnabled: true, whatsappGroupUrl: store.whatsappGroupUrl, homeSections: homeDefaults, homeCarousel: carouselDefaults, products: {} };

export function normalizeCarousel(carousel: StorefrontConfig["homeCarousel"]) {
  // Un banner nuevo entra en su lugar del orden de fábrica (los que van adelante de todo quedan adelante), no al final de lo que ordenó el dueño.
  // Aplicar la selección inicial sólo a configuraciones anteriores a esta tanda.
  const legacy = !carousel.order.some(id => ["cn30", "fb12", "fb11", "eb05", "op18"].includes(id));
  const hidden = legacy ? [...carousel.hidden, ...previousBanners] : carousel.hidden;
  const order = [...new Set(legacy ? [...featuredBannerIds, ...carousel.order] : carousel.order)].filter((id) => bannerIds.includes(id));
  bannerIds.forEach((id, i) => { if (!order.includes(id)) order.splice(i ? order.indexOf(bannerIds[i - 1]) + 1 : 0, 0, id); });
  return {
    ...carousel,
    order,
    hidden: [...new Set(hidden)].filter((id) => bannerIds.includes(id)),
  };
}

export async function readStorefrontConfig(db: Db) {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, key));
  if (row) try {
    const parsed = configSchema.safeParse(JSON.parse(row.value));
    if (parsed.success) return {
      config: { ...parsed.data, homeCarousel: normalizeCarousel(parsed.data.homeCarousel), instagram: instagramProfile(parsed.data.instagram) ?? "", whatsappGroupUrl: whatsappInvite(parsed.data.whatsappGroupUrl) ?? store.whatsappGroupUrl },
      version: row.updatedAt,
    };
  } catch {
    // El formulario permite volver a guardar el ajuste si el valor almacenado es ilegible.
  }
  return { config: defaults, version: row?.updatedAt ?? 0 };
}

export const storefrontOnce = cache(async () => (await readStorefrontConfig(getDb())).config);

export async function saveStorefrontConfig(db: Db, input: unknown, email: string) {
  const result = configSchema.extend({ expectedVersion: z.number().int().min(0) }).safeParse(input);
  if (!result.success) throw new SaleError(400, "invalid_input", result.error.issues[0]?.message ?? "Revisá la configuración.");
  const { expectedVersion, products, ...settings } = result.data;
  const eligible = new Set(catalog.products.filter((p) => !p.retired).map((p) => p.id));
  const currentProducts = Object.fromEntries(Object.entries(products).filter(([id]) => eligible.has(id)));
  const config = {
    ...settings,
    homeCarousel: normalizeCarousel(settings.homeCarousel),
    instagram: instagramProfile(settings.instagram) ?? "",
    whatsappGroupUrl: whatsappInvite(settings.whatsappGroupUrl) ?? store.whatsappGroupUrl,
    products: currentProducts,
  };
  return db.transaction(async (tx) => {
    await lockKey(tx, `setting:${key}`);
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, key));
    if ((row?.updatedAt ?? 0) !== expectedVersion) throw new SaleError(409, "stale", "La configuración cambió. Recargá la página antes de guardar.");
    const value = JSON.stringify(config);
    if (row?.value === value) return { config, version: row.updatedAt };
    const version = Math.max(Date.now(), expectedVersion + 1);
    const values = { value, updatedAt: version, updatedByEmail: email };
    await tx.insert(adminSettings).values({ key, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return { config, version };
  });
}
