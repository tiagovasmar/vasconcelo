import { describe, expect, it } from "vitest";
import { realCatalog } from "@/content/catalog";
import { keepCode, withCode, withoutCode } from "@/content/real/codigos";
import { collectionFromTitle } from "@/features/mayorista/directo";

const title = (id: string) => realCatalog.products.find((p) => p.id === id)!.title;

describe("Código de la colección al final del título", () => {
  it("cada producto con colección termina con un solo código", () => {
    for (const p of realCatalog.products) {
      const codes = p.title.match(/\((?=[^)]*\d)[A-Za-z0-9.-]{2,8}\)/g) ?? [];
      expect(codes.length, p.title).toBeLessThanOrEqual(1);
      if (codes.length) expect(p.title.endsWith(codes[0] ?? ""), p.title).toBe(true);
    }
    expect(realCatalog.products.filter((p) => p.kind === "box" && !p.id.startsWith("lorcana")).filter((p) => !/\d[^()]*\)$/.test(p.title)).map((p) => p.id)).toEqual([]);
  });
  it("usa el código de cada colección y lo pasa al final si estaba en el medio", () => {
    expect(title("30th-celebration-caja")).toBe("30th CELEBRATION · Caja de 20 sobres (M6a)");
    expect(title("mega-dream-ex-caja")).toBe("MEGA Dream ex · Caja de 10 sobres (M2a)");
    expect(title("ja-sv7a-caja")).toBe("Paradise Dragona · Caja de 30 sobres (SV7a)");
    expect(title("one-piece-op-02-ja")).toBe("Paramount War · Caja de 24 sobres (OP-02)");
    expect(title("zh-151-lv-slim-caja")).toMatch(/\(151C\)$/);
  });
  it("sin código confirmado no inventa ninguno", () => {
    for (const id of ["lorcana-hyperia-city-ja", "sleeves-transparentes-pack-5", "zh-caja-ogerpon-agua"]) expect(title(id)).not.toMatch(/\)$/);
  });
  it("un título editado en el panel conserva el código, sin repetirlo", () => {
    const base = title("zh-gongzhu-rongguang-slim-caja");
    expect(keepCode("Destiny Rivals chino · Caja Slim de 15 sobres", base)).toBe("Destiny Rivals chino · Caja Slim de 15 sobres (CSV10C)");
    expect(keepCode("Destiny Rivals chino (csv10c)", base)).toBe("Destiny Rivals chino (CSV10C)");
    expect(keepCode("Ogerpon", title("zh-caja-ogerpon-agua"))).toBe("Ogerpon");
    expect(withCode(base, "CSV10C")).toBe(base);
    expect(withoutCode(base)).toBe("Chasing Glory Together · Caja Slim de 15 sobres");
  });
  it("la lista mayorista sigue separando nombre y código", () => {
    expect(collectionFromTitle(title("one-piece-op-02-ja"))).toEqual({ name: "Paramount War", code: "OP-02" });
    expect(collectionFromTitle("Paramount War (OP-02) · Caja de 24 sobres")).toEqual({ name: "Paramount War", code: "OP-02" });
    expect(collectionFromTitle(title("lorcana-hyperia-city-ja"))).toEqual({ name: "Hyperia City", code: null });
  });
});
