import { storefrontOnce } from "@/features/admin/storefront";
import type { Metadata } from "next";
import { paraCompartir } from "@/content/vistas";
import { DirectWholesale, type DirectCard, type HeroPhoto } from "@/components/direct-wholesale";
import { getDb } from "@/db/client";
import { directCatalog } from "@/features/mayorista/directo";
import { store } from "@/content/store";
import { mayorista } from "@/content/politicas";
import { PICKUP_ADDRESS } from "@/content/checkout-options";
import { readWholesaleWhatsapp } from "@/features/mayorista/whatsapp";

/**
 * Landing mayorista DIRECTA para quien llega desde reels y anuncios. Pública: desde el 10/12/2026 la enlazan el menú «Mayoristas» y el pie de la tienda; sigue fuera del sitemap y `noindex`.
 * No exige cuenta: los precios son solo los tramos PUBLICADOS y únicamente si el dueño abrió el catálogo. Los importes definitivos los calcula el servidor.
 */
export const metadata: Metadata = {
  title: "Armá tu pedido mayorista",
  ...paraCompartir("mayorista"),
  description: "Combiná cajas japonesas y chinas para tu tienda. Elegí el surtido, reservá con el 10% y pagá el saldo al recibir.",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  alternates: { canonical: null },
};
/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;

/** Fotos del banner: envases recortados (sin fondo y sin marcas de agua del proveedor). Solo se muestran si el producto está en el catálogo mayorista publicado. */
const HERO: Array<{ productId: string; src: string; alt: string }> = [
  { productId: "aura-seeker-caja", src: "/images/products/aura-seeker/caja-sin-fondo.webp", alt: "Caja de Aura Seeker (Pokémon japonés)" },
  { productId: "one-piece-op-18-ja", src: "/images/products/one-piece-op-18-ja/envase-mayorista.webp", alt: "Caja de One Piece OP-18" },
  { productId: "white-flare-caja", src: "/images/products/white-flare/caja-referencia-1-original-sin-fondo.webp", alt: "Caja de White Flare (Pokémon japonés)" },
  { productId: "dragon-ball-st01-ja", src: "/images/products/dragon-ball-st01-ja/envase-mayorista.webp", alt: "Sobre de Dragon Ball Story Booster 01" },
  { productId: "black-bolt-caja", src: "/images/products/black-bolt/caja-referencia-1-original-sin-fondo.webp", alt: "Caja de Black Bolt (Pokémon japonés)" },
];

export default async function MayoristaDirecto() {
  const db = getDb();
  const [data, number, settings] = await Promise.all([directCatalog(db), readWholesaleWhatsapp(db).catch(() => null), storefrontOnce()]);
  const whatsappUrl = number ? `https://wa.me/${number}?text=${encodeURIComponent("Hola, quiero hacer una consulta sobre compras por mayor.")}` : null;
  const cards: DirectCard[] = data.open ? data.rows.map((r) => ({
    productId: r.productId, title: r.title, code: r.code, group: r.group, slim: r.slim, language: r.language, languageName: r.languageName, kind: r.kind, kindName: r.kindName,
    boosters: r.boosters, variant: r.variant, image: r.image, tiers: r.tiers, countsForMinimum: r.countsForMinimum, game: r.game,
    collection: r.collection, series: r.series, seriesOrder: r.seriesOrder, category: r.category, priceState: r.priceState, englishSets: r.englishSets,
  })) : [];
  const ids = new Set(cards.map((c) => c.productId));
  const hero: HeroPhoto[] = HERO.filter((h) => ids.has(h.productId)).slice(0, 4).map(({ src, alt }) => ({ src, alt }));
  return (
    <DirectWholesale
      brand={store.name}
      open={data.open}
      cards={cards}
      hero={hero}
      rules={data.open ? data.rules : null}
      rate10k={data.open ? data.rate10k : null}
      fx={data.open ? data.fx : null}
      whatsappUrl={whatsappUrl}
      groupUrl={settings.homeSections.community ? settings.whatsappGroupUrl : null}
      policy={{ cancellation: mayorista.cancellationPolicy, payment: mayorista.paymentNote, pickup: PICKUP_ADDRESS, senaPercent: mayorista.senaPercent, minUsd: mayorista.minOrderUsdMinor }}
    />
  );
}
