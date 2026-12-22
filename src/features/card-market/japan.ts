// TCGplayer category 85 = Pokémon Japan. IDs are specific to the Japanese print.
export const japanGroups: Record<string, number> = {
  "black-bolt": 24349,
  "white-flare": 24350,
  "heat-wave-arena": 24260,
  "inferno-x": 24459,
  "mega-dream-ex": 24499,
  "30th-celebration": 24721,
  "storm-emeralda": 24791,
  "abyss-eye": 24711,
  "terastal-festival-ex": 23909,
  "ninja-spinner": 24653,
  "nihil-zero": 24600,
  "glory-of-team-rocket": 24310,
  "mega-symphonia": 24400,
  "pokemon-card-151": 23599,
  "battle-partners": 24173,
  "super-electric-breaker": 23777,
  "ruler-of-the-black-flame": 23609,
  "shiny-treasure-ex": 23601,
  "mega-brave": 24399,
  "aura-seeker": 24956,
  "vstar-universe": 23645
};

export type MarketCard = { id: number; name: string; number: string; usd: number; variant: string };
export type Snapshot = { updated: string; cards: MarketCard[] };
type Product = { productId: number; groupId: number; categoryId: number; name: string; extendedData: { name: string; value: string }[] };
type Price = { productId: number; marketPrice: number | null; subTypeName: string };

export function topFive(group: number, products: Product[], prices: Price[]) {
  const lookup = new Map(products.filter(p => p.groupId === group && p.categoryId === 85).map(p => [p.productId,p]));
  const cards = new Map<string, MarketCard>();
  for (const price of prices) {
    const p = lookup.get(price.productId);
    if (!p || !Number.isSafeInteger(p.productId) || !price.marketPrice || !Number.isFinite(price.marketPrice) || price.marketPrice <= 0) continue;
    const field = p.extendedData?.find(f => f.name === "Number")?.value;
    const digits = field?.trim().match(/^(\d{1,3})(?:\/\d{1,3})?$/)?.[1];
    if (!digits) continue;
    const number = digits.padStart(3,"0");
    const name = p.name.replace(/\s*-\s*\d+\/\d+$/,"");
    if ((cards.get(number)?.usd ?? 0) < price.marketPrice)
      cards.set(number, {id:p.productId, name, number, usd:price.marketPrice, variant:price.subTypeName});
  }
  return [...cards.values()].sort((a,b) => b.usd - a.usd || a.id - b.id).slice(0,5);
}

async function request(path: string) {
  await new Promise(resolve => setTimeout(resolve, 130));
  const res = await fetch("https://tcgcsv.com/" + path, {
    headers: { "User-Agent": "card-price-reader/1.0" },
    signal: AbortSignal.timeout(3800)
  });
  if (!res.ok) throw new Error("TCGCSV HTTP " + res.status);
  return res;
}
export async function latestBuild() {
  const date = new Date((await (await request("last-updated.txt")).text()).trim());
  return date.toISOString();
}
export async function downloadGroup(group: number, updated: string): Promise<Snapshot> {
  const path = "tcgplayer/85/" + group;
  const products = (await (await request(path + "/products")).json()).results;
  const prices = (await (await request(path + "/prices")).json()).results;
  const cards = topFive(group, products, prices);
  if (cards.length < 3) throw new Error("Insufficient market prices for " + group);
  return {updated, cards};
}
