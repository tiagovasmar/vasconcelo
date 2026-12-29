import { expect, it } from "vitest";
import { hourlyOrder, featuredBannerIds } from "../src/content/banners";

it("cambia la portada a la hora en punto y reparte los turnos sin reiniciar a medianoche", () => {
  const start = Date.parse("2026-12-29T22:00:00-03:00");
  const order = hourlyOrder(featuredBannerIds, start);
  const turns = Array.from({ length: featuredBannerIds.length + 1 }, (_, i) => hourlyOrder(featuredBannerIds, start + i * 3600000)[0]);
  expect(turns).toEqual([...order, order[0]]);
  expect(hourlyOrder(featuredBannerIds, start + 3599999)).toEqual(order);
});

it("rota sólo lo visible, incluso con cero o una colección", () => {
  expect(hourlyOrder([], 1)).toEqual([]);
  expect(hourlyOrder(["fb12"], 3600000)).toEqual(["fb12"]);
  expect(hourlyOrder(["fb12", "gem8"], 3600000)).toEqual(["gem8", "fb12"]);
});
