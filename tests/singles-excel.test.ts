import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** La cotización del BCE se reemplaza: las pruebas no salen a internet. 7,1 yuanes por dólar. */
vi.mock("@/features/fx/ecb", () => ({
  rmbQuote: async () => ({ date: "2026-12-16", rate: 71_000 }),
  jpyQuote: async () => ({ date: "2026-12-16", rate: 1_500_000 }),
}));

import { costExpenses, costPurchaseItemMedia, costPurchases, singlePhotos, singleUnits } from "@/db/schema";
import { allowedPhotoUrl, parseAmountMinor, parseGrader, parseLanguage, parseSinglesWorkbook, singlesTemplate, EXCEL_COLUMNS } from "@/features/singles/excel";
import { fetchSupplierPhoto, importSinglesExcel, reviewSinglesExcel } from "@/features/singles/excel-import";
import { loadSingleStates } from "@/features/singles/estado";
import { singleCosts } from "@/features/singles/costos";
import { singlesSheet } from "@/features/singles/panel";
import { applyAction } from "@/features/singles/servicio";
import { suggestedPrice } from "@/features/singles/modelo";
import { setManualRate } from "@/features/fx/service";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
let db: TestDb;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "singles-excel-"));
  process.env.RECEIPTS_DIR = path.join(dir, "privado");
  process.env.UPLOADS_DIR = path.join(dir, "publico");
});
afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.RECEIPTS_DIR; delete process.env.UPLOADS_DIR; });
beforeEach(async () => { db = await openTestDb({ max: 5 }); await setManualRate(db, 1400, actor, "prueba"); });

type Row = Partial<Record<(typeof EXCEL_COLUMNS)[number]["key"], string | number>>;
/** `headers`: encabezado escrito en el archivo → clave de la fila de prueba (para probar encabezados distintos de la plantilla). */
async function workbook(rows: Row[], headers: Array<[string, string]> = EXCEL_COLUMNS.map((c) => [c.header, c.key])) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Cartas");
  ws.addRow(headers.map(([h]) => h));
  const keys = headers.map(([, k]) => k);
  for (const r of rows) ws.addRow(keys.map((k) => (r as Record<string, unknown>)[k] ?? null));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const JIRACHI: Row = { pedido: "4021987654321", tienda: "卡牌小铺", fecha: "2026-12-10", carta: "Jirachi", gradeadora: "PCG", nota: "10", certificacion: "PCG-0001",
  idioma: "japonés", precio_pagado: 175, moneda: "RMB", precio_sugerido_usd: 65, foto_url: "https://img.alicdn.com/imgextra/jirachi.jpg", link_producto: "https://item.taobao.com/item.htm?id=1" };
const RIOLU: Row = { carta: "Riolu", gradeadora: "sin gradear", idioma: "japones", cantidad: 2, precio_pagado: "59,8", precio_sugerido_usd: "20" };

const fakeFetch = (bytes: Buffer, opts: { type?: string } = {}) => vi.fn(async () => new Response(new Uint8Array(bytes), { status: 200, headers: { "content-type": opts.type ?? "image/jpeg" } })) as unknown as typeof fetch;
const plate = () => sharp({ create: { width: 600, height: 800, channels: 3, background: "#ccc" } }).jpeg().toBuffer();

describe("precio sugerido con 57 % de margen", () => {
  it("precio = costo / 0,43, hacia arriba al dólar entero; sin costo no hay sugerido", () => {
    expect(suggestedPrice(4300)).toBe(10000);
    expect(suggestedPrice(2539)).toBe(6000); // 25,39 / 0,43 = 59,05 → 60
    expect(suggestedPrice(null)).toBeNull();
    expect(suggestedPrice(0)).toBeNull();
    for (const c of [1, 99, 2539, 12_345, 99_999]) {
      const p = suggestedPrice(c)!;
      expect((p - c) / p).toBeGreaterThanOrEqual(0.57);
      expect((p - 100 - c) / (p - 100)).toBeLessThan(0.57);
    }
  });
});

describe("planilla de singles: lectura y validación", () => {
  it("interpreta importes, idiomas, gradeadoras y hosts de fotos", () => {
    expect(parseAmountMinor("175")).toBe(17500);
    expect(parseAmountMinor("59,8")).toBe(5980);
    expect(parseAmountMinor("¥1.234,50")).toBe(123450);
    expect(parseAmountMinor("1,234.50")).toBe(123450);
    expect(parseAmountMinor("1.234")).toBe(123400);
    expect(parseAmountMinor("-3")).toBeNull();
    expect(parseAmountMinor("abc")).toBeNull();
    expect(parseLanguage("Japonés")).toBe("ja");
    expect(parseLanguage("chino simplificado")).toBe("zh");
    expect(parseLanguage("Chino tradicional")).toBe("zh-TW");
    expect(parseGrader("psa")).toEqual({ grader: "PSA", other: null });
    expect(parseGrader("Beckett")).toEqual({ grader: "BGS", other: null });
    expect(parseGrader("Sin gradear")).toEqual({ grader: "sin_gradear", other: null });
    expect(parseGrader("ACE")).toEqual({ grader: "otra", other: "ACE" });
    expect(allowedPhotoUrl("https://img.alicdn.com/a.jpg")).not.toBeNull();
    expect(allowedPhotoUrl("//gd1.alicdn.com/a.jpg")).not.toBeNull();
    expect(allowedPhotoUrl("http://img.alicdn.com/a.jpg")).toBeNull();
    expect(allowedPhotoUrl("https://alicdn.com.evil.test/a.jpg")).toBeNull();
    expect(allowedPhotoUrl("https://169.254.169.254/latest")).toBeNull();
  });

  it("acepta encabezados con mayúsculas, acentos y sinónimos, y marca cada fila en verde, amarillo o rojo", async () => {
    const data = await workbook([
      { carta: "Jirachi", gradeadora: "PCG", nota: "10", idioma: "ja", precio_pagado: 175, precio_sugerido_usd: 65, foto_url: "https://img.alicdn.com/x.jpg" },
      { carta: "Riolu", precio_pagado: 20 },
      { carta: "", precio_pagado: 10, gradeadora: "PSA" },
      { carta: "Mew", precio_pagado: "gratis" },
    ], [["Carta", "carta"], ["Gradeadora", "gradeadora"], ["Nota", "nota"], ["Idioma", "idioma"], ["Precio pagado", "precio_pagado"], ["Precio sugerido", "precio_sugerido_usd"], ["Foto", "foto_url"], ["Columna rara", "x"]]);
    const parsed = await parseSinglesWorkbook(data, "compras.xlsx");
    expect(parsed.missingColumns).toEqual([]);
    expect(parsed.unknownColumns).toEqual(["Columna rara"]);
    expect(parsed.rows.map((r) => r.state)).toEqual(["verde", "amarillo", "rojo", "rojo"]);
    expect(parsed.rows[0]).toMatchObject({ currency: "RMB", quantity: 1, unitPriceMinor: 17500, suggestedUsdMinor: 6500, language: "ja", grader: "PCG", grade: "10" });
    expect(parsed.rows[2].errors).toContain("Falta el nombre de la carta.");
  });

  it("lee CSV con punto y coma y avisa certificaciones repetidas dentro del archivo", async () => {
    const csv = "carta;gradeadora;certificacion;precio_pagado\nZekrom;PCG;111;100\nZekrom;PCG;1-11;100\n";
    const parsed = await parseSinglesWorkbook(Buffer.from(csv), "x.csv");
    expect(parsed.rows.map((r) => r.state)).toEqual(["amarillo", "rojo"]);
    expect(parsed.rows[1].errors[0]).toMatch(/fila 2/);
  });

  it("lee planillas con XML prefijado y rutas absolutas (formato del OpenXML SDK, el que genera ChatGPT)", async () => {
    const zip = await JSZip.loadAsync(await workbook([{ carta: "Mew ex", gradeadora: "PCG", nota: "9", precio_pagado: 49.8, precio_sugerido_usd: 15 }]));
    const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    for (const name of Object.keys(zip.files)) {
      if (zip.files[name].dir) continue;
      let xml = await zip.files[name].async("string");
      if (name.endsWith(".rels")) xml = xml.replace(/Target="(?!\/)([^"]+)"/g, (_m, t: string) => `Target="/${path.posix.normalize(path.posix.join(name.replace(/_rels\/[^/]+\.rels$/, ""), t))}"`);
      else if (xml.includes(`xmlns="${NS}"`)) xml = "\uFEFF" + xml.replace(/<(\/?)(?=[A-Za-z])(?!\?)/g, "<$1x:").replace(`xmlns="${NS}"`, `xmlns:x="${NS}"`);
      zip.file(name, xml);
    }
    const prefixed = Buffer.from(await zip.generateAsync({ type: "nodebuffer" }));
    await expect(new ExcelJS.Workbook().xlsx.load(prefixed as unknown as ArrayBuffer)).rejects.toThrow();
    const parsed = await parseSinglesWorkbook(prefixed, "Cartas_Taobao.xlsx");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).toMatchObject({ cardName: "Mew ex", grader: "PCG", grade: "9", unitPriceMinor: 4980, suggestedUsdMinor: 1500 });
  });

  it("la plantilla tiene todas las columnas y se vuelve a leer sin errores", async () => {
    const parsed = await parseSinglesWorkbook(await singlesTemplate(), "plantilla.xlsx");
    expect(parsed.sheet).toBe("Cartas");
    expect(parsed.missingColumns).toEqual([]);
    expect(parsed.rows).toEqual([]);
  });

  it("una certificación con cantidad mayor que 1 es un error", async () => {
    const parsed = await parseSinglesWorkbook(await workbook([{ carta: "Lugia", gradeadora: "PSA", nota: "10", certificacion: "999", cantidad: 2, precio_pagado: 100 }]), "a.xlsx");
    expect(parsed.rows[0].state).toBe("rojo");
  });
});

describe("planilla de singles: importación", () => {
  it("crea la compra con comisión de Taobao, una carta por unidad, sin precio de venta y con el sugerido; reimportar no duplica", async () => {
    const data = await workbook([JIRACHI, RIOLU]);
    const fetcher = fakeFetch(await plate());
    const review = await reviewSinglesExcel(db, data, "taobao.xlsx");
    expect(review.importable).toBe(2);
    expect(review.units).toBe(3);
    expect(await db.select().from(singleUnits)).toHaveLength(0);

    const r = await importSinglesExcel(db, data, "taobao.xlsx", actor, { fetcher });
    expect(r).toMatchObject({ created: 3, existing: 0, skipped: 0, photos: { saved: 1, failed: 0 } });
    expect(r.purchases).toHaveLength(1);
    const [purchase] = await db.select().from(costPurchases).where(eq(costPurchases.id, r.purchases[0].id));
    expect(purchase).toMatchObject({ currency: "RMB", managedImport: true, rmbPerUsd10k: 71_000, reference: "4021987654321", supplier: "卡牌小铺" });
    const fee = await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, purchase.id));
    expect(fee).toHaveLength(1);
    expect(fee[0]).toMatchObject({ kind: "comisiones_compra", certainty: "estimado", amountOriginalMinor: Math.round((17500 + 2 * 5980) * 0.03) });

    const singles = await db.select().from(singleUnits);
    expect(singles).toHaveLength(3);
    for (const s of singles) expect(s.priceUsdMinor).toBeNull();
    const jirachi = singles.find((s) => s.cardName === "Jirachi")!;
    expect(jirachi).toMatchObject({ grader: "PCG", grade: "10", certNumber: "PCG-0001", language: "ja", suggestedPriceUsdMinor: 6500, status: "borrador" });
    expect(jirachi.fieldsMeta).toMatchObject({ cardName: { source: "proveedor", confirmed: false, confidence: "alta" } });
    expect(jirachi.supplierText).toContain("item.taobao.com");
    expect(singles.filter((s) => s.cardName === "Riolu").map((s) => s.suggestedPriceUsdMinor)).toEqual([2000, 2000]);

    // Foto del anuncio: referencia del proveedor, privada y NO autorizada para publicar.
    const media = await db.select().from(costPurchaseItemMedia).where(eq(costPurchaseItemMedia.purchaseId, purchase.id));
    expect(media).toHaveLength(1);
    expect(media[0].source).toBe("proveedor_referencia");
    const photos = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, jirachi.id));
    expect(photos).toHaveLength(1);
    expect(photos[0].authorized).toBe(true); // el dueño está autorizado a usar las fotos del proveedor (17/12/2026)

    // Costo ligado a la compra: 175 RMB × (dólar de la tienda / 7,1) + comisión, en USD ≈ 175 / 7,1 × 1,03.
    const states = await loadSingleStates(db, { ids: [jirachi.id] });
    const sheet = await singlesSheet(db, { ids: [jirachi.id] });
    const cost = (await singleCosts(db, states, sheet.rate10k)).get(jirachi.id)!;
    expect(cost.finalUsdMinor).not.toBeNull();
    expect(Math.abs(cost.finalUsdMinor! - Math.round(17500 / 7.1 * 1.03))).toBeLessThanOrEqual(3);
    // Sugerido = 57 % de margen sobre la venta, desde el costo (no el de la planilla), redondeado hacia arriba al dólar.
    expect(sheet.rows[0].suggestedPriceUsdMinor).toBe(suggestedPrice(cost.finalUsdMinor));
    expect(sheet.rows[0].suggestedPriceUsdMinor! % 100).toBe(0);
    expect((sheet.rows[0].suggestedPriceUsdMinor! - cost.finalUsdMinor!) / sheet.rows[0].suggestedPriceUsdMinor!).toBeGreaterThanOrEqual(0.57);
    expect(sheet.rows[0].errors).toContain("Falta el precio de venta.");

    // Nada se publica solo: publicar sin precio falla.
    const pub = await applyAction(db, { ids: [jirachi.id], action: "publicar" }, actor);
    expect(pub.done).toEqual([]);

    const again = await importSinglesExcel(db, data, "taobao.xlsx", actor, { fetcher });
    expect(again).toMatchObject({ created: 0, existing: 3 });
    expect(again.purchases[0]).toMatchObject({ id: purchase.id, replayed: true });
    expect(await db.select().from(singleUnits)).toHaveLength(3);
    expect(await db.select().from(costPurchases)).toHaveLength(1);
  });

  it("no importa las filas en rojo ni certificaciones que ya existen en la tienda", async () => {
    await importSinglesExcel(db, await workbook([JIRACHI]), "a.xlsx", actor, { fetcher: fakeFetch(await plate()) });
    const second = await workbook([{ ...JIRACHI, pedido: "otro" }, { carta: "Mew", precio_pagado: 30, moneda: "USD", precio_sugerido_usd: 45 }]);
    const review = await reviewSinglesExcel(db, second, "b.xlsx");
    expect(review.rows[0].state).toBe("rojo");
    expect(review.rows[0].errors.join(" ")).toMatch(/Ya hay una carta cargada/);
    const r = await importSinglesExcel(db, second, "b.xlsx", actor, { fetcher: fakeFetch(await plate()) });
    expect(r).toMatchObject({ created: 1, skipped: 1 });
    expect(r.purchases[0].currency).toBe("USD");
    const [mew] = await db.select().from(singleUnits).where(eq(singleUnits.cardName, "Mew"));
    expect(mew.suggestedPriceUsdMinor).toBe(4500);
    const [p] = await db.select().from(costPurchases).where(eq(costPurchases.id, r.purchases[0].id));
    expect(await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, p.id))).toHaveLength(0);
  });

  it("una planilla sin filas válidas no escribe nada", async () => {
    await expect(importSinglesExcel(db, await workbook([{ carta: "Mew" }]), "c.xlsx", actor)).rejects.toThrow(/Ninguna fila/);
    expect(await db.select().from(costPurchases)).toHaveLength(0);
  });
});

describe("fotos del proveedor", () => {
  it("solo descarga imágenes de hosts admitidos, también tras redirecciones", async () => {
    const img = await plate();
    expect(await fetchSupplierPhoto("https://img.alicdn.com/a.jpg", fakeFetch(img))).toEqual(img);
    const notImage = fakeFetch(Buffer.from("<html>"), { type: "text/html" });
    expect(await fetchSupplierPhoto("https://img.alicdn.com/a.jpg", notImage)).toBeNull();
    const never = vi.fn() as unknown as typeof fetch;
    expect(await fetchSupplierPhoto("https://example.com/a.jpg", never)).toBeNull();
    expect(never).not.toHaveBeenCalled();
    const redirect = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.test/a.jpg" } })) as unknown as typeof fetch;
    expect(await fetchSupplierPhoto("https://img.alicdn.com/a.jpg", redirect)).toBeNull();
    expect(redirect).toHaveBeenCalledTimes(1);
  });
});
