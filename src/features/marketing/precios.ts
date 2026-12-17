import { usdToArsMinor } from "@/features/fx/convert";
import type { FxSnapshot, PriceMode, PriceSnapshot, StoryDesign, StoryItem } from "./tipos";

/**
 * Precios en las historias. Siempre salen del catálogo (precio base en USD) y de la cotización configurada en el admin al generar,
 * con el MISMO redondeo a $100 de la tienda (`usdToArsMinor`). Nunca una cotización fija ni inventada: sin cotización, los pesos quedan pendientes.
 */
export const arsFromUsd = (usdMinor: number | null, rate10k: number | null): number | null =>
  usdMinor !== null && rate10k ? usdToArsMinor(usdMinor, rate10k) : null;

const usdFmt = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const usdCentsFmt = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const arsFmt = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

/** «US$50» (o «US$49,90» si tiene centavos). */
export const formatUsdStory = (usdMinor: number) => `US$${usdMinor % 100 === 0 ? usdFmt.format(usdMinor / 100) : usdCentsFmt.format(usdMinor / 100)}`;
/** «$83.500». */
export const formatArsStory = (arsMinor: number) => `$${arsFmt.format(Math.round(arsMinor / 100))}`;

export type PriceLines = { main: string | null; secondary: string | null; edited: boolean };

/** Texto de precio de un producto según el modo elegido. `priceText` (escrito a mano) reemplaza al principal y se marca como modificación visual. */
export function priceLines(item: Pick<StoryItem, "priceUsdMinor" | "priceArsMinor">, mode: PriceMode, priceText?: string): PriceLines {
  const usd = item.priceUsdMinor !== null ? formatUsdStory(item.priceUsdMinor) : null;
  const ars = item.priceArsMinor !== null ? formatArsStory(item.priceArsMinor) : null;
  let main: string | null = null;
  let secondary: string | null = null;
  if (mode === "usd") main = usd;
  else if (mode === "ars") main = ars;
  else if (mode === "ambas") { main = usd ?? ars; secondary = usd && ars ? `${ars} ARS` : null; }
  const manual = priceText?.trim();
  if (manual && mode !== "ninguno") return { main: manual, secondary: manual === main ? secondary : null, edited: manual !== main };
  return { main, secondary, edited: false };
}

/** Solo cuentan los seleccionados que están DISPONIBLES y tienen precio. Sin ninguno, null (no se anuncia un mínimo). */
export function minAvailablePrice(items: StoryItem[], mode: PriceMode): { usdMinor: number | null; arsMinor: number | null } | null {
  const ok = items.filter((i) => i.status === "disponible" && (mode === "ars" ? i.priceArsMinor !== null : i.priceUsdMinor !== null || i.priceArsMinor !== null));
  if (!ok.length) return null;
  const key = (i: StoryItem) => (mode === "ars" ? i.priceArsMinor! : i.priceUsdMinor ?? Number.MAX_SAFE_INTEGER);
  const min = ok.reduce((a, b) => (key(b) < key(a) ? b : a));
  return { usdMinor: min.priceUsdMinor, arsMinor: min.priceArsMinor };
}

/** Texto «DESDE US$20» para la plantilla de precio accesible (o null si no hay disponibles con precio). */
export function fromPriceText(items: StoryItem[], mode: PriceMode): string | null {
  if (mode === "ninguno") return null;
  const min = minAvailablePrice(items, mode);
  if (!min) return null;
  return priceLines({ priceUsdMinor: min.usdMinor, priceArsMinor: min.arsMinor }, mode === "ambas" ? "usd" : mode).main;
}

export const snapshotOf = (items: StoryItem[]): PriceSnapshot =>
  Object.fromEntries(items.map((i) => [i.key, { usdMinor: i.priceUsdMinor, arsMinor: i.priceArsMinor }]));

export type PriceChange = { key: string; before: { usdMinor: number | null; arsMinor: number | null }; after: { usdMinor: number | null; arsMinor: number | null } };

/** Compara la cotización y los precios guardados en la campaña con los actuales. */
export function detectChanges(saved: { fx: FxSnapshot; prices: PriceSnapshot }, current: { fx: FxSnapshot; items: StoryItem[] }): { fxChanged: boolean; changes: PriceChange[]; stale: boolean } {
  const fxChanged = (saved.fx.rate10k ?? null) !== (current.fx.rate10k ?? null);
  const changes: PriceChange[] = [];
  for (const item of current.items) {
    const before = saved.prices[item.key];
    if (!before) continue;
    if (before.usdMinor !== item.priceUsdMinor || before.arsMinor !== item.priceArsMinor) changes.push({ key: item.key, before, after: { usdMinor: item.priceUsdMinor, arsMinor: item.priceArsMinor } });
  }
  return { fxChanged, changes, stale: fxChanged || changes.length > 0 };
}

/** Historias con un precio escrito a mano distinto del de catálogo (modificación visual que exige confirmación). */
export function visualPriceEdits(stories: StoryDesign[], items: Map<string, StoryItem>, mode: PriceMode): string[] {
  return stories.filter((s) => {
    const text = s.overrides.priceText?.trim();
    if (!text || mode === "ninguno") return false;
    const first = items.get(s.itemKeys[0] ?? "");
    return !first || priceLines(first, mode, text).edited;
  }).map((s) => s.uid);
}
