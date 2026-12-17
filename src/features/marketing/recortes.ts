import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { adminSettings } from "@/db/schema";
import { normalizeRotation } from "@/lib/crop-geometry";
import { CampaignError } from "./campanas";
export { photoFingerprint } from "./huella";

/**
 * Recortes hechos en el editor de historias, guardados POR PRODUCTO (clave `single:…`/`producto:…`) para no volver a recortar ni gastar créditos
 * de IA en cada campaña. Solo se guarda la receta (recuadro y giro, en coordenadas de la foto original) y una huella de la foto sobre la que se hizo:
 * si la foto del producto cambia, el recorte viejo deja de aplicarse. No se guardan imágenes y no cambia la ficha de la tienda.
 * Vive en `admin_settings` (sin migración), con un tope de entradas.
 */
export const STORY_CROPS_KEY = "marketing_recortes";
export const STORY_CROPS_LIMIT = 1500;

const unit = z.number().finite().min(0).max(1);
const Box = z.object({ x: unit, y: unit, w: z.number().finite().gt(0).max(1), h: z.number().finite().gt(0).max(1) }).strict()
  .refine((b) => b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001, "El recorte se sale de la foto.");
const itemKey = z.string().regex(/^(single|producto|demo):[A-Za-z0-9_.:-]{1,120}$/);
const photo = z.string().regex(/^[a-z0-9-]{1,40}$/);

export const StoryCropInputSchema = z.union([
  z.object({ key: itemKey, photo, crop: Box.nullable(), rotation: z.number().finite().min(-360).max(360) }).strict(),
  z.object({ key: itemKey, remove: z.literal(true) }).strict(),
]);

export type StoryCrop = { photo: string; crop: { x: number; y: number; w: number; h: number } | null; rotation: number; at: number };
export type StoryCrops = Record<string, StoryCrop>;

function parse(value: string | undefined): StoryCrops {
  if (!value) return {};
  try {
    const raw = JSON.parse(value) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: StoryCrops = {};
    for (const [k, v] of Object.entries(raw as Record<string, StoryCrop>)) {
      if (itemKey.safeParse(k).success && v && typeof v.photo === "string" && typeof v.rotation === "number") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getStoryCrops(db: Db): Promise<StoryCrops> {
  const [row] = await db.select().from(adminSettings).where(eq(adminSettings.key, STORY_CROPS_KEY));
  return parse(row?.value);
}

/** Guarda (o borra) el recorte de un producto. Devuelve lo guardado para ese producto (null si se borró o quedó sin recorte). */
export async function saveStoryCrop(db: Db, raw: unknown, actor: { email: string }, now = Date.now()): Promise<StoryCrop | null> {
  const parsed = StoryCropInputSchema.safeParse(raw);
  if (!parsed.success) throw new CampaignError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Revisá el recorte.");
  const input = parsed.data;
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(adminSettings).where(eq(adminSettings.key, STORY_CROPS_KEY)).for("update");
    const all = parse(row?.value);
    let saved: StoryCrop | null = null;
    if ("remove" in input) delete all[input.key];
    else {
      const rotation = normalizeRotation(input.rotation);
      const crop = input.crop ? { x: round(input.crop.x), y: round(input.crop.y), w: round(input.crop.w), h: round(input.crop.h) } : null;
      if (!crop && !rotation) delete all[input.key];
      else saved = all[input.key] = { photo: input.photo, crop, rotation, at: now };
    }
    // Tope: se descartan los más viejos.
    const keys = Object.keys(all);
    if (keys.length > STORY_CROPS_LIMIT) for (const k of keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - STORY_CROPS_LIMIT)) delete all[k];
    const values = { value: JSON.stringify(all), updatedAt: now, updatedByEmail: actor.email };
    await tx.insert(adminSettings).values({ key: STORY_CROPS_KEY, ...values }).onConflictDoUpdate({ target: adminSettings.key, set: values });
    return saved;
  });
}

const round = (v: number) => Math.round(v * 10000) / 10000;
