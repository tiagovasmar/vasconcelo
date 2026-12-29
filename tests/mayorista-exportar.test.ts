import { beforeEach, expect, it, vi } from "vitest";
import { baseTier, exportDate, exportPages, minimumText } from "@/features/mayorista/export-image";
import type { WholesaleRow } from "@/features/mayorista/calc";
import { catalogPdf } from "@/features/mayorista/export-pdf";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { exportGroup, exportGroupLabel } from "@/features/mayorista/export-groups";

const state = vi.hoisted(() => ({ user: null as null | { id: string; admin?: boolean }, allowed: false, price: 11000 }));
vi.mock("@/server/session", () => ({ userFromRequest: async () => state.user }));
vi.mock("@/server/admin", () => ({ isAdmin: (u: { admin?: boolean } | null) => Boolean(u?.admin) }));
vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/features/mayorista/precios", () => ({
  wholesaleAccess: async () => ({ ok: state.allowed }),
  wholesaleCatalog: async () => ({ rows: [{ productId: "caja", tiers: [{ minQty: 2, unitUsdMinor: state.price }] }, { productId: "sin-precio", tiers: [] }, { productId: "cero", tiers: [{ minQty: 1, unitUsdMinor: 0 }] }], rules: { minBoxes: 3 }, fx: { rate10k: null, status: "expired" } }),
}));
import { GET } from "@/app/api/mayoristas/exportar/route";

beforeEach(() => { state.user = null; state.allowed = false; state.price = 11000; });
it("protege los precios: la exportación es solo del dueño (ni visitantes ni cuentas mayoristas aprobadas)", async () => {
  expect((await GET(new Request("http://localhost/api/mayoristas/exportar"))).status).toBe(401);
  state.user = { id: "cliente" };
  expect((await GET(new Request("http://localhost/api/mayoristas/exportar"))).status).toBe(403);
  state.allowed = true;
  expect((await GET(new Request("http://localhost/api/mayoristas/exportar"))).status).toBe(403);
});
it("consulta el precio de nuevo en cada generación, sin caché ni costos privados", async () => {
  state.user = { id: "duenio", admin: true };
  const first = await GET(new Request("http://localhost/api/mayoristas/exportar"));
  expect(first.headers.get("cache-control")).toBe("no-store");
  expect((await first.json()).rows[0].tiers[0].unitUsdMinor).toBe(11000);
  state.price = 11500;
  const data = await (await GET(new Request("http://localhost/api/mayoristas/exportar"))).json();
  expect(data.rows[0].tiers[0].unitUsdMinor).toBe(11500);
  expect(data.generatedAt).toBeGreaterThan(0);
  expect(data).not.toHaveProperty("costs");
  expect(data.fx.rate10k).toBeNull();
  expect(data.rows).toHaveLength(1);
  expect(data.minBoxes).toBe(3);
  expect(data.minUsdMinor).toBe(30_000);
});
it("usa el primer tramo por cantidad aunque los tramos estén desordenados", () => {
  const row = { tiers: [{ minQty: 12, unitUsdMinor: 8000 }, { minQty: 2, unitUsdMinor: 11000 }] } as WholesaleRow;
  expect(baseTier(row)).toMatchObject({ minQty: 2, unitUsdMinor: 11000 });
  expect(baseTier({ ...row, tiers: [] })).toBeNull();
});
it("separa en láminas sin perder productos y fecha según Buenos Aires", () => {
  const rows = Array.from({ length: 13 }, (_, i) => ({ productId: String(i), tiers: [{ minQty: 1, unitUsdMinor: 100 }] }) as WholesaleRow);
  expect(exportPages(rows).map((p) => p.length)).toEqual([6, 6, 1]);
  expect(exportPages(rows).flat()).toEqual(rows);
  expect(exportPages([])).toEqual([]);
  expect(exportPages([...rows, { productId: "pendiente", tiers: [] } as unknown as WholesaleRow]).flat()).toEqual(rows);
  expect(exportDate(Date.parse("2026-11-07T01:00:00Z"))).toBe("06/11/2026");
});

const exportRow = (productId: string, title: string, kind = "box", language = "zh", game?: WholesaleRow["game"]): WholesaleRow => ({
  productId, title, kind, language, game, slug: productId, sku: productId, image: null,
  tiers: [{ minQty: 1, unitUsdMinor: 5500, unitArsMinor: null }],
});

it("agrupa los tipos de Pokémon y luego One Piece y Dragon Ball, aunque entren mezclados", () => {
  const ordered = [
    exportRow("slim", "151 Hope · Caja Slim de 15 sobres"),
    exportRow("china", "30th Celebration · Caja"),
    exportRow("japon", "Aura Seeker · Caja", "box", "ja"),
    exportRow("ball", "Pikachu · Poké Ball roja", "special-box"),
    exportRow("figure", "30th · Set de figura de Pikachu", "special-box"),
    exportRow("one-piece-op-02-ja", "Paramount War", "box", "ja"),
    exportRow("dragon-ball-fb01-ja", "Awakened Pulse", "box", "ja"),
  ];
  const pages = exportPages([...ordered].reverse());
  expect(pages.map((page) => page[0].productId)).toEqual(ordered.map((row) => row.productId));
  expect(pages.every((page) => page.length === 1)).toBe(true);
  expect(exportGroupLabel(pages[0][0])).toBe("Pokémon · Cajas Slim");
});

it("continúa una categoría en otra página y empieza la siguiente sin mezclarlas ni perder cajas", () => {
  const slim = Array.from({ length: 7 }, (_, i) => exportRow(`slim-${i}`, `Slim ${i}`));
  const japanese = exportRow("japanese", "VSTAR Universe", "box", "ja");
  const noPrice = { ...exportRow("pending", "Slim pendiente"), tiers: [] };
  const input = [japanese, slim[0], noPrice, ...slim.slice(1)];
  const pages = exportPages(input);
  expect(pages.map((page) => page.length)).toEqual([6, 1, 1]);
  expect(pages.flat()).toEqual([...slim, japanese]);
  expect(pages.every((page) => new Set(page.map(exportGroup)).size === 1)).toBe(true);
  expect(input[0]).toBe(japanese);
});

it("clasifica por juego antes que idioma y conserva sets, monedas y sobres fuera de las cajas", () => {
  expect(exportGroup(exportRow("nuevo", "Caja Slim", "box", "zh", "one-piece"))).toBe("one-piece");
  expect(exportGroup(exportRow("nuevo", "Caja", "box", "ja", "dragon-ball"))).toBe("dragon-ball");
  expect(exportGroup(exportRow("super-ball", "Super Ball azul", "special-box"))).toBe("pokeballs");
  expect(exportGroup(exportRow("coins", "30th · Set con monedas", "special-box"))).toBe("sets");
  expect(exportGroup(exportRow("pack", "Sobre Slim", "booster"))).toBe("other-pokemon");
});

it("crea un PDF válido con una página por lámina y la fecha de esa generación", async () => {
  const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN4sAAAAASUVORK5CYII=", "base64")], { type: "image/png" });
  const time = Date.parse("2026-11-06T18:00:00Z");
  const blob = await catalogPdf([png, png], time);
  expect(blob.type).toBe("application/pdf");
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  expect(pdf.getPageCount()).toBe(2);
  expect(pdf.getCreationDate()?.getTime()).toBe(time);
  expect(pdf.getPages().every((page) => page.getWidth() === 540)).toBe(true);
});
it("arma el PDF liviano con láminas JPG y un enlace para pedir en cada página", async () => {
  const jpg = new Blob([new Uint8Array(await sharp({ create: { width: 108, height: 156, channels: 3, background: "#0c3e32" } }).jpeg().toBuffer())], { type: "image/jpeg" });
  const pdf = await PDFDocument.load(await (await catalogPdf([jpg, jpg], Date.now())).arrayBuffer());
  expect(pdf.getPages().map((page) => page.node.Annots()?.size())).toEqual([1, 1]);
  expect(pdf.getPage(0).getHeight()).toBe(780);
});
it("informa los dos mínimos: cajas y total en dólares", () => {
  expect(minimumText({ minBoxes: 3, minUsdMinor: 30_000 })).toMatch(/^3 cajas en total y .*300/);
  expect(minimumText({ minBoxes: null, minUsdMinor: null })).toBe("");
});
it("no crea un PDF vacío si no hay productos con precio", async () => {
  await expect(catalogPdf([], Date.now())).rejects.toThrow("No hay láminas");
});
