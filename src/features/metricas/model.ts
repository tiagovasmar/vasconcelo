export const kinds = ["page", "impression", "click", "view", "add", "checkout", "submit"] as const;
export const sources = ["inicio","sellados","productos","singles","expansiones","proximamente","carrito","favoritos","mayoristas","mayorista-directo","como-comprar"] as const;
export type Kind = typeof kinds[number];
export function section(path: string) {
  const name = path === "/" ? "inicio" : path.split("/")[1];
  if (name === "carrito" && path !== "/carrito") return null;
  return sources.find(s => s === name) ?? null;
}
export function listing(path: string) {
  return /^\/(productos|singles)\/[a-z0-9_-]+\/?$/i.test(path) ? path.replace(/\/$/, "") : null;
}
export const localDay = (time: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(time);
