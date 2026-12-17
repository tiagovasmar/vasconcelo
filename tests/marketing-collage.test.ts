import { describe, expect, it } from "vitest";
import { COLLAGE_SIZE, collageGrid, collageTile } from "@/features/marketing/collage";

describe("collage para grupos", () => {
  it("solo entrega al dibujo foto y precio de venta", () => {
    const item = { priceUsdMinor: 4550, priceArsMinor: 6300000, cost: 1800, title: "Privado", previousPriceUsdMinor: 5000 };
    expect(collageTile(item, "foto", "ambas")).toEqual({ src: "foto", main: "US$45,50", secondary: "$63.000 ARS" });
    expect(collageTile(item, "foto", "ars")?.main).toBe("$63.000");
    expect(collageTile(item, "foto", "usd")?.secondary).toBeNull();
    expect(collageTile(item, undefined, "usd")).toBeNull();
    expect(collageTile({ ...item, priceArsMinor: null }, "foto", "ars")).toBeNull();
  });
  it("centra las filas sin superponer ni cortar productos", () => {
    for (let n = 1; n <= 9; n++) {
      const grid = collageGrid(n);
      expect(grid).toHaveLength(n);
      for (const [i, a] of grid.entries()) {
        expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= COLLAGE_SIZE && a.y + a.h <= COLLAGE_SIZE).toBe(true);
        for (const b of grid.slice(i + 1)) expect(a.x + a.w < b.x || a.y + a.h < b.y).toBe(true);
      }
      const row = grid.filter(cell => cell.y === grid[n - 1].y);
      expect(row[0].x).toBeCloseTo(COLLAGE_SIZE - row.at(-1)!.x - row[0].w);
    }
    expect(() => collageGrid(0)).toThrow();
    expect(() => collageGrid(10)).toThrow();
  });
});
