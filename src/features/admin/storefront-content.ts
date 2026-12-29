import "server-only";
import { eq } from "drizzle-orm";
import { cookies, draftMode } from "next/headers";
import { cache } from "react";
import { z } from "zod";
import assets from "@/generated/public-assets.json";
import { banners } from "@/content/banners";
import { catalog } from "@/content/catalog";
import { PAY_ON_DELIVERY_NOTICE, PICKUP_ADDRESS } from "@/content/checkout-options";
import { getDb, type Db } from "@/db/client";
import { lockKey } from "@/db/lock";
import { adminSettings } from "@/db/schema";
import { SaleError } from "@/features/sales/errors";
import { parseWhatsappNumber } from "@/features/inquiries/whatsapp-number";
import { getUser } from "@/server/session";
import { isAdmin } from "@/server/admin";

/**
 * Contenido editable de la tienda (textos, aviso superior, banners, destacados, contacto y ayuda). Es SOLO informativo:
 * no participa en precios, cobros, descuentos ni stock (esas reglas siguen en `politicas`, `promos`, `cart/validation` y ventas).
 * Se guarda aparte de `storefront_display` (visibilidad y orden), con borrador privado para la vista previa del panel.
 */
const KEY = "storefront_content";
const DRAFT_KEY = "storefront_content_draft";
export const PREVIEW_COOKIE = "vista_previa_tienda";
const assetSet = new Set(assets as string[]);

const text = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`).default("");
/** Destino de un botón: ruta interna («/…») o enlace https. Vacío = el destino por defecto. */
export function validHref(value: string) {
  if (!value) return true;
  if (/^\/(?!\/)[^\s]*$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}
/** Imagen: un archivo que exista en la carpeta pública del sitio. */
/** Imágenes que se pueden elegir para un banner (carpetas de banners y colecciones). */
export const bannerImageChoices = (assets as string[]).filter((a) => /^images\/(banners|inicio)\/.+\.(webp|png|jpe?g|avif)$/i.test(a)).map((a) => `/${a}`);
export function validImage(value: string) {
  return !value || (value.startsWith("/") && assetSet.has(value.slice(1)) && /\.(webp|png|jpe?g|avif)$/i.test(value));
}
const href = z.string().trim().max(300).default("").refine(validHref, "El destino tiene que empezar con «/» o ser un enlace https://.");
const image = z.string().trim().max(300).default("").refine(validImage, "La imagen tiene que ser un archivo existente de la tienda (por ejemplo /images/banners/…).");
const social = z.string().trim().max(300).default("").refine((v) => !v || (validHref(v) && v.startsWith("https://")), "Usá un enlace https://.");

const bannerIds = banners.map((b) => b.expansionId);
const expansionIds = new Set(catalog.expansions.map((e) => e.id));
const productIds = new Set(catalog.products.filter((p) => !p.retired).map((p) => p.id));

export const contentSchema = z.object({
  announcement: z.object({
    enabled: z.boolean().default(true),
    primary: text(80),
    secondary: text(160),
    href,
  }).default({ enabled: true, primary: "", secondary: "", href: "" }),
  banners: z.record(z.string(), z.object({ title: text(60), tagline: text(220), image, ctaText: text(30), ctaHref: href })).default({})
    .refine((r) => Object.keys(r).every((id) => bannerIds.includes(id)), "Hay un banner que ya no existe."),
  featuredProducts: z.array(z.string()).max(8, "Elegí hasta 8 productos destacados.").default([])
    .refine((ids) => ids.every((id) => productIds.has(id)), "Hay un producto destacado que ya no está en el catálogo."),
  featuredCollections: z.array(z.string().max(100)).max(20).default([])
    .refine((ids) => ids.every((id) => expansionIds.has(id)), "Hay una colección destacada que ya no existe."),
  contact: z.object({
    whatsappNumber: z.string().trim().max(30).default("").refine((v) => !v || parseWhatsappNumber(v) !== null, "Escribí el número con código de país, por ejemplo +54 9 11 1234 5678."),
    hours: text(160),
    pickupNote: text(240),
    shippingText: text(240),
    payOnDelivery: text(160),
    paymentMethodsText: text(240),
    facebook: social,
    tiktok: social,
  }).default({ whatsappNumber: "", hours: "", pickupNote: "", shippingText: "", payOnDelivery: "", paymentMethodsText: "", facebook: "", tiktok: "" }),
  faq: z.array(z.object({ q: z.string().trim().min(3, "Escribí la pregunta.").max(160), a: z.string().trim().min(3, "Escribí la respuesta.").max(800) })).max(15).default([]),
});
export type StoreContent = z.infer<typeof contentSchema>;

/** Valores actuales de la tienda (los que estaban escritos en el código): punto de partida y respaldo de cada campo vacío. */
export const CONTENT_DEFAULTS = {
  announcementPrimary: "Pagá la mitad del envío por correo · Retiro gratis en Ramos Mejía",
  announcementSecondary: PAY_ON_DELIVERY_NOTICE,
  pickupNote: "Consultá por WhatsApp el horario para retirar y la dirección exacta.",
  shippingText: "Correo a domicilio a todo el país y moto en CABA y AMBA.",
  payOnDelivery: PAY_ON_DELIVERY_NOTICE,
  paymentMethodsText: "Mercado Pago con dinero en cuenta, transferencia o efectivo a coordinar.",
  hours: "",
  ctaText: "Ver productos",
} as const;

export const emptyContent: StoreContent = contentSchema.parse({});

async function readKey(db: Db, key: string) {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, key));
  if (!row) return { content: emptyContent, version: 0, exists: false };
  try {
    const parsed = contentSchema.safeParse(JSON.parse(row.value));
    if (parsed.success) return { content: parsed.data, version: row.updatedAt, exists: true };
  } catch { /* ilegible: se usan los valores por defecto y se puede volver a guardar */ }
  return { content: emptyContent, version: row.updatedAt, exists: true };
}

export async function readStoreContent(db: Db) {
  const saved = await readKey(db, KEY);
  const draft = await readKey(db, DRAFT_KEY);
  return { content: saved.content, version: saved.version, draft: draft.exists ? draft.content : null };
}

/** Lo que ve la tienda: lo guardado, o el borrador si quien mira es el administrador con la vista previa activa. */
export const storeContentOnce = cache(async (): Promise<StoreContent> => {
  const db = getDb();
  try {
    // El modo borrador de Next saltea las páginas guardadas. Sin él no se leen cookies: así la página pública es igual para todos y se puede guardar.
    if ((await draftMode()).isEnabled && (await cookies()).get(PREVIEW_COOKIE)?.value === "1" && isAdmin(await getUser())) {
      const draft = await readKey(db, DRAFT_KEY);
      if (draft.exists) return draft.content;
    }
  } catch { /* fuera de una solicitud (scripts): sin vista previa */ }
  return (await readKey(db, KEY)).content;
});

/** Contenido publicado (sin borrador): lo usan las reglas que arman enlaces de WhatsApp para pedidos. */
export const savedStoreContentOnce = cache(async (): Promise<StoreContent> => (await readKey(getDb(), KEY)).content);

/** Valores efectivos para mostrar: cada campo vacío vuelve al texto actual de la tienda. */
export function resolvedContact(c: StoreContent) {
  return {
    hours: c.contact.hours || CONTENT_DEFAULTS.hours,
    pickupAddress: PICKUP_ADDRESS,
    pickupNote: c.contact.pickupNote || CONTENT_DEFAULTS.pickupNote,
    shippingText: c.contact.shippingText || CONTENT_DEFAULTS.shippingText,
    payOnDelivery: c.contact.payOnDelivery || CONTENT_DEFAULTS.payOnDelivery,
    paymentMethodsText: c.contact.paymentMethodsText || CONTENT_DEFAULTS.paymentMethodsText,
    whatsappNumber: c.contact.whatsappNumber ? parseWhatsappNumber(c.contact.whatsappNumber) : null,
    facebook: c.contact.facebook || null,
    tiktok: c.contact.tiktok || null,
  };
}

export function applyBannerContent<T extends { expansionId: string; title: string; tagline: string; art: { src: string } }>(banner: T, c: StoreContent): T & { ctaText?: string; ctaHref?: string } {
  const o = c.banners[banner.expansionId];
  if (!o) return banner;
  return { ...banner, title: o.title || banner.title, tagline: o.tagline || banner.tagline, art: o.image ? { ...banner.art, src: o.image } : banner.art, ctaText: o.ctaText || undefined, ctaHref: o.ctaHref || undefined };
}

function parse(input: unknown) {
  const r = contentSchema.extend({ expectedVersion: z.number().int().min(0).optional() }).safeParse(input);
  if (!r.success) throw new SaleError(400, "invalid_input", r.error.issues[0]?.message ?? "Revisá la configuración.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

async function write(db: Db, key: string, content: StoreContent, email: string, expectedVersion?: number) {
  return db.transaction(async (tx) => {
    await lockKey(tx, `setting:${key}`);
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, key));
    if (expectedVersion !== undefined && (row?.updatedAt ?? 0) !== expectedVersion) throw new SaleError(409, "stale", "La configuración cambió en otra pestaña. Recargá la página antes de guardar.");
    const value = JSON.stringify(content);
    if (row?.value === value) return { version: row.updatedAt };
    const version = Math.max(Date.now(), (row?.updatedAt ?? 0) + 1);
    await tx.insert(adminSettings).values({ key, value, updatedAt: version, updatedByEmail: email }).onConflictDoUpdate({ target: adminSettings.key, set: { value, updatedAt: version, updatedByEmail: email } });
    return { version };
  });
}

/** Publica: guarda el contenido y descarta el borrador. */
export async function saveStoreContent(db: Db, input: unknown, email: string) {
  const { expectedVersion, ...content } = parse(input);
  if (expectedVersion === undefined) throw new SaleError(400, "invalid_input", "Falta la versión de la configuración. Recargá la página.");
  const saved = await write(db, KEY, content, email, expectedVersion);
  await db.delete(adminSettings).where(eq(adminSettings.key, DRAFT_KEY));
  return saved;
}

/** Borrador privado para la vista previa: la tienda pública no lo lee. */
export async function saveStoreContentDraft(db: Db, input: unknown, email: string) {
  const { expectedVersion: _ignored, ...content } = parse(input);
  void _ignored;
  return write(db, DRAFT_KEY, content, email);
}

export async function discardStoreContentDraft(db: Db) {
  await db.delete(adminSettings).where(eq(adminSettings.key, DRAFT_KEY));
  return { discarded: true };
}
