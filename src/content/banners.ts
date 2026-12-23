import inicio from "./colecciones/imagenes-inicio.json";
import recortes from "./colecciones/imagenes-recortes.json";

/**
 * Un banner por colección: arte (recorte de una ilustración de carta oficial, ver imagenes-inicio.json), colores y composición propios.
 * Textos en español, sin fechas ni campañas del fabricante.
 */
type Photo = { src: string; width: number; height: number; alt: string; /** true = el archivo conserva su fondo blanco (sin transparencia) */ opaque?: boolean };

export type Banner = {
  expansionId: string;
  slug: string;
  title: string;
  code: string;
  gameLabel?: string;
  /** Idioma de la edición que muestra la cabecera (sin dato, japonesa). */
  edition?: "china";
  productId?: string;
  productHref?: string;
  /** Texto y destino del botón principal editados en /admin/tienda (vacío = «Ver productos» y la colección). */
  ctaText?: string;
  ctaHref?: string;
  officialGallery?: string;
  /** Personaje o serie protagonista. */
  hero: string;
  tagline: string;
  /** Texto fantasma del fondo. */
  ghost: string;
  /** Paleta propia de la colección (colores CSS). */
  palette: { b1: string; b2: string; b3: string; glow: string; glow2: string; slab: string; bolt: string; bolt2: string };
  art: Photo & { frame?: { ratio: string; position: string; scale?: number } };
  /** Foto del sobre y de la caja cerrada (recortes registrados) para la composición. */
  booster?: Photo;
  box?: Photo;
  /** Composición: lado del panel de arte y sentido de la inclinación (para que no sean todos iguales). */
  layout: { flip: boolean; tilt: number };
};

const art = (id: string, alt: string) => {
  const a = inicio.find((i) => i.id === `hero-${id}`);
  if (!a) throw new Error(`Falta el arte del banner de ${id}: ejecutá node scripts/colecciones/crear-arte-inicio.mjs`);
  return { src: a.src, width: a.width, height: a.height, alt };
};
const foto = (id: string, role: "sobre" | "caja-referencia-2", alt: string) => {
  const r = recortes.find((x) => x.collectionId === id && x.role === role);
  return r ? { src: r.src, width: r.width, height: r.height, alt, opaque: !r.hasAlpha } : undefined;
};

const def = (b: Omit<Banner, "art" | "booster" | "box"> & { artAlt: string }): Banner => {
  const { artAlt, ...rest } = b;
  return { ...rest, art: art(b.expansionId, artAlt), booster: foto(b.expansionId, "sobre", `Sobre individual de ${b.title}`), box: foto(b.expansionId, "caja-referencia-2", `Caja cerrada de ${b.title}`) };
};

const expansionBanners: Banner[] = [
  def({ expansionId: "storm-emeralda", slug: "storm-emeralda", title: "Storm Emeralda", code: "M6", hero: "Mega Rayquaza ex", ghost: "STORM EMERALDA", artAlt: "Mega Rayquaza ex, ilustración de una carta oficial de Storm Emeralda",
    tagline: "Cajas y sobres japoneses sellados de la expansión de la tormenta esmeralda.", layout: { flip: false, tilt: 0 },
    palette: { b1: "#03100b", b2: "#0b4032", b3: "#04130d", glow: "rgba(46,200,140,.36)", glow2: "rgba(212,184,114,.24)", slab: "rgba(15,90,69,.55)", bolt: "#d4b872", bolt2: "#2ee6a6" } }),
  def({ expansionId: "30th-celebration", slug: "30th-celebration", title: "30th CELEBRATION", code: "M6a", hero: "Zacian V y cartas clásicas", ghost: "30th CELEBRATION", artAlt: "Zacian V, ilustración de una carta de 30th CELEBRATION",
    tagline: "Reediciones de cartas clásicas con el sello del 30.º aniversario, en cajas y sobres japoneses sellados.", layout: { flip: true, tilt: 1 },
    palette: { b1: "#140f03", b2: "#4a3708", b3: "#120d02", glow: "rgba(255,210,74,.34)", glow2: "rgba(80,150,255,.22)", slab: "rgba(120,90,10,.55)", bolt: "#ffd24a", bolt2: "#5ab0ff" } }),
  def({ expansionId: "abyss-eye", slug: "abyss-eye", title: "Abyss Eye", code: "M5", hero: "Mega Darkrai ex", ghost: "ABYSS EYE", artAlt: "Mega Darkrai ex, ilustración de una carta oficial de Abyss Eye",
    tagline: "Oscuridad y energía MEGA: cajas y sobres japoneses sellados con Mega Darkrai ex como protagonista.", layout: { flip: false, tilt: -1 },
    palette: { b1: "#05060a", b2: "#1b1233", b3: "#07090d", glow: "rgba(122,77,255,.34)", glow2: "rgba(124,255,158,.20)", slab: "rgba(60,36,110,.55)", bolt: "#9d7bff", bolt2: "#7cff9e" } }),
  def({ expansionId: "mega-dream-ex", slug: "mega-dream-ex", title: "MEGA Dream ex", code: "M2a", hero: "Mega Gengar ex", ghost: "MEGA DREAM ex", artAlt: "Mega Gengar ex, ilustración de una carta oficial de MEGA Dream ex",
    tagline: "Una expansión grande de Pokémon MEGA ex: cajas y sobres japoneses sellados.", layout: { flip: true, tilt: 0 },
    palette: { b1: "#0e0618", b2: "#2a1245", b3: "#0b0512", glow: "rgba(255,79,168,.32)", glow2: "rgba(255,228,92,.22)", slab: "rgba(110,40,120,.5)", bolt: "#ffe45c", bolt2: "#ff4fa8" } }),
  def({ expansionId: "inferno-x", slug: "inferno-x", title: "Inferno X", code: "M2", hero: "Mega Charizard X ex", ghost: "INFERNO X", artAlt: "Mega Charizard X ex, ilustración de una carta oficial de Inferno X",
    tagline: "Llamas azules y energía MEGA: cajas y sobres japoneses sellados de Inferno X.", layout: { flip: false, tilt: 1 },
    palette: { b1: "#04070f", b2: "#10213f", b3: "#05080f", glow: "rgba(70,140,255,.34)", glow2: "rgba(255,122,26,.26)", slab: "rgba(20,60,120,.55)", bolt: "#ff9a3d", bolt2: "#6fb4ff" } }),
  def({ expansionId: "heat-wave-arena", slug: "heat-wave-arena", title: "Heat Wave Arena", code: "SV9a", hero: "Ho-Oh ex de Ethan", ghost: "HEAT WAVE ARENA", artAlt: "Ho-Oh ex, ilustración de una carta oficial de Heat Wave Arena",
    tagline: "Fuego, entrenadores y Pokémon legendarios en cajas y sobres japoneses sellados.", layout: { flip: true, tilt: -1 },
    palette: { b1: "#1c0703", b2: "#5a1608", b3: "#140502", glow: "rgba(255,90,42,.36)", glow2: "rgba(255,210,74,.26)", slab: "rgba(130,40,12,.55)", bolt: "#ffd24a", bolt2: "#ff6a3a" } }),
  def({ expansionId: "white-flare", slug: "white-flare", title: "White Flare", code: "SV11W", hero: "Reshiram ex", ghost: "WHITE FLARE", artAlt: "Reshiram ex, ilustración de una carta oficial de White Flare",
    tagline: "Reshiram ex y los Pokémon de Teselia en cajas y sobres japoneses sellados.", layout: { flip: false, tilt: 0 },
    palette: { b1: "#190d09", b2: "#3b2218", b3: "#120a07", glow: "rgba(255,150,80,.34)", glow2: "rgba(255,244,225,.22)", slab: "rgba(120,70,40,.5)", bolt: "#ffd9a8", bolt2: "#ff8a4a" } }),
  def({ expansionId: "black-bolt", slug: "black-bolt", title: "Black Bolt", code: "SV11B", hero: "Zekrom ex", ghost: "BLACK BOLT", artAlt: "Zekrom ex, ilustración de una carta oficial de Black Bolt",
    tagline: "Zekrom ex y los Pokémon de Teselia en cajas y sobres japoneses sellados.", layout: { flip: true, tilt: 0 },
    palette: { b1: "#03060d", b2: "#0d2447", b3: "#04070d", glow: "rgba(74,163,255,.36)", glow2: "rgba(212,184,114,.22)", slab: "rgba(16,50,100,.55)", bolt: "#7cc4ff", bolt2: "#d4b872" } }),
];

const auraSeeker: Banner = {
  expansionId: "aura-seeker", slug: "aura-seeker", title: "Aura Seeker", code: "M7",
  hero: "Mega Lucario Z ex", ghost: "AURA SEEKER", tagline: "La expansión japonesa de Mega Lucario Z ex, en caja sellada de 30 sobres.",
  officialGallery: "https://www.pokemon-card.com/ex/m7/#anchor-pickup",
  layout: { flip: false, tilt: 0 },
  palette: { b1: "#06101b", b2: "#113556", b3: "#070e24", glow: "rgba(52,207,255,.39)", glow2: "rgba(247,56,149,.3)", slab: "rgba(23,88,137,.55)", bolt: "#82deff", bolt2: "#ff62aa" },
  // Arte y sobre de la página oficial de Pokémon Card Japón indicada arriba.
  art: { src: "/images/banners/aura-seeker-arte.webp", alt: "Mega Lucario Z ex, ilustración oficial de Aura Seeker", width: 608, height: 839, frame: { ratio: "3 / 2", position: "50% 12%", scale: 1.3 } },
  booster: { src: "/images/banners/aura-seeker-sobre.webp", alt: "Sobre japonés de Aura Seeker", width: 320, height: 616 },
  box: { src: "/images/products/aura-seeker/caja-sin-fondo.webp", alt: "Caja japonesa de Aura Seeker", width: 1087, height: 642 },
};

const azureSeasSeven: Banner = {
  expansionId: "one-piece-op14", slug: "one-piece-op14", productId: "one-piece-op-14-ja",
  gameLabel: "One Piece Card Game", title: "The Azure Sea’s Seven", code: "OP-14",
  hero: "Los Siete Guerreros del Mar", ghost: "AZURE SEA’S SEVEN", tagline: "Mihawk y Boa Hancock protagonizan esta expansión de One Piece. Caja japonesa de 24 sobres.",
  officialGallery: "https://www.onepiece-cardgame.com/cardlist/?series=550114",
  layout: { flip: false, tilt: -1 },
  palette: { b1: "#090b1e", b2: "#292459", b3: "#0c091c", glow: "rgba(106,113,255,.42)", glow2: "rgba(242,94,139,.23)", slab: "rgba(71,60,156,.48)", bolt: "#c1b0ff", bolt2: "#f1669a" },
  // Arte y envases de https://www.onepiece-cardgame.com/products/boosters/op14.php.
  art: { src: "/images/banners/op14-arte.webp", alt: "Mihawk y Boa Hancock en el arte oficial de OP-14", width: 1120, height: 1120, frame: { ratio: "3 / 2", position: "50% 28%" } },
  booster: { src: "/images/banners/op14-sobre.webp", alt: "Sobre japonés de The Azure Sea’s Seven", width: 284, height: 574 },
  box: { src: "/images/banners/op14-caja.webp", alt: "Caja japonesa de The Azure Sea’s Seven", width: 353, height: 587 },
};

const dualEvolution: Banner = {
  expansionId: "dragon-ball-fb09", slug: "dragon-ball-fb09", productId: "dragon-ball-fb09-ja",
  gameLabel: "Dragon Ball Super Card Game", title: "Dual Evolution", code: "FB09",
  hero: "Dragon Ball Fusion World", ghost: "DUAL EVOLUTION", tagline: "Son Goku y las cartas de Evolución Fusión en la caja japonesa de 24 sobres.",
  officialGallery: "https://www.dbs-cardgame.com/fw/jp/products/01_343.html",
  layout: { flip: false, tilt: 1 },
  palette: { b1: "#180a06", b2: "#613112", b3: "#200f13", glow: "rgba(255,141,46,.43)", glow2: "rgba(255,213,98,.24)", slab: "rgba(149,66,23,.57)", bolt: "#ffd073", bolt2: "#ff6c38" },
  // Carta FB09-025 y sobre de la página oficial japonesa de Bandai.
  art: { src: "/images/banners/fb09-arte.webp", alt: "Son Goku en la ilustración oficial de la carta FB09-025", width: 864, height: 1209, frame: { ratio: "3 / 2", position: "50% 26%" } },
  booster: { src: "/images/banners/fb09-sobre.webp", alt: "Sobre japonés de Dual Evolution", width: 201, height: 400 },
  box: { src: "/images/products/dragon-ball-fb09-ja/envase-v2.webp", alt: "Caja japonesa de Dual Evolution", width: 362, height: 600 },
};

/** Primera expansión MEGA en chino simplificado (22/12/2026). «Soaring Above the Rest» es el nombre que usa la comunidad, no uno oficial en inglés. */
const soaringAboveTheRest: Banner = {
  expansionId: "cm1c", slug: "cm1c", productId: "cm1c-caja", edition: "china", title: "Soaring Above the Rest", code: "CM1C",
  hero: "Mega Dragonite ex", ghost: "SOARING ABOVE", tagline: "La primera expansión MEGA en chino simplificado, en caja Slim de 15 sobres. Estreno en China: 15 de enero de 2027.",
  layout: { flip: true, tilt: 0 },
  palette: { b1: "#04140f", b2: "#0d5a4c", b3: "#1a0a18", glow: "rgba(60,220,180,.38)", glow2: "rgba(255,110,180,.3)", slab: "rgba(16,120,100,.5)", bolt: "#ffd873", bolt2: "#ff7fbd" },
  // Arte del anuncio oficial de Pokémon China: https://www.pokemon.cn/tcg/24995.html. Sobre y carta: ver fotos-cm1c-fusion.json.
  art: { src: "/images/banners/cm1c-arte.webp", alt: "Mega Dragonite en el arte oficial de CM1C", width: 880, height: 576, frame: { ratio: "3 / 2", position: "50% 50%" } },
  booster: { src: "/images/products/vasconcelo-dic/pack-slim.webp", alt: "Sobre Slim chino de CM1C", width: 420, height: 848 },
  box: { src: "/images/products/vasconcelo-dic/238.webp", alt: "Carta Mega Dragonite ex SAR de CM1C", width: 420, height: 586 },
};

/**
 * Carrusel del inicio (pedido del dueño, 05/12/2026; la colección china nueva va primero desde el 22/12/2026): Aura Seeker, después Dual Evolution y The Azure Sea’s Seven, y luego las demás
 * colecciones. White Flare y Black Bolt ya no van en el carrusel (su banner sigue en el detalle de la expansión, vía `getBanner`).
 */
const fueraDelCarrusel = new Set(["heat-wave-arena", "mega-dream-ex", "white-flare", "black-bolt"]);
export const banners: Banner[] = [
  soaringAboveTheRest,
  auraSeeker,
  dualEvolution,
  azureSeasSeven,
  ...expansionBanners.filter((b) => !fueraDelCarrusel.has(b.expansionId)),
];

export const getBanner = (expansionId: string): Banner | undefined =>
  [auraSeeker, soaringAboveTheRest].find((b) => b.expansionId === expansionId) ?? expansionBanners.find((b) => b.expansionId === expansionId);
