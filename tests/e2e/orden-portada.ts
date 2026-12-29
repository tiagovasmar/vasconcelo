import { expect, type Page } from "@playwright/test";

export const colecciones = ["cn30", "gem8", "cm1c", "fb12", "fb11", "eb05", "op18", "aura-seeker"];
export async function ordenPortada(page: Page) {
  const ids = await page.locator("[data-testid^=diapositiva-]").evaluateAll(slides =>
    slides.map(s => s.getAttribute("data-testid")!.slice("diapositiva-".length)));
  const start = colecciones.indexOf(ids[0]);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(ids).toEqual([...colecciones.slice(start), ...colecciones.slice(0, start)]);
  return ids;
}
