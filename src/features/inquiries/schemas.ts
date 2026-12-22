import { CouponCode } from "@/features/promos/campaign-model";
import { z } from "zod";
import { paymentMethods } from "@/content/checkout-options";

export { provinces, postalCodeRegex, CONTACT_NAME_MESSAGE, normalizeName, isFullName } from "./delivery";
import { provinces, postalCodeRegex, POSTAL_MESSAGE, PROVINCE_MESSAGE, CONTACT_NAME_MESSAGE, normalizeName, isFullName, ADDRESS_FIELDS, UNIT_MESSAGE, DNI_MESSAGE, PHONE_REQUIRED_MESSAGE, normalizeDni, dniRegex } from "./delivery";

const text = (label: string, min = 2, max = 80) =>
  z.string({ error: `${label}: obligatorio` }).trim().min(min, `${label}: obligatorio`).max(max, `${label}: demasiado largo`);
const postal = z.string({ error: "Código postal: obligatorio" }).trim().regex(postalCodeRegex, POSTAL_MESSAGE);

const { street, number } = ADDRESS_FIELDS;
const address = {
  street: text(street.label, street.min, street.max), number: text(number.label, number.min, number.max),
  unit: z.string({ error: UNIT_MESSAGE }).trim().max(40, UNIT_MESSAGE).optional().transform((v) => v || undefined),
  dni: z.string({ error: DNI_MESSAGE }).transform(normalizeDni).refine((v) => dniRegex.test(v), DNI_MESSAGE),
  locality: text("Localidad"), postalCode: postal,
};

/** Entrega de la compra: el correo y la moto piden el domicilio completo. */
export const DeliverySchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("correo"), province: z.enum(provinces, { error: PROVINCE_MESSAGE }), ...address }),
  z.object({ method: z.literal("moto"), ...address }),
  // Un único punto de retiro: no hay nada que elegir. Cualquier `pickupPoint` viejo que mande un carrito antiguo se ignora.
  z.object({ method: z.literal("retiro") }),
]);
export type Delivery = z.infer<typeof DeliverySchema>;

/** Preventas: el envío se coordina más adelante, así que solo se pide la zona. */
export const PreorderDeliverySchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("andreani"), locality: text("Localidad"), province: z.enum(provinces, { error: PROVINCE_MESSAGE }), postalCode: postal }),
  z.object({ method: z.literal("moto"), locality: text("Localidad"), postalCode: postal }),
  z.object({ method: z.literal("retiro") }),
]);

const ContactNameSchema = z
  .string({ error: CONTACT_NAME_MESSAGE })
  .transform(normalizeName)
  .refine((v) => v.length > 0, CONTACT_NAME_MESSAGE)
  .refine((v) => v.length <= 60, "Nombre y apellido: demasiado largo (máximo 60).")
  .refine((v) => v.length === 0 || v.length > 60 || isFullName(v), "Escribí tu nombre y apellido (solo letras).");

const paymentIds = paymentMethods.map((p) => p.id) as [string, ...string[]];

export const CartItemSchema = z.object({
  productId: z.string().min(1).max(80),
  quantity: z.number().int("La cantidad debe ser un número entero").min(1, "La cantidad mínima es 1").max(99),
  /** Precio (centavos) que el cliente vio; solo sirve para avisar cambios. Nunca se usa para calcular. */
  expectedPriceMinor: z.number().int().nonnegative().optional(),
  /** buy = compra de lo disponible (con precio del catálogo) · encargo = consulta por encargo (sin precio ni cotización; no reserva nada). Sin dato = buy. */
  mode: z.enum(["buy", "encargo"]).optional(),
});
export type CartItemInput = z.infer<typeof CartItemSchema>;

export const ValidateRequestSchema = z.object({ items: z.array(CartItemSchema).max(30), couponCode: CouponCode.optional() });

export const CreateInquirySchema = z.object({
  items: z.array(CartItemSchema).min(1, "El carrito está vacío").max(30),
  couponCode: CouponCode.optional(),
  delivery: DeliverySchema,
  payment: z.enum(paymentIds, { error: "Elegí un método de pago disponible." }),
  contactName: ContactNameSchema,
  /** Teléfono: obligatorio con envío, opcional con retiro. dígitos, espacios, +, guiones y paréntesis (6 a 20 caracteres). */
  contactPhone: z.string().trim().max(20, "Teléfono: demasiado largo").optional().transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || (/^[0-9+()\-\s]+$/.test(v) && v.replace(/\D/g, "").length >= 6), "Teléfono: usá solo números, espacios, + y guiones (mínimo 6 dígitos)"),
  idempotencyKey: z.string().min(16).max(64).regex(/^[A-Za-z0-9_-]+$/),
  acceptPriceChanges: z.boolean().optional(),
  /** Total (centavos) que el cliente vio, con su parte del envío incluida. SOLO sirve para avisar si cambió un precio, un cupo del combo o el stock: nunca se usa para calcular. */
  expectedTotalMinor: z.number().int().nonnegative().optional(),
}).refine((v) => v.delivery.method === "retiro" || Boolean(v.contactPhone), { path: ["contactPhone"], message: PHONE_REQUIRED_MESSAGE });
export type CreateInquiryInput = z.infer<typeof CreateInquirySchema>;
