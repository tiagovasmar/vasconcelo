import type { Product, Source } from "../schema";

const sets = [
  { slug: "attack-of-the-vine", name: "Attack of the Vine" },
  { slug: "hyperia-city", name: "Hyperia City" },
  { slug: "wilds-unknown", name: "Wilds Unknown" },
] as const;

const date = "2026-12-03";

export const sources: Source[] = sets.map(({ slug, name }) => ({
  id: `lorcana-supplier-${slug}`,
  url: `https://samuraiswordtokyo.com/products/disney-lorcana-${slug}-japanese-booster-box`,
  publisher: "Samurai Sword Tokyo",
  consultedAt: date,
  scope: `Idioma y contenido de la caja japonesa de Disney Lorcana ${name}.`,
}));

export const products: Product[] = sets.map(({ slug, name }, index) => {
  const id = `lorcana-${slug}-ja`;
  return {
    id, slug: id, sku: `LORCANA-${slug.toUpperCase()}-JP`,
    game: "lorcana", title: `${name} · Caja de 16 sobres`, kind: "box",
    aliases: ["Disney Lorcana", "Lorcana japonés", "booster box"],
    language: "ja", region: "JP", expansionIds: [],
    nameInfo: { kind: "official", certainty: "sources_agree", variants: [], sourceIds: [sources[index].id], verifiedAt: date },
    currency: "ARS", priceUsdMinor: null, priceMinor: null, stockQuantity: 0,
    orderOnly: true, active: true, isDemo: false, createdAt: date, fallbackTone: "paper",
    images: [{
      src: `/images/products/${id}/envase-mayorista.webp`,
      alt: `Caja japonesa de Disney Lorcana ${name} en exhibición con sobres`,
      width: 600, height: 600, opaque: false, status: "reference", source: "supplier", view: "display-open",
      origin: sources[index].url,
      license: "Foto de referencia del proveedor aportada por el dueño.",
    }],
    description: `Booster box de Disney Lorcana: ${name}, edición japonesa. La caja incluye 16 sobres sellados de 7 cartas aleatorias cada uno. Se vende la caja completa por encargo.`,
    contents: [{ label: "Sobres por caja", quantity: 16, unit: "sobres" }, { label: "Cartas por sobre", quantity: 7, unit: "cartas" }],
    guaranteeIds: [],
  };
});
