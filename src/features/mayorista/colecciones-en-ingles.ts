import type { Product } from "@/content/schema";

// Los nombres describen las colecciones inglesas relacionadas. La selección
// regional, la numeración y la distribución de cartas pueden variar.
// https://pbcards.eu/blogs/guides/japanese-english-pokemon-set-equivalents
// https://billsarchive.com/jp-en-set-map.html
const japanese: Record<string, string> = {
  M1L: "Mega Evolution",
  M1S: "Mega Evolution",
  M2: "Phantasmal Flames",
  M2A: "Ascended Heroes",
  M3: "Perfect Order",
  M4: "Chaos Rising",
  M5: "Pitch Black",
  M6: "Delta Reign",
  M6A: "30th Celebration",
  SV11B: "Black Bolt",
  SV11W: "White Flare",
  SV10: "Destined Rivals",
  SV9A: "Destined Rivals",
  SV9: "Journey Together",
  SV8A: "Prismatic Evolutions",
  SV8: "Surging Sparks",
  SV7A: "Surging Sparks",
  SV7: "Stellar Crown",
  SV6A: "Shrouded Fable",
  SV6: "Twilight Masquerade",
  SV5A: "Twilight Masquerade",
  SV5K: "Temporal Forces",
  SV5M: "Temporal Forces",
  SV4A: "Paldean Fates",
  SV4K: "Paradox Rift",
  SV4M: "Paradox Rift",
  SV3A: "Paradox Rift",
  SV3: "Obsidian Flames",
  SV2A: "Scarlet & Violet—151",
  S12A: "Crown Zenith",
  S12: "Silver Tempest",
  S11A: "Silver Tempest",
  S11: "Lost Origin",
  S10D: "Astral Radiance",
  S10P: "Astral Radiance",
  S10A: "Lost Origin",
  S10B: "Pokémon GO",
  S9A: "Astral Radiance",
  S9: "Brilliant Stars",
  S8B: "Trainer Gallery de Brilliant Stars, Astral Radiance, Lost Origin y Silver Tempest",
  S8: "Fusion Strike",
  S6A: "Evolving Skies",
  S6K: "Chilling Reign",
  S6H: "Chilling Reign",
  S4A: "Shining Fates",
  S3A: "Vivid Voltage",
  S3: "Darkness Ablaze",
  S2A: "Darkness Ablaze",
  S2: "Rebel Clash",
  S1A: "Rebel Clash",
  S1H: "Sword & Shield",
  S1W: "Sword & Shield",
  SM12: "Cosmic Eclipse",
  SM11B: "Cosmic Eclipse",
  SM11: "Unified Minds",
  SM10A: "Unified Minds",
  SM10B: "Unified Minds",
  SM10: "Unbroken Bonds",
};

// https://pbcards.eu/blogs/guides/chinese-english-pokemon-set-equivalents
// https://www.bindarium.com/sets/pokemon-zh/guide
const chinese: Record<string, string> = {
  "zh-gengu-kailai": "Scarlet & Violet",
  "zh-qiji-qicheng": "Scarlet & Violet, Paldea Evolved",
  "zh-wuwei-taijing": "Scarlet & Violet, Paldea Evolved, Obsidian Flames",
  "zh-jiajiang-huihe": "Obsidian Flames, Paradox Rift",
  "zh-heijing-chicheng": "Obsidian Flames, Paradox Rift",
  "zh-zhenshi-xuanxu": "Paradox Rift",
  "zh-liren-mengxing": "Temporal Forces, Twilight Masquerade",
  "zh-cuican-guihuan": "Twilight Masquerade, Shrouded Fable",
  "zh-xingcai-jingli": "Stellar Crown, Surging Sparks",
  "zh-taijing-shengju": "Prismatic Evolutions",
  "zh-gongzhu-rongguang": "Journey Together, Destined Rivals",
  "zh-30-zhounian": "30th Celebration",
  "zh-black-bolt": "Black Bolt",
  "zh-white-flare": "White Flare",
  "zh-jiucai-peng-jumbo-caja": "Fusion Strike, Evolving Skies",
  "zh-jiucai-yuan-jumbo-caja": "Fusion Strike, Evolving Skies",
};

export function englishSetsFor(product: Product, code: string | null): string | null {
  if (product.game && product.game !== "pokemon") return null;
  if (product.language === "ja") return code ? japanese[code.toUpperCase()] ?? null : null;
  if (product.language !== "zh") return null;
  if (product.id.startsWith("zh-151-")) return "Scarlet & Violet—151";
  return chinese[product.id] ?? chinese[product.expansionIds[0]] ?? null;
}
