import "server-only";
import type { Db } from "@/db/client";
import { kindLabel, languageLabel } from "@/content/labels";
import { gameLabel } from "@/content/games";
import { mayorista } from "@/content/politicas";
import { store } from "@/content/store";
import { defaultFaq } from "@/content/faq";
import type { Product } from "@/content/schema";
import { listAllProducts } from "@/features/catalog/data";
import { offerDate } from "@/features/marketing/ofertas";
import { isPurchasable, priceLabel } from "@/features/catalog/commercial";
import { isListedProduct } from "@/features/catalog/visibility";
import { readStoreContent, resolvedContact } from "@/features/admin/storefront-content";
import { getShippingRates } from "@/features/inquiries/envio-tarifas";
import { walletConfig } from "@/features/inquiries/mercadopago";
import { quoteShipping, zoneOf } from "@/features/inquiries/envio";
import { provinces } from "@/features/inquiries/delivery";
import { formatARS } from "@/lib/format";
import type { AssistantProduct } from "./modelo";

/**
 * Lo único que sabe el asistente: el catálogo público con los precios y el stock de este momento, y las condiciones que ya se publican en la tienda.
 * Nada privado entra acá (costos, pedidos, clientes, proveedores): si no está en este texto, no lo puede contar.
 */
const usd = (minor: number) => `USD ${new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(minor / 100)}`;
const clean = (s: string) => s.replace(/[|\n]+/g, " ").trim();

export function stateOf(p: Product): string {
  if (isPurchasable(p)) return "En stock";
  return p.stockQuantity && p.stockQuantity > 0 ? "Precio a confirmar" : p.stockQuantity === null ? "Disponibilidad a confirmar" : "Sin stock";
}
const hrefOf = (p: Product) => p.kind === "single" ? `/singles/${p.slug}` : `/productos/${p.slug}`;

export function productLine(p: Product): string {
  const price = p.priceMinor === null ? "Precio a confirmar" : `${formatARS(p.priceMinor)}${p.priceUsdMinor ? ` (${usd(p.priceUsdMinor)})` : ""}${p.offer ? ` EN OFERTA hasta el ${offerDate(p.offer.until)}, antes ${formatARS(p.offer.previousMinor)}; no suma cupones ni la promoción caja + sobres` : ""}`;
  const contents = p.contents.map((c) => `${c.quantity ? `${c.quantity} ` : ""}${c.label}`).join(", ");
  return [p.slug, p.title, p.variant ?? "", kindLabel[p.kind], languageLabel[p.language], gameLabel[p.game ?? "pokemon"], price, stateOf(p), contents].map((x) => clean(x)).join(" | ");
}

export function toCard(p: Product): AssistantProduct {
  return { title: p.title, href: hrefOf(p), image: p.images[0].src, imageAlt: p.images[0].alt, price: priceLabel(p), detail: `${kindLabel[p.kind]}${p.language === "na" ? "" : ` · ${languageLabel[p.language]}`} · ${stateOf(p)}` };
}

export async function storeKnowledge(db: Db): Promise<{ text: string; products: Map<string, Product> }> {
  // En orden: la base se usa con una sola conexión y el texto tiene que salir igual para aprovechar la caché del proveedor.
  const all = await listAllProducts(undefined, db);
  const { content } = await readStoreContent(db);
  const { rates } = await getShippingRates(db);
  const c = resolvedContact(content);
  const products = all.filter((p) => isListedProduct(p) && !p.retired).sort((a, b) => a.slug.localeCompare(b.slug));
  const zones = [1, 2, 3].map((zone) => {
    const names = provinces.filter((p) => zoneOf(p) === zone);
    return `- ${formatARS(quoteShipping(names[0], rates).customerMinor)}: ${names.join(", ")}`;
  });
  const faqs = content.faq.length ? content.faq : defaultFaq(c.payOnDelivery);
  const text = [
    `TIENDA: ${store.name}, Argentina. Vende productos sellados y cartas sueltas (singles) de juegos de cartas.`,
    "",
    "ENVÍOS Y RETIRO",
    "Correo Argentino a domicilio, a todo el país. Lo que paga el cliente (la tienda ya cubre la otra mitad) según la provincia:",
    ...zones,
    "Moto en CABA y AMBA: el costo y la cobertura se consultan por WhatsApp.",
    `Retiro sin costo en ${c.pickupAddress}. ${c.pickupNote}${c.hours ? ` Horario: ${c.hours}.` : ""}`,
    c.payOnDelivery,
    "No hay un plazo de entrega publicado para compras por menor: se confirma por WhatsApp.",
    "",
    "PAGOS",
    `${walletConfig() ? "Mercado Pago (dinero en cuenta), transferencia o efectivo." : "Transferencia o efectivo. Mercado Pago no está disponible en este momento."} No hay cuotas ni un descuento por transferencia.`,
    "Si hay una promoción vigente, aparece sola en el carrito.",
    "",
    "CÓMO COMPRAR",
    "Se agrega al carrito, se elige entrega y pago y se finaliza. No hace falta cuenta. No se reserva stock hasta pagar.",
    "",
    "COMPRAS POR MAYOR",
    `Están en la sección "Mayoristas" del menú. Es solo por encargo. Pedido mínimo ${usd(mayorista.minOrderUsdMinor)}, además del mínimo de cajas que figura ahí. Tarda ${mayorista.delay.text} desde ${mayorista.delay.from}. Seña del ${mayorista.senaPercent}%. Los precios por mayor están en esa sección.`,
    "",
    "PREGUNTAS FRECUENTES",
    ...faqs.map((f) => `P: ${f.q}\nR: ${f.a}`),
    "",
    "PRODUCTOS (identificador | nombre | variante | formato | idioma | juego | precio | estado | contenido)",
    ...products.map(productLine),
  ].join("\n");
  return { text, products: new Map(products.map((p) => [p.slug, p])) };
}
