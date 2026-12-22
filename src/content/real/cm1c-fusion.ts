import type { Expansion, ImageAsset, Product, Source } from "../schema";
import photos from "./fotos-cm1c-fusion.json";

const reviewed = "2026-12-18";
export const sources: Source[] = [
  { id: "cm1c-cn", publisher: "Pokémon China", url: "https://www.pokemon.cn/tcg/24995.html", consultedAt: reviewed, scope: "Anuncio de 超群划空, lanzamiento y presentaciones." },
  { id: "cm1c-ebi", publisher: "EBI Collectibles", url: "https://www.ebicollectibles.com/blog/chinese-ascended-heroes-cm1c-release-news", consultedAt: reviewed, scope: "Numeración, ilustraciones y selección de cartas reveladas." },
  { id: "cm1c-52poke", publisher: "52Poké (enciclopedia comunitaria)", url: "https://wiki.52poke.com/wiki/CM1", consultedAt: "2026-12-22", scope: "Sobres por caja: 15 en el formato de 5 cartas y 6 en el de 20." },
  { id: "cm1c-japan2uk", publisher: "Japan2UK", url: "https://www.japan2uk.com/blogs/product-news/simplified-chinese-pokemon-enters-its-mega-phase-with-soaring-above-the-rest-cm1-c", consultedAt: "2026-12-22", scope: "Nombre difundido en inglés y contenido de las cajas Slim (15 sobres de 5) y Jumbo (6 sobres de 20)." },
  { id: "fw-dec-jp", publisher: "Bandai Japón", url: "https://www.dbs-cardgame.com/fw/jp/products/?tags=BoosterPack", consultedAt: reviewed, scope: "Ediciones japonesas FB11, FB12, SB01 y SB02." },
];
const base = {
  kind: "box", currency: "ARS", priceBase: "usd", priceUsdMinor: null, priceMinor: null,
  stockQuantity: 0, orderOnly: true, active: true, isDemo: false, createdAt: reviewed, guaranteeIds: [],
} as const;

function photo(key: keyof typeof photos, alt: string, view: "closed" | "front"): ImageAsset {
  return { ...photos[key], alt, view, status: "reference", source: "supplier",
    license: view === "closed" ? "Foto de referencia de Samurai Sword Tokyo." : "Imagen de referencia publicada por EBI Collectibles." };
}
const fusion = [
  ["fb12", "Reach the God", "Goku en Super Saiyan God protagoniza la portada de la duodécima expansión de Fusion World."],
  ["fb11", "Brightness of Hope", "Goku en Super Saiyan encabeza la undécima expansión de Fusion World."],
  ["sb01", "Manga Booster 01", "La primera entrega de Manga Booster lleva a las cartas las ilustraciones originales de Akira Toriyama."],
  ["sb02", "Manga Booster 02", "La segunda entrega de Manga Booster reúne nuevas escenas del manga de Akira Toriyama. Entre los posibles hallazgos hay marcadores de energía ilustrados."],
] as const;
const boxes = fusion.map(([key, name, intro]): Product => {
  const id = `dragon-ball-${key}-ja`, code = key.toUpperCase();
  return { ...base, guaranteeIds: [], id, slug: id, sku: `DRAGON-BALL-${code}-JP`,
    game: "dragon-ball", language: "ja", region: "JP", expansionIds: [], fallbackTone: "paper",
    title: `${name} (${code}) · Caja de 24 sobres`,
    aliases: ["Dragon Ball Super Card Game Fusion World", code, code.slice(0, 2) + "-" + code.slice(2)],
    nameInfo: { kind: "official", certainty: "sources_agree", variants: [], sourceIds: ["fw-dec-jp"], verifiedAt: reviewed },
    images: [photo(key, `Caja japonesa de ${name} (${code})`, "closed")],
    description: `${intro} Caja japonesa de Dragon Ball Super Card Game Fusion World con 24 sobres de 6 cartas aleatorias cada uno (144 cartas en total).`,
    contents: [{ label: "Sobres por caja", quantity: 24, unit: "sobres" }, { label: "Cartas por sobre", quantity: 6, unit: "cartas", note: "Al azar." }],
  };
});

const aliases = ["CM1C", "超群划空", "Chinese Ascended Heroes", "Ascended Heroes", "Supreme Skies", "Mega Dream ex"];
const sourceIds = ["cm1c-cn", "cm1c-ebi", "cm1c-52poke", "cm1c-japan2uk"];
const cardSourceIds = ["cm1c-cn", "cm1c-ebi"];
const reveals = [
  ["026", "Mega Charizard X ex", "RR"], ["081", "Mega Gardevoir ex", "RR"],
  ["108", "Mega Lucario ex", "RR"], ["116", "Mega Gengar ex", "RR"],
  ["190", "Bulbasaur", "AR"], ["191", "Ivysaur", "AR"], ["228", "Mega Venusaur ex", "SAR"],
  ["237", "Mega Mawile ex", "SAR"], ["238", "Mega Dragonite ex", "SAR"],
  ["248", "Lillie's Determination", "SAR"], ["251", "Mega Dragonite ex", "MUR"],
] as const;
const summary = "Conocida como Ascended Heroes en chino, 超群划空 (CM1C) abre la era MEGA en chino simplificado. Combina cartas de Mega Brave, Mega Symphonia, Inferno X y MEGA Dream ex en una selección propia de 251 cartas.";
export const expansions: Expansion[] = [{
  id: "cm1c", slug: "cm1c", name: "Soaring Above the Rest", originalName: "超群划空", code: "CM1C",
  aliases, language: "zh", region: "CN", series: "MEGA", releaseDate: "2027-01-15",
  nameInfo: { kind: "community", certainty: "variants", variants: ["Chinese Ascended Heroes", "Supreme Skies", "Soaring Through the Skies", "Mega Sky Streak"], sourceIds: ["cm1c-ebi", "cm1c-japan2uk"], verifiedAt: "2026-12-22" },
  summary: summary + " «Soaring Above the Rest» es el nombre con el que la difunden tiendas en inglés, NO un nombre oficial del fabricante.", tone: "gold", sourceIds, isDemo: false, cardListStatus: "partial",
  cardListNote: "Selección de 11 cartas reveladas. La numeración corresponde a la edición en chino simplificado.",
  cards: reveals.map(([n, name, rarity]) => ({
    id: "cm1c-" + n, expansionId: "cm1c", name, number: n + "/189", rarity, sourceIds: cardSourceIds,
    image: photo(n, name + " " + n + "/189 · CM1C", "front"), pullRateIds: [], isDemo: false,
  })),
}];
export const products: Product[] = [...boxes, {
  ...base, guaranteeIds: [], id: "cm1c-caja", slug: "cm1c-caja", sku: "CM1C-CN-BOX",
  title: "Soaring Above the Rest (CM1C) · Caja Slim de 15 sobres", originalTitle: "超群划空",
  variant: "Slim · 15 sobres de 5 cartas",
  language: "zh", region: "CN", aliases, expansionIds: ["cm1c"], fallbackTone: "gold",
  images: [photo("pack-slim", "Sobre Slim de 5 cartas de CM1C. Se vende la caja completa de 15 sobres.", "front")],
  description: summary + " Caja Slim de 15 sobres de 5 cartas aleatorias (75 cartas en total). Entre las destacadas están Mega Dragonite ex SAR (238/189) y su versión dorada MUR (251/189), Mega Mawile ex SAR (237/189) con ilustración exclusiva de China y Lillie's Determination SAR (248/189). También podés encontrar a Mega Charizard X ex, Mega Gengar ex, Mega Lucario ex y Mega Gardevoir ex. Si juntás a Bulbasaur, Ivysaur y Mega Venusaur ex, sus tres ilustraciones forman una sola escena. Lanzamiento en China el 15 de enero de 2027.",
  // El dueño vende solo el formato Slim (22/12/2026).
  contents: [
    { label: "Sobres por caja", quantity: 15, unit: "sobres", note: "Formato Slim. Cantidad según tiendas y bases de datos; el fabricante todavía no publicó la suya." },
    { label: "Cartas por sobre", quantity: 5, unit: "cartas", note: "Al azar." },
  ],
}];
