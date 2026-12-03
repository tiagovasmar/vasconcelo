import type { WholesaleRow } from "./calc";

/** Orden comercial de las láminas; cada sección empieza en una página nueva. */
export const exportGroups = [
  { id: "slim", label: "Pokémon · Cajas Slim" },
  { id: "chinese-boxes", label: "Pokémon · Booster boxes en chino" },
  { id: "japanese-boxes", label: "Pokémon · Booster boxes en japonés" },
  { id: "pokeballs", label: "Pokémon · Poké Balls" },
  { id: "figures", label: "Pokémon · Figuras" },
  { id: "sets", label: "Pokémon · Sets y coleccionables" },
  { id: "other-pokemon", label: "Pokémon · Sobres y accesorios" },
  { id: "one-piece", label: "One Piece" },
  { id: "dragon-ball", label: "Dragon Ball" },
  { id: "lorcana", label: "Disney Lorcana" },
] as const;

export type ExportGroupId = (typeof exportGroups)[number]["id"];

export function exportGroup(row: Pick<WholesaleRow, "productId" | "title" | "kind" | "language" | "game">): ExportGroupId {
  // El juego tiene prioridad sobre el formato y el idioma de la caja.
  if (row.game === "one-piece" || row.productId.startsWith("one-piece-")) return "one-piece";
  if (row.game === "dragon-ball" || row.productId.startsWith("dragon-ball-")) return "dragon-ball";
  if (row.game === "lorcana" || row.productId.startsWith("lorcana-")) return "lorcana";
  const text = `${row.productId} ${row.title ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (row.kind === "box" && /\bslim\b/.test(text)) return "slim";
  if (row.kind === "box" && row.language === "zh") return "chinese-boxes";
  if (row.kind === "box" && row.language === "ja") return "japanese-boxes";
  if (/poke[ -]?ball|super[ -]?ball|great[ -]?ball|pokebola/.test(text)) return "pokeballs";
  if (/figura|figure/.test(text)) return "figures";
  if (["special-box", "kit", "bundle", "illustration-set"].includes(row.kind)) return "sets";
  return "other-pokemon";
}

export function exportGroupLabel(row: Parameters<typeof exportGroup>[0]): string {
  return exportGroups.find((group) => group.id === exportGroup(row))!.label;
}
