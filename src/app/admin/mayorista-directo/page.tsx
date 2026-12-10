import type { Metadata } from "next";
import { DirectWholesale, type DirectCard, type HeroPhoto } from "@/components/direct-wholesale";
import { getDb } from "@/db/client";
import { directCatalog } from "@/features/mayorista/directo";
import { store } from "@/content/store";
import { mayorista } from "@/content/politicas";
import { PICKUP_ADDRESS } from "@/content/checkout-options";
import { requireAdmin } from "@/server/admin";

export const metadata: Metadata = { title: "Vista previa mayorista", robots: { index: false, follow: false, nocache: true } };
export const dynamic = "force-dynamic";

/** Fotos del banner de la vista previa: las mismas cajas recortadas que la página pública. */
const HERO: Array<{ productId: string; src: string; alt: string }> = [
  { productId: "aura-seeker-caja", src: "/images/products/aura-seeker/caja-sin-fondo.webp", alt: "Caja de Aura Seeker (Pokémon japonés)" },
  { productId: "one-piece-op-18-ja", src: "/images/products/one-piece-op-18-ja/envase-mayorista.webp", alt: "Caja de One Piece OP-18" },
  { productId: "white-flare-caja", src: "/images/products/white-flare/caja-referencia-1-original-sin-fondo.webp", alt: "Caja de White Flare (Pokémon japonés)" },
  { productId: "black-bolt-caja", src: "/images/products/black-bolt/caja-referencia-1-original-sin-fondo.webp", alt: "Caja de Black Bolt (Pokémon japonés)" },
];

/**
 * Vista previa PRIVADA (solo administrador) de `/mayorista-directo`: el mismo diseño con los tramos en BORRADOR, los productos ocultos y las fichas nuevas
 * todavía sin cotizar, para revisar antes de publicar. No se puede comprar desde acá; los clientes siguen viendo solo lo visible con precio publicado.
 */
export default async function VistaPreviaMayorista() {
  await requireAdmin("/admin/mayorista-directo");
  const data = await directCatalog(getDb(), { preview: true });
  const cards: DirectCard[] = data.open ? data.rows.map((r) => ({
    productId: r.productId, title: r.title, code: r.code, group: r.group, slim: r.slim, language: r.language, languageName: r.languageName, kind: r.kind, kindName: r.kindName,
    boosters: r.boosters, variant: r.variant, image: r.image, tiers: r.tiers, countsForMinimum: r.countsForMinimum, game: r.game,
    collection: r.collection, series: r.series, seriesOrder: r.seriesOrder, category: r.category, priceState: r.priceState, englishSets: r.englishSets,
  })) : [];
  const hero: HeroPhoto[] = HERO.filter((h) => cards.some((c) => c.productId === h.productId)).slice(0, 4).map(({ src, alt }) => ({ src, alt }));
  return (
    <DirectWholesale preview brand={store.name} open={data.open} cards={cards} hero={hero} rules={data.open ? data.rules : null} rate10k={data.open ? data.rate10k : null}
      policy={{ cancellation: mayorista.cancellationPolicy, payment: mayorista.paymentNote, pickup: PICKUP_ADDRESS, senaPercent: mayorista.senaPercent, minUsd: mayorista.minOrderUsdMinor }} />
  );
}
