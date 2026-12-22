/**
 * Validación de la entrega y del nombre SIN dependencias: la usa el navegador (pedido) para adelantar los mensajes sin cargar `zod` (≈ 31 KB comprimidos que
 * antes viajaban solo para esto). El servidor sigue validando con `DeliverySchema` (zod, en schemas.ts), que se arma con estas mismas constantes; una prueba compara
 * ambas validaciones con muchos casos para que no se separen. La validación de verdad es siempre la del servidor.
 */

/** Jurisdicciones argentinas. */
export const provinces = [
  "Ciudad Autónoma de Buenos Aires", "Buenos Aires", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes", "Entre Ríos",
  "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis",
  "Santa Cruz", "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán",
] as const;

/** Código postal argentino: 4 dígitos (CP viejo) o CPA (letra + 4 dígitos + 3 letras). */
export const postalCodeRegex = /^([A-Za-z]\d{4}[A-Za-z]{3}|\d{4})$/;
export const POSTAL_MESSAGE = "Código postal inválido (ej.: 1704 o B1704ABC)";
export const PROVINCE_MESSAGE = "Provincia: elegí una opción";

/**
 * «Nombre y apellido»: obligatorio en todos los pedidos (también el retiro). Se exigen al menos dos palabras y solo letras, espacios, apóstrofes, puntos y guiones.
 * Es la única validación de verdad: la del navegador solo adelanta el mensaje.
 */
export const CONTACT_NAME_MESSAGE = "Escribí tu nombre y apellido.";
export const normalizeName = (v: string) => v.replace(/\s+/g, " ").trim();
export const isFullName = (v: string) => {
  const n = normalizeName(v);
  return n.length >= 3 && n.length <= 60 && n.split(" ").length >= 2 && /^[\p{L}\p{M}][\p{L}\p{M}'’.\- ]*$/u.test(n);
};

/** Límites y avisos del domicilio: los comparten el navegador y el servidor. */
export const ADDRESS_FIELDS = {
  street: { label: "Calle", min: 2, max: 80 },
  number: { label: "Altura", min: 1, max: 10 },
} as const;
export const UNIT_MESSAGE = "Piso o departamento: hasta 40 caracteres";
export const DNI_MESSAGE = "DNI: escribí los 7 u 8 números";
export const PHONE_REQUIRED_MESSAGE = "Teléfono: obligatorio para el envío";
/** Quita puntos y espacios («30.111.222» → «30111222»). */
export const normalizeDni = (v: string) => v.replace(/[.\s]/g, "");
export const dniRegex = /^\d{7,8}$/;

type Address = { street: string; number: string; unit?: string; dni: string; locality: string; postalCode: string };
export type Delivery =
  | ({ method: "correo"; province: (typeof provinces)[number] } & Address)
  | ({ method: "moto" } & Address)
  | { method: "retiro" };

export type DeliveryResult = { success: true; data: Delivery } | { success: false; error: { issues: Array<{ path: [string]; message: string }> } };

const trimmed = (v: unknown) => (typeof v === "string" ? v.trim() : null);

/** Misma regla que `DeliverySchema`: mismos campos, mismos mensajes y el mismo orden de avisos por campo. */
export function validateDelivery(input: unknown): DeliveryResult {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const issues: Array<{ path: [string]; message: string }> = [];
  const locality = () => {
    const v = trimmed(o.locality);
    if (v === null || v.length < 2) issues.push({ path: ["locality"], message: "Localidad: obligatorio" });
    else if (v.length > 80) issues.push({ path: ["locality"], message: "Localidad: demasiado largo" });
    return v ?? "";
  };
  const postal = () => {
    const v = trimmed(o.postalCode);
    if (v === null) issues.push({ path: ["postalCode"], message: "Código postal: obligatorio" });
    else if (!postalCodeRegex.test(v)) issues.push({ path: ["postalCode"], message: POSTAL_MESSAGE });
    return v ?? "";
  };
  if (o.method === "retiro") return { success: true, data: { method: "retiro" } };
  if (o.method === "correo" || o.method === "moto") {
    const field = (key: "street" | "number") => {
      const { label, min, max } = ADDRESS_FIELDS[key];
      const v = trimmed(o[key]);
      if (v === null || v.length < min) issues.push({ path: [key], message: `${label}: obligatorio` });
      else if (v.length > max) issues.push({ path: [key], message: `${label}: demasiado largo` });
      return v ?? "";
    };
    const unit = o.unit === undefined ? "" : trimmed(o.unit);
    if (unit === null || unit.length > 40) issues.push({ path: ["unit"], message: UNIT_MESSAGE });
    const dni = typeof o.dni === "string" ? normalizeDni(o.dni) : "";
    if (!dniRegex.test(dni)) issues.push({ path: ["dni"], message: DNI_MESSAGE });
    const address = { street: field("street"), number: field("number"), ...(unit ? { unit } : {}), dni, locality: locality(), postalCode: postal() };
    if (o.method === "moto") return issues.length ? { success: false, error: { issues } } : { success: true, data: { method: "moto", ...address } };
    const province = (provinces as readonly string[]).includes(o.province as string) ? (o.province as (typeof provinces)[number]) : null;
    if (!province) issues.push({ path: ["province"], message: PROVINCE_MESSAGE });
    return issues.length ? { success: false, error: { issues } } : { success: true, data: { method: "correo", province: province!, ...address } };
  }
  return { success: false, error: { issues: [{ path: ["method"], message: "Elegí cómo querés recibirlo." }] } };
}
