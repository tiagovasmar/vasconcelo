import { formatRate, formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { PICKUP_MESSAGE } from "@/content/checkout-options";
import { encargo as politicaEncargo } from "@/content/politicas";
import { languageLabel } from "@/content/labels";
import type { Language } from "@/content/schema";
import type { Delivery } from "./delivery";

/** `unitPriceMinor` es null en las líneas por encargo (sin precio ni cotización todavía). */
export type MessageLine = {
  quantity: number; title: string; language: Language; sku: string; unitPriceMinor: number | null; /** Precio base en USD (centavos) si el producto lo tiene. */ unitPriceUsdMinor?: number | null;
  /** Unidades por pack (accesorios: 5). Se aclara «pack de N» salvo que el título ya lo diga. */ packSize?: number | null;
  /** Unidades de la línea con el descuento del combo caja + sobres y descuentos de la línea (centavos). */ comboUnits?: number; comboDiscountMinor?: number; transferDiscountMinor?: number; promotionDiscountMinor?: number;
};
export type MessageData = {
  reference: string;
  contactName?: string;
  lines: MessageLine[];
  /** Subtotal de los productos disponibles (sin los que se encargan), antes de descuentos. */
  subtotalMinor: number;
  /** Descuento por transferencia en consultas históricas. 0/ausente = sin descuento. */
  discountMinor?: number;
  /** Descuento del combo caja + sobres. 0/ausente = sin combo. */
  comboDiscountMinor?: number;
  promotionDiscountMinor?: number;
  promotions?: Array<{ name: string; code: string | null; discountMinor: number }>;
  /** Parte del envío que paga el cliente, incluida en el total. 0/ausente = no está incluida. */
  shippingMinor?: number;
  /** Cotización usada para convertir los precios USD (solo si algún producto tenía precio en USD). */
  fx?: { rate10k: number; mode: "auto" | "manual" } | null;
  delivery: StoredDelivery;
  paymentLabel: string;
};

const money = (m: number) => formatARS(m).replace(/[  ]/g, " ");

/** Entregas guardadas: las vigentes y Andreani, que se ofreció hasta el 22/12/2026 y sigue en pedidos anteriores y preventas. */
export type StoredDelivery = Delivery | { method: "andreani"; locality: string; province: string; postalCode: string };

/** Modalidad y zona. La calle y el DNI no van acá: este texto viaja en el mensaje de WhatsApp. */
export function describeDelivery(d: StoredDelivery): string {
  if (d.method === "correo") return `Correo Argentino a domicilio · ${d.locality}, ${d.province} (CP ${d.postalCode.toUpperCase()})`;
  if (d.method === "andreani") return `Andreani · ${d.locality}, ${d.province} (CP ${d.postalCode.toUpperCase()})`;
  if (d.method === "moto") return `Moto CABA/AMBA · ${d.locality} (CP ${d.postalCode.toUpperCase()}) · cobertura a confirmar`;
  // Pedidos mayoristas: la entrega (retiro o envío al cliente) se coordina cuando la mercadería llega a Argentina.
  if ((d as { method: string }).method === "a_coordinar") return "A coordinar con la tienda (retiro o envío al cliente)";
  return PICKUP_MESSAGE;
}

/** Negrita de WhatsApp: un asterisco por lado, sin espacios pegados a los asteriscos. */
const bold = (t: string) => `*${t.trim()}*`;

/** Envío en el mensaje: con retiro no hay envío (se omite la línea; la entrega ya dice dónde y que el horario se confirma); con el correo cobrado en el total tampoco hace falta; en el resto sigue la aclaración. */
export const shippingLines = (d: StoredDelivery, shippingMinor = 0): string[] => (d.method === "retiro" || shippingMinor > 0 ? [] : ["Envío: a coordinar (no está incluido en el total)"]);

const shippingText = (minor: number) => `Envío por correo (tu mitad): ${money(minor)}`;

const packNote = (l: MessageLine) => (l.packSize && !/pack de/i.test(l.title) ? ` (pack de ${l.packSize})` : "");
const titleOf = (l: MessageLine) => `${l.quantity} × ${l.title}${packNote(l)}${l.language === "na" ? "" : ` [${languageLabel[l.language]}]`} — SKU ${l.sku}`;
const lineDiscountText = (l: MessageLine) => {
  const parts: string[] = [];
  if ((l.comboDiscountMinor ?? 0) > 0) parts.push(`combo caja + sobres: 10% OFF en ${l.comboUnits} ${l.comboUnits === 1 ? "sobre" : "sobres"} (-${money(l.comboDiscountMinor!)})`);
  if ((l.transferDiscountMinor ?? 0) > 0) parts.push(`transferencia: -${money(l.transferDiscountMinor!)}`);
  if ((l.promotionDiscountMinor ?? 0) > 0) parts.push(`promoción: -${money(l.promotionDiscountMinor!)}`);
  return parts.length ? `\nDescuento: ${parts.join(" · ")}` : "";
};

/** Mensaje completo, con el formato acordado. Importes siempre calculados por el servidor. Los productos por encargo van aparte y sin importe. */
export function buildMessage(m: MessageData): string {
  const head = m.contactName ? `Hola, soy ${m.contactName}. Quiero consultar este pedido:` : "Hola, quiero consultar este pedido:";
  const stock = m.lines.filter((l) => l.unitPriceMinor !== null);
  const encargo = m.lines.filter((l) => l.unitPriceMinor === null);
  const mixed = stock.length > 0 && encargo.length > 0;
  const discount = m.discountMinor ?? 0;
  const combo = m.comboDiscountMinor ?? 0;
  const out: string[] = [head, `Referencia: ${m.reference}`, ...(m.contactName ? [`Nombre y apellido: ${m.contactName}`] : []), ""];
  if (stock.length) {
    if (mixed) out.push("Para comprar (disponibles):");
    out.push(stock.map((l) => `${titleOf(l)}\nUnitario: ${money(l.unitPriceMinor!)}${l.unitPriceUsdMinor ? ` (${formatUSD(l.unitPriceUsdMinor)})` : ""} · Importe: ${money(l.unitPriceMinor! * l.quantity)}${lineDiscountText(l)}`).join("\n\n"), "");
  }
  if (encargo.length) out.push("Por encargo (disponibilidad y cotización a confirmar):", encargo.map(titleOf).join("\n"), "");
  if (stock.length) {
    out.push(`${bold(`Subtotal: ${money(m.subtotalMinor)}`)}${mixed ? " (sin los productos por encargo)" : ""}`);
    if (combo > 0) out.push(`Descuento combo caja + sobres: -${money(combo)}`);
    if (discount > 0) out.push(`Descuento por transferencia: -${money(discount)}`);
    if ((m.promotionDiscountMinor ?? 0) > 0) out.push(`Cupones y promociones${m.promotions?.length ? ` (${m.promotions.map((p) => p.code || p.name).join(", ")})` : ""}: -${money(m.promotionDiscountMinor!)}`);
    if (m.shippingMinor) out.push(shippingText(m.shippingMinor));
    out.push(bold(`Total: ${money(m.subtotalMinor - combo - discount - (m.promotionDiscountMinor ?? 0) + (m.shippingMinor ?? 0))}`));
  }
  if (m.fx && stock.length) out.push(`Precios en pesos: ${m.fx.mode === "manual" ? "cotización fijada por la tienda" : "dólar blue (venta)"} ${formatRate(m.fx.rate10k).replace(/[  ]/g, " ")} por dólar, redondeado a múltiplos de $100.`);
  out.push(`Entrega: ${describeDelivery(m.delivery)}`, ...shippingLines(m.delivery, m.shippingMinor), `Método de pago: ${m.paymentLabel}`);
  if (encargo.length) out.push(`Encargo: sin cotización todavía. Si se confirman disponibilidad y cotización, la seña es del ${politicaEncargo.senaPercent}% de lo cotizado y el saldo del ${100 - politicaEncargo.senaPercent}%; el pago y la entrega se coordinan con la tienda.`);
  out.push("", encargo.length ? "¿Me confirmás disponibilidad y cotización de lo que pedí por encargo?" : "¿Me confirmás disponibilidad e importe final?");
  return out.join("\n");
}

/**
 * Límite CONSERVADOR de longitud para la URL wa.me ya codificada. No es un límite universal ni está medido en todos los
 * clientes: es una decisión de diseño para no depender de comportamientos no probados. Si se supera, se abre el chat con un
 * resumen legible + referencia y se ofrece copiar el detalle íntegro; nunca se trunca nada en silencio.
 */
export const WA_URL_SOFT_LIMIT = 1800;

export type Launch = { mode: "full" | "summary"; text: string; url: string | null };

export function summaryMessage(m: MessageData): string {
  const items = m.lines.reduce((n, l) => n + l.quantity, 0);
  return [
    "Hola, quiero consultar un pedido con muchos productos.",
    `Referencia: ${m.reference}`,
    ...(m.contactName ? [`Nombre y apellido: ${m.contactName}`] : []),
    `${m.lines.length} productos distintos (${items} unidades)${m.lines.some((l) => l.unitPriceMinor === null) ? " · incluye productos por encargo (sin cotizar)" : ""}`,
    ...(m.lines.some((l) => l.unitPriceMinor !== null) ? [bold(`Subtotal: ${money(m.subtotalMinor)}`), ...((m.comboDiscountMinor ?? 0) > 0 ? [`Descuento combo caja + sobres: -${money(m.comboDiscountMinor!)}`] : []), ...((m.discountMinor ?? 0) > 0 ? [`Descuento por transferencia: -${money(m.discountMinor!)}`] : []), ...((m.promotionDiscountMinor ?? 0) > 0 ? [`Cupones y promociones: -${money(m.promotionDiscountMinor!)}`] : []), ...(m.shippingMinor ? [shippingText(m.shippingMinor)] : []), bold(`Total: ${money(m.subtotalMinor - (m.comboDiscountMinor ?? 0) - (m.discountMinor ?? 0) - (m.promotionDiscountMinor ?? 0) + (m.shippingMinor ?? 0))}`)] : []),
    `Entrega: ${describeDelivery(m.delivery)}`,
    ...shippingLines(m.delivery, m.shippingMinor),
    `Método de pago: ${m.paymentLabel}`,
    "Te paso el detalle completo en el siguiente mensaje.",
  ].join("\n");
}

/** Construye el enlace wa.me. Con número ausente devuelve url null (modo demo). */
export function buildLaunch(number: string | null, m: MessageData, full: string): Launch {
  const encodedLen = (t: string) => `https://wa.me/${number ?? "0"}?text=${encodeURIComponent(t)}`.length;
  const useFull = encodedLen(full) <= WA_URL_SOFT_LIMIT;
  const text = useFull ? full : summaryMessage(m);
  return { mode: useFull ? "full" : "summary", text, url: number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null };
}
