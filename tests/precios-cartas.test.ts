import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { realCatalog } from "@/content/real";
import { marketPicks } from "@/db/schema";
import { japanGroups, topFive, type MarketCard } from "@/features/card-market/japan";
import { marketFor, refreshBatch } from "@/features/card-market/store";
import snapshot from "@/features/card-market/snapshot.json";
import { openTestDb, type TestDb } from "./helpers/pg";

const product = (productId: number, number: string | null, extra = {}) => ({ productId, groupId: 1, categoryId: 85, name: `Carta ${productId}`, extendedData: number ? [{ name: "Number", value: number }] : [], ...extra });
const price = (productId: number, marketPrice: number | null) => ({ productId, marketPrice, subTypeName: "Holofoil" });
const cards = (usd: number): MarketCard[] => [1, 2, 3].map((id) => ({ id, name: `Carta ${id}`, number: `00${id}`, usd: usd - id, variant: "Holofoil" }));
const NEW = "2099-01-02T20:00:00.000Z";
const OLD = "2099-01-01T20:00:00.000Z";

describe("selección de las cartas más caras", () => {
  it("ordena por precio, se queda con cinco y descarta sellados, otras ediciones y precios vacíos", () => {
    const products = [
      ...[1, 2, 3, 4, 5, 6].map((n) => product(n, `${n}/100`)),
      product(7, null), product(8, "8/100", { groupId: 2 }), product(9, "9/100", { categoryId: 3 }), product(10, "10/100"),
    ];
    const prices = [...[1, 2, 3, 4, 5, 6].map((n) => price(n, n * 10)), price(7, 999), price(8, 999), price(9, 999), price(10, null)];
    expect(topFive(1, products, prices).map((c) => [c.id, c.number, c.usd])).toEqual([[6, "006", 60], [5, "005", 50], [4, "004", 40], [3, "003", 30], [2, "002", 20]]);
  });
  it("no repite un número: conserva la variante de mayor valor", () => {
    expect(topFive(1, [product(1, "94/165"), product(2, "094/165")], [price(1, 5), price(2, 600)]).map((c) => c.id)).toEqual([2]);
  });
});

describe("actualización automática", () => {
  let db: TestDb;
  beforeEach(async () => { db = await openTestDb({ max: 2 }); });
  const [first, second, third] = Object.keys(japanGroups);

  it("guarda precios nuevos, no vuelve a descargarlos y nunca retrocede a una fecha anterior", async () => {
    let calls = 0;
    const download = async (_g: number, updated: string) => { calls++; return { updated, cards: cards(500) }; };
    expect(await refreshBatch(db, NEW, 0, download)).toEqual({ changed: 3, failed: [] });
    expect(await marketFor(db, first)).toEqual({ updated: NEW, cards: cards(500) });
    expect(await refreshBatch(db, NEW, 0, download)).toEqual({ changed: 0, failed: [] });
    expect(await refreshBatch(db, OLD, 0, download)).toEqual({ changed: 0, failed: [] });
    expect(calls).toBe(3);
  });
  it("si una colección falla o viene incompleta, conserva su referencia y actualiza las demás", async () => {
    const result = await refreshBatch(db, NEW, 0, async (g, updated) => {
      if (g === japanGroups[first]) throw new Error("caído");
      return { updated, cards: g === japanGroups[second] ? cards(9).slice(0, 2) : cards(500) };
    });
    expect(result).toEqual({ changed: 1, failed: [first, second] });
    expect(await marketFor(db, first)).toEqual(snapshot[first as keyof typeof snapshot]);
    expect(await db.select().from(marketPicks).where(eq(marketPicks.expansionId, third))).toHaveLength(1);
  });
  it("las siete tandas programadas recorren todas las colecciones una vez", async () => {
    const seen: number[] = [];
    for (let batch = 0; batch < 7; batch++) await refreshBatch(db, NEW, batch, async (g, updated) => { seen.push(g); return { updated, cards: cards(500) }; });
    expect(seen.sort()).toEqual(Object.values(japanGroups).sort());
  });
});

it("la referencia incluida trae de 3 a 5 cartas ordenadas para cada colección, y todas existen en el catálogo", () => {
  const ids = new Set(realCatalog.expansions.map((e) => e.id));
  for (const id of Object.keys(japanGroups)) {
    const list = snapshot[id as keyof typeof snapshot]?.cards ?? [];
    expect(list.length, id).toBeGreaterThanOrEqual(3);
    expect(list.length, id).toBeLessThanOrEqual(5);
    expect(list.map((c) => c.usd), id).toEqual(list.map((c) => c.usd).sort((a, b) => b - a));
    expect(ids.has(id), id).toBe(true);
  }
});
