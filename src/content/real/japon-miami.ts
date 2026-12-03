import type { Product, Source } from "../schema";
import records from "./japon-miami-fichas.json";

const date = "2026-12-02";
export const sources: Source[] = [
  { id: "samurai-sword-tokyo", publisher: "Samurai Sword Tokyo", url: "https://www.samuraiswordtokyo.com/", consultedAt: date, scope: "Identificación de cajas japonesas, formato y fotografías de referencia." },
];

export function withJapanWholesaleProducts(products: Product[]): Product[] {
  const existing = new Set(products.map((product) => product.id));
  const missing = records.filter((row) => !existing.has(row.id));
  return products.concat(missing.map((row): Product => {
    const game = row.game === "one-piece" ? "one-piece" : "pokemon";
    const series = game === "one-piece" ? "One Piece Card Game" : "Pokémon TCG";
    const format = `Caja de ${row.packs} sobres`;
    const title = `${row.name} (${row.code}) · ${format}`;
    const reference = `https://www.samuraiswordtokyo.com/products/${row.slug}`;
    const view = row.open ? "display-open" : "closed";
    const description = [
      `${row.name} (${row.code}) es una expansión de ${series}. La caja japonesa completa trae ${row.packs} sobres de ${row.cards} cartas al azar.`,
      row.open ? "La fotografía muestra la caja abierta en exhibición." : "",
      "Se trabaja por encargo.",
    ].filter(Boolean).join(" ");
    const image: Product["images"][number] = {
      src: `/images/products/${row.id}/envase-japon.webp`,
      width: row.width, height: row.height,
      alt: `${row.name} (${row.code}), caja japonesa${row.open ? " en exhibición" : ""}`,
      view, status: "reference", source: "supplier", opaque: false,
      origin: reference, license: "Imagen de referencia publicada por Samurai Sword Tokyo.",
    };
    return {
      id: row.id, slug: row.id,
      sku: game === "pokemon" ? `${row.code}-JP-BOX` : `ONE-PIECE-${row.code}-JP`,
      game, kind: "box", language: "ja", region: "JP", expansionIds: [],
      currency: "ARS", priceUsdMinor: null, priceMinor: null, stockQuantity: 0,
      orderOnly: true, active: false, isDemo: false, createdAt: date, fallbackTone: "paper",
      draftNote: row.pending ? "Caja por encargo, pendiente de disponibilidad y cotización del proveedor." : "Caja por encargo, con precio mayorista pendiente de activación.",
      guaranteeIds: [],
      title,
      aliases: [...new Set([row.name, row.code, row.code.replace("-", ""), series])],
      nameInfo: { kind: "community", certainty: "sources_agree", variants: [], sourceIds: ["samurai-sword-tokyo"], verifiedAt: date },
      description,
      contents: [
        { label: "Sobres por caja", quantity: row.packs },
        { label: "Cartas por sobre", quantity: row.cards, note: "Contenido aleatorio." },
      ],
      images: [image],
    };
  }));
}
