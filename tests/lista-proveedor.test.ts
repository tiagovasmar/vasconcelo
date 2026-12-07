import { describe, expect, it } from "vitest";
import { realCatalog } from "@/content/real";
import { canonCode, matchListLine, parseSupplierList, productCodes, type ListProduct } from "@/features/importaciones/lista-proveedor";

/** Lista pegada de un proveedor («2x m6a 560») → renglones con cantidad, código y precio, asociados por el código del SKU. */
const products: ListProduct[] = realCatalog.products.map((p) => ({ id: p.id, title: p.title, sku: p.sku, kind: p.kind, language: p.language, active: !("retired" in p && p.retired) }));
const match = (text: string, remembered: Record<string, string> = {}) => parseSupplierList(text).map((l) => ({ ...l, ...matchListLine(l, products, remembered) }));

describe("Lista pegada del proveedor", () => {
  it("normaliza códigos y los saca del SKU", () => {
    expect(canonCode("OP-14")).toBe("op14");
    expect(canonCode("fb02")).toBe("fb2");
    expect(canonCode("M6a")).toBe("m6a");
    expect(productCodes({ sku: "M6A-JP-BOX", title: "30th CELEBRATION · Caja de 20 sobres" })).toEqual(["m6a"]);
    expect(productCodes({ sku: "ONE-PIECE-OP-14-JP", title: "The Azure Sea’s Seven (OP-14) · Caja de 24 sobres" })).toContain("op14");
    expect(productCodes({ sku: "DRAGON-BALL-FB02-JP", title: "Blazing Aura (FB02) · Caja de 24 sobres" })).toContain("fb2");
  });

  it("lee cantidad, código y precio en los formatos habituales y propone la caja", () => {
    const lines = match(["2x m6a 560", "op-14 x3 95 c/u", "1 caja sv8a $72", "FB02 2 cajas 1.120 total", "m6 4 81,50", "Hola! te paso la lista:"].join("\n"));
    expect(lines.map((l) => [l.quantity, l.canon, l.priceMinor, l.priceHint, l.productId])).toEqual([
      [2, "m6a", 56_000, null, "30th-celebration-caja"],
      [3, "op14", 9_500, "unit", "one-piece-op-14-ja"],
      [1, "sv8a", 7_200, null, "terastal-festival-ex-caja"],
      [2, "fb2", 112_000, "total", "dragon-ball-fb02-ja"],
      [4, "m6", 8_150, null, "storm-caja"],
    ]);
  });

  it("propone el sobre si el renglón lo dice, y no adivina un código desconocido", () => {
    const [sobre, unknown] = match("10 sobres m6a 9\n2x zz99 100");
    expect(sobre.productId).toBe("30th-celebration-sobre");
    expect(unknown).toMatchObject({ productId: null, confidence: "sin_coincidencia", quantity: 2, priceMinor: 10_000 });
  });

  it("usa lo que el dueño eligió antes para ese código", () => {
    const [line] = parseSupplierList("2x zz99 100");
    expect(matchListLine(line, products, { [line.key]: "storm-caja" })).toMatchObject({ productId: "storm-caja", confidence: "recordado" });
  });

  it("ignora renglones de total y separa por punto y coma", () => {
    expect(match("2x m6a 560; 1x m6 400\nTotal 1520").map((l) => l.productId)).toEqual(["30th-celebration-caja", "storm-caja"]);
  });
});
