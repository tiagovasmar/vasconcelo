import type { Product } from "../schema";
import records from "./china-diciembre-fichas.json";
import photos from "./china-diciembre-fotos.json";

const anniversary = { label: "Sobres 30th Celebration", quantity: 15, note: "6 cartas foil por sobre." };
const radiant = (element: string, series: string): Product["contents"] => [
  { label: `Álbum de colección de tipo ${element}`, quantity: 1 },
  { label: `Caja de cartas de tipo ${element} con dos separadores`, quantity: 1 },
  { label: `Sobres ${series}`, quantity: 6, note: "25 cartas por sobre." },
  { label: "Sobre Radiant Energy", quantity: 1, note: "2 cartas aleatorias." },
];
const extraContents: Record<string, Product["contents"]> = {
  "zh-energy-fire-gift": radiant("Fuego", "Gallant Galaxy"),
  "zh-energy-dark-gift": radiant("Oscuridad", "Gallant Galaxy"),
  "zh-energy-fighting-gift": radiant("Lucha", "Gallant Galaxy"),
  "zh-energy-metal-gift": radiant("Metal", "Blue Sea Shadow"),
  "zh-energy-lightning-gift": radiant("Rayo", "Blue Sea Shadow"),
  "zh-energy-grass-gift": radiant("Planta", "Blue Sea Shadow"),
  "zh-dragon-boat-2026-gift": [
    { label: "Imán temático de Dragon Boat Festival", quantity: 1 },
    { label: "Estuche triangular", quantity: 1 },
  ],
  "zh-mid-autumn-2026-gift": [
    { label: "Sobres de Escarlata y Púrpura", quantity: 3, note: "Dos sobres de 5 cartas y uno de 10 cartas." },
    { label: "Imán de Mid-Autumn Festival", quantity: 1 },
    { label: "Espejo redondo", quantity: 1 },
  ],
  "zh-30th-charizard-figure-gift": [
    { label: "Figura conmemorativa de Charizard", quantity: 1 },
    { label: "Carta jumbo de Charizard", quantity: 1 },
    anniversary,
  ],
  "zh-pikachu-v-union-gift": [
    { label: "Cartas foil que forman a Pikachu V-UNION", quantity: 4 },
    { label: "Marco de exhibición para colgar", quantity: 1 },
    { label: "Sobres Primordial Arts", quantity: 4, note: "Dos Mao y dos Ji. 5 cartas por sobre." },
  ],
  "zh-stellar-crystal-pikachu-gift": [
    { label: "Carta foil de ilustración especial de Pikachu ex", quantity: 1 },
    { label: "Sobres de 20 cartas", quantity: 18 },
    { label: "Sobres de 10 cartas", quantity: 3 },
    { label: "Fundas ilustradas", quantity: 64 },
    { label: "Caja para mazo con dos separadores", quantity: 1 },
    { label: "Marco de exhibición para carta", quantity: 1 },
  ],
  "ja-30th-johto-card-set": [
    { label: "Cartas promocionales foil de Chikorita, Cyndaquil y Totodile", quantity: 3 },
    { label: "Soporte de cartón para tres cartas", quantity: 1 },
  ],
};

const highlights: Record<string, string> = {
  "zh-dragon-boat-2026-gift": "Caja verde de la edición 2026 con Pikachu, Gyarados, Bulbasaur, Magikarp y Chikorita en el envase.",
  "zh-mid-autumn-2026-gift": "Caja de la edición 2026 con Pikachu, Clefairy, Eevee, Jirachi y Umbreon en el envase.",
  "zh-30th-charizard-figure-gift": "Edición conmemorativa china del 30.º aniversario, con figura inspirada en la ilustración clásica de Charizard.",
  "zh-pikachu-v-union-gift": "La ilustración completa se arma uniendo las cuatro cartas foil de Pikachu V-UNION.",
  "zh-stellar-crystal-pikachu-gift": "Caja rosa de Pikachu Teracristal Astral con una carta de ilustración especial, 21 sobres y accesorios de colección.",
  "ja-30th-johto-card-set": "Edición japonesa del 30.º aniversario con Chikorita, Cyndaquil y Totodile, los tres Pokémon iniciales de Johto.",
};

export const products: Product[] = records.map((item) => {
  const title = item.kind === "box" && item.title.endsWith("Slim")
    ? `${item.title} de ${item.packs} sobres`
    : item.title;
  const id = item.id;
  const photo = photos[id as keyof typeof photos];
  const cards = id === "ja-30th-johto-card-set" ? 6 : item.cards;
  const edition = item.language === "ja" ? "japonés" : "chino simplificado";
  const description = item.kind === "box"
    ? `Caja completa de Pokémon TCG en ${edition}, con ${item.packs} sobres de ${cards} cartas al azar.`
    : (highlights[id] ?? `Caja Radiant Energy en ${edition} con álbum temático, caja para cartas y sobres.`);

  return {
    id, slug: id, sku: `${item.language.toUpperCase()}-${item.sku}`, title,
    originalTitle: item.originalTitle,
    aliases: [item.sku, ...(id === "zh-stellar-crystal-pikachu-gift" ? ["ETB Pikachu Teracristal", "Stellar Crystal Pikachu"] : [])],
    kind: item.kind as Product["kind"], language: item.language as Product["language"],
    region: item.language === "ja" ? "JP" : "CN",
    expansionIds: [], currency: "ARS", priceUsdMinor: null, priceMinor: null,
    stockQuantity: 0, orderOnly: true, active: false,
    draftNote: "Ficha mayorista pendiente de activación y confirmación del costo final.",
    isDemo: false, createdAt: "2026-12-02", fallbackTone: "paper",
    images: [{
      src: `/images/products/${id}/envase-diciembre.webp`,
      width: photo.width, height: photo.height,
      alt: `Envase de ${title}`,
      status: "reference", source: "supplier", opaque: false, view: "closed",
      origin: photo.origin,
      license: "Imagen de referencia del producto.",
    }],
    description: `${description} Se trabaja por encargo.`,
    contents: [
      ...(item.packs ? [{ label: "Sobres", quantity: item.packs }] : []),
      ...(cards ? [{ label: "Cartas por sobre", quantity: cards, note: "Contenido aleatorio." }] : []),
      ...(extraContents[id] ?? []),
    ],
    guaranteeIds: [],
  };
});
