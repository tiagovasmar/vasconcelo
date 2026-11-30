import type { Expansion, Product, Source } from "../schema";

const checkedAt = "2026-11-30";
export const sources: Source[] = [
  { id: "jp-vstar-universe-official", url: "https://www.pokemon-card.com/ex/s12a/index.html", publisher: "Pokémon Card Japón", consultedAt: checkedAt, scope: "Nombre, código S12a, lanzamiento y 10 cartas aleatorias por sobre. Fotografía oficial del sobre." },
  { id: "jp-vstar-universe-box", url: "https://online.nojima.co.jp/commodity/1/4521329373355/", publisher: "Nojima Online", consultedAt: checkedAt, scope: "Presentación comercial de 10 sobres por caja." },
];

export const expansions: Expansion[] = [{
  id: "vstar-universe", slug: "vstar-universe", name: "VSTAR Universe", japaneseName: "VSTARユニバース", code: "S12a",
  aliases: ["VSTARユニバース", "V Star Universe", "S12a"], language: "ja", region: "JP", series: "Sword & Shield",
  releaseDate: "2022-12-02", summary: "High Class Pack japonés VSTAR Universe (S12a), de Sword & Shield.",
  isDemo: false, sourceIds: sources.map((source) => source.id), cardListStatus: "unavailable", cards: [], tone: "gold",
}];

export const products: Product[] = [{
  id: "vstar-universe-caja", slug: "vstar-universe-caja", sku: "S12A-JP-BOX",
  title: "VSTAR Universe · Caja de 10 sobres", originalTitle: "VSTARユニバース",
  aliases: ["VSTARユニバース", "V Star Universe", "S12a"],
  kind: "box", language: "ja", region: "JP", expansionIds: ["vstar-universe"],
  currency: "ARS", priceBase: "usd", priceUsdMinor: 23500, priceMinor: null,
  stockQuantity: 0, orderOnly: true, active: true, isDemo: false, createdAt: checkedAt,
  images: [{
    src: "/images/products/vstar-universe/sobre.webp", width: 292, height: 546,
    opaque: false, status: "reference", source: "manufacturer", view: "front",
    alt: "Sobre japonés de VSTAR Universe (S12a), imagen de referencia de la caja completa de 10 sobres",
    origin: "https://www.pokemon-card.com/ex/s12a/assets/images/product-img-1.png",
    license: "Imagen de referencia del sobre publicada por Pokémon Card Japón.",
  }],
  fallbackTone: "gold",
  description: "Caja japonesa de VSTAR Universe (S12a), High Class Pack de Sword & Shield. Incluye 10 sobres de 10 cartas aleatorias cada uno. La foto muestra el sobre de referencia; el precio corresponde a la caja completa de 10 sobres. Disponible por encargo; la fecha de entrega se confirma al coordinar el pedido.",
  contents: [
    { label: "Sobres por caja", quantity: 10, unit: "sobres" },
    { label: "Cartas por sobre", quantity: 10, unit: "cartas", note: "Contenido aleatorio." },
  ],
  packComposition: [{ expansionId: "vstar-universe", packCount: 10 }], guaranteeIds: [],
}];
