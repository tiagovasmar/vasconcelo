import { describe, expect, it } from "vitest";
import { realCatalog } from "@/content/real";
import { catalogAvailability, filterProducts, parseQuery, toSearchParams } from "@/features/catalog/query";
import { normalizeSearch, productCodes } from "@/features/catalog/codes";
import { productFacts } from "@/components/product-facts";
import type { Product } from "@/content/schema";

const products = realCatalog.products.map((p) => ({ ...p, active: true })) as Product[];
const ids = (q: string) => filterProducts(products, realCatalog.expansions, parseQuery({ q })).map((p) => p.id);
const byId = (id: string) => products.find((p) => p.id === id)!;

describe("búsqueda del catálogo", () => {
  it("encuentra por código de colección con o sin espacios y guiones, sin traer códigos parecidos", () => {
    for (const q of ["SV9", "sv 9", "sv-9"]) expect(ids(q)).toEqual(["battle-partners-caja"]);
    for (const q of ["OP-14", "op 14", "OP14"]) expect(ids(q)).toEqual(["one-piece-op-14-ja"]);
    expect(ids("SV9")).not.toContain("heat-wave-arena-caja"); // SV9a es otra colección
  });
  it("encuentra por SKU completo y por referencia en inglés ya cargada", () => {
    expect(ids("SV11W-JP-BOX")).toEqual(["white-flare-caja"]);
    expect(ids("ONE-PIECE-OP-14-JP")).toEqual(["one-piece-op-14-ja"]);
    expect(ids("journey together")).toContain("battle-partners-caja");
    expect(ids("Phantasmal Flames")).toEqual(expect.arrayContaining(["inferno-x-caja", "inferno-x-sobre"]));
  });
  it("no pega palabras comunes con números («caja 30» sigue siendo dos términos)", () => {
    expect(normalizeSearch("Caja 30")).toBe("caja 30");
    expect(normalizeSearch("OP 14")).toBe("op14");
    expect(productCodes(byId("ja-sv5a-caja"), [])).toContain("sv5a");
  });
});

describe("disponibilidad en la grilla", () => {
  const base = byId("white-flare-caja");
  it("prioriza En stock aunque venga otro lote; sin stock y con ingreso publicado es Próximamente", () => {
    expect(catalogAvailability({ ...base, stockQuantity: 3 }, true)).toBe("stock");
    expect(catalogAvailability({ ...base, stockQuantity: 0 }, true)).toBe("proximamente");
    expect(catalogAvailability({ ...base, stockQuantity: 0 }, false)).toBe("encargo");
    expect(catalogAvailability({ ...base, stockQuantity: null }, false)).toBe("pendiente");
  });
  it("el filtro se conserva en la URL junto con la búsqueda y el formato", () => {
    const q = parseQuery({ q: "sv9", disp: "stock", formato: "caja", pagina: "2" });
    expect(toSearchParams(q).toString()).toBe("q=sv9&formato=caja&disp=stock&pagina=2");
  });
});

describe("datos de la ficha", () => {
  it("muestra sobres, cartas, idioma y referencia inglesa; lo que falta queda «A confirmar»", () => {
    const f = productFacts(byId("battle-partners-caja"), realCatalog.expansions.filter((e) => byId("battle-partners-caja").expansionIds.includes(e.id)));
    expect(f.language).toBe("Japonés");
    expect(f.english).toBe("Journey Together");
    expect(f.seal).toBe("A confirmar");
    expect(f.packs).toMatch(/sobres$/);
    const sobre = productFacts(byId("zh-gongzhu-rongguang-sobre-5"), []);
    expect(sobre.packs).toBe("1 sobre");
    expect(sobre.cards).toBe("5 cartas");
    expect(sobre.editionNote).toBe(true);
  });
});
