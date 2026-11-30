import { z } from "zod";

export const normalizeCoupon = (value: string) => value.trim().toUpperCase();
export const CouponCode = z.string().trim().max(32).transform(normalizeCoupon).refine((v) => !v || /^[A-Z0-9_-]{3,32}$/.test(v), "Usá entre 3 y 32 letras, números, guiones o guiones bajos.");
export const CampaignConfig = z.object({
  name: z.string().trim().min(3).max(100),
  code: CouponCode.nullable().default(null).transform((v) => v || null),
  enabled: z.boolean().default(false),
  channel: z.enum(["minorista", "mayorista", "ambos"]).default("minorista"),
  discountType: z.enum(["percentage", "fixed"]),
  value: z.number().int().positive().max(100_000_000),
  currency: z.enum(["ARS", "USD"]).default("USD"),
  minimumMinor: z.number().int().nonnegative().max(100_000_000_000).default(0),
  minimumUnits: z.number().int().min(1).max(1_000_000).default(1),
  productIds: z.array(z.string().min(1).max(80)).max(500).default([]),
  requireAllProducts: z.boolean().default(false),
  stackable: z.boolean().default(false),
  startsAt: z.number().int().positive().nullable().default(null),
  endsAt: z.number().int().positive().nullable().default(null),
  maxUses: z.number().int().min(1).max(1_000_000).nullable().default(null),
}).superRefine((v, ctx) => {
  if (v.currency === "ARS" && v.discountType === "fixed" && v.value % 100 !== 0) ctx.addIssue({ code: "custom", path: ["value"], message: "Para un descuento fijo en ARS usá pesos enteros." });
  if (v.discountType === "percentage" && v.value > 100) ctx.addIssue({ code: "custom", path: ["value"], message: "El porcentaje debe ser de 1 a 100." });
  if (v.startsAt && v.endsAt && v.startsAt >= v.endsAt) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "El fin debe ser posterior al inicio." });
  if (new Set(v.productIds).size !== v.productIds.length) ctx.addIssue({ code: "custom", path: ["productIds"], message: "No repitas productos." });
  if (v.requireAllProducts && v.productIds.length < 2) ctx.addIssue({ code: "custom", path: ["productIds"], message: "Elegí al menos dos productos para una combinación." });
});
export type Campaign = z.infer<typeof CampaignConfig> & { id: string; version: number; used: number };
export type AppliedCampaign = { id: string; version: number; name: string; code: string | null; discountMinor: number };
