import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { costExpenses, costPurchaseItems } from "@/db/schema";
import { spendingReport } from "@/features/contabilidad/spending";
import { confirmPurchase, createPurchase } from "@/features/costos/service";
import {
  cleanReference, decideCurrency, distributeToTotal, photosForSplit, groupKey, mergeBatches, normalizeBatch, orderNetMerchandise, photoMinor, rowState, type PhotoOutput,
} from "@/features/importaciones/fotos";
import { simulatedPhotoOutput } from "@/features/importaciones/fotos-ia";
import { savedTaobaoRate, taobaoFee } from "@/lib/taobao-fee";
import { openTestDb } from "./helpers/pg";

type Line = PhotoOutput["lines"][number];
const line = (over: Partial<Line> = {}): Line => ({
  image: 1, order: "4012345678901234567", store: "店", originalName: "共逐荣光 补充包", translatedName: "Chasing Glory Together Booster Box", code: "CSV5C", language: "zh",
  game: "pokemon", kind: "caja", boxSize: null, variant: null, packsPerBox: null, grade: null, grader: null, certNumber: null, quantity: 2, unitPrice: "84.50",
  listPrice: null, lineTotal: null, status: "comprado", photos: [], confidence: "alta", doubt: null, ...over,
});
const output = (over: Partial<PhotoOutput> = {}): PhotoOutput => ({
  images: [{ index: 1, kind: "pedido", continuesPrevious: false, sameAsImage: null }], supplier: "Taobao", platform: "taobao", currency: "RMB",
  currencyEvidence: "¥", date: "2026-12-14", feeIncluded: false, orders: [], lines: [line()], warnings: [], ...over,
});

describe("lectura de capturas: normalización", () => {
  it("importes como texto a centavos y números de pedido largos siempre como texto", () => {
    expect(photoMinor("84.50")).toBe(8450);
    expect(photoMinor("84,5")).toBe(8450);
    expect(photoMinor("¥1189")).toBe(118900);
    expect(photoMinor("1,234.56")).toBeNull();
    expect(photoMinor("0")).toBeNull();
    const ref = "40123456789012345678901";
    expect(Number(ref).toString()).not.toBe(ref); // Number lo rompería
    expect(cleanReference(`订单号: ${ref}`)).toBe(ref);
    const r = normalizeBatch(output({ lines: [line({ order: ref })] }), { captures: [0] });
    expect(r.lines[0].reference).toBe(ref);
    expect(groupKey(r.lines[0])).toBe(ref);
  });

  it("yen o yuan: decide con la evidencia y la plataforma, y avisa si no se puede saber", () => {
    expect(decideCurrency("taobao", "JPY", "¥").currency).toBe("RMB");
    expect(decideCurrency("samurai", "RMB", "¥").currency).toBe("JPY");
    expect(decideCurrency("taobao", "RMB", "合计 1600 円").currency).toBe("JPY");
    expect(decideCurrency("particular", "RMB", "¥").currency).toBe("unknown");
    expect(decideCurrency("otro", "RMB", "100元 y 1000円").currency).toBe("unknown");
    const r = normalizeBatch(output({ platform: "tienda_japonesa", currency: "JPY", currencyEvidence: "円", lines: [line({ unitPrice: "5800.50" })] }), { captures: [0] });
    expect(r.currency).toBe("JPY");
    expect(r.lines[0].notes.join(" ")).toContain("yenes con centavos");
  });

  it("precios tachados, total del renglón, sobres por caja y total del pedido no se confunden con el precio", () => {
    const r = normalizeBatch(output({
      orders: [{ reference: "4012345678901234567", store: null, date: null, status: "pagado", merchandise: null, discount: null, shipping: null, fees: null, taxes: null, totalPaid: "360.00" }],
      lines: [
        line({ unitPrice: "220.00", listPrice: "220.00", lineTotal: "360.00", quantity: 2, confidence: "media" }),
        line({ originalName: "b", unitPrice: null, lineTotal: "88.00", quantity: 10 }),
        line({ originalName: "c", quantity: 30, packsPerBox: 30, unitPrice: "10" }),
        line({ originalName: "d", quantity: 3, unitPrice: "360.00" }),
      ],
    }), { captures: [0] });
    expect(r.lines[0].unitMinor).toBe(18000);
    expect(r.lines[0].notes.join(" ")).toContain("tachado");
    expect(r.lines[1].unitMinor).toBe(880);
    expect(r.lines[2].notes.join(" ")).toContain("sobres por caja");
    expect(r.lines[3].notes.join(" ")).toContain("total del pedido");
  });

  it("cancelados, reembolsados y recomendados quedan fuera (restaurables); repetidos del mismo pedido también, pero no los de otro pedido", () => {
    const r = normalizeBatch(output({
      orders: [{ reference: "9999999999999999999", store: null, date: null, status: "cancelado", merchandise: null, discount: null, shipping: null, fees: null, taxes: null, totalPaid: null }],
      lines: [line(), line(), line({ order: "1111111111111111111" }), line({ status: "recomendado", originalName: "rec" }), line({ order: "9999999999999999999", originalName: "x" })],
    }), { captures: [0] });
    expect(r.lines.map((l) => l.excluded)).toEqual([null, "repetido", null, "recomendado", "cancelado"]);
    expect(r.warnings.join(" ")).toContain("quedaron fuera");
  });

  it("une tandas: superpuestas sin duplicar, pedido que continúa y mismo producto en pedidos distintos", () => {
    const a = normalizeBatch(output({ lines: [line(), line({ originalName: "otro", order: "4012345678901234567" })] }), { captures: [0, 1], batch: 0 });
    const b = normalizeBatch(output({
      images: [{ index: 1, kind: "pedido", continuesPrevious: true, sameAsImage: null }],
      lines: [line(), line({ order: null, originalName: "tercero" }), line({ order: "5555555555555555555" })],
    }), { captures: [2], batch: 1, previousReference: "4012345678901234567" });
    expect(b.lines[1].reference).toBe("4012345678901234567");
    const m = mergeBatches([{ batch: a, matches: [] }, { batch: b, matches: [] }], 3);
    expect(m.lines.map((l) => l.excluded)).toEqual([null, null, "repetido", null, null]);
    expect(m.lines.filter((l) => !l.excluded).map((l) => l.reference)).toEqual(["4012345678901234567", "4012345678901234567", "4012345678901234567", "5555555555555555555"]);
    expect(m.taobao).toBe(true);
    expect(m.matches).toHaveLength(5);
    expect(b.lines[0].captures).toEqual([2]);
  });

  it("monedas mezcladas entre tandas → moneda desconocida con aviso", () => {
    const a = normalizeBatch(output(), { captures: [0] });
    const b = normalizeBatch(output({ platform: "samurai", currency: "JPY", currencyEvidence: "円" }), { captures: [1] });
    const m = mergeBatches([{ batch: a, matches: [] }, { batch: b, matches: [] }], 2);
    expect(m.currency).toBe("unknown");
    expect(m.warnings.join(" ")).toContain("monedas distintas");
  });

  it("recorta recuadros fuera de la imagen y los vincula a la captura global", () => {
    const r = normalizeBatch(output({ images: [{ index: 1, kind: "pedido", continuesPrevious: false, sameAsImage: null }, { index: 2, kind: "pedido", continuesPrevious: true, sameAsImage: null }],
      lines: [line({ image: 2, photos: [{ image: 2, x: 0.9, y: 0.1, w: 0.5, h: 0.2 }, { image: 7, x: 0, y: 0, w: 1, h: 1 }] })] }), { captures: [4, 5] });
    expect(r.lines[0].photos).toEqual([{ capture: 5, x: 0.9, y: 0.1, w: expect.closeTo(0.1, 5), h: 0.2 }]);
    expect(r.lines[0].captures).toEqual([5]);
  });

  it("estado del renglón: verde, amarillo, rojo e ignorado", () => {
    expect(rowState({ quantity: "2", price: "84,5", productId: "x" })).toBe("verde");
    expect(rowState({ quantity: "2", price: "84,5", productId: "x", matchConfidence: "propuesto" })).toBe("amarillo");
    expect(rowState({ quantity: "2", price: "84,5", productId: "x", matchConfidence: "propuesto", reviewed: true })).toBe("verde");
    expect(rowState({ quantity: "", price: "84,5", productId: "x" })).toBe("rojo");
    expect(rowState({ quantity: "2", price: "1", productId: "", excluded: "repetido" })).toBe("ignorado");
  });

  it("lector simulado: compra de Taobao en RMB con un dudoso, un tachado ignorado y un descuento general", () => {
    const r = normalizeBatch(simulatedPhotoOutput(1), { captures: [0] });
    expect(r.currency).toBe("RMB");
    expect(r.lines.filter((l) => !l.excluded)).toHaveLength(4);
    expect(r.lines.some((l) => l.confidence !== "alta")).toBe(true);
    expect(r.lines.find((l) => l.listMinor === 139900)?.unitMinor).toBe(118900);
    const b = r.orders[1];
    const sum = r.lines.filter((l) => l.reference === b.reference && !l.excluded).reduce((n, l) => n + l.quantity! * l.unitMinor!, 0);
    expect(sum - orderNetMerchandise(b)!).toBe(2700);
  });
});

describe("reparto exacto de un descuento general", () => {
  it("conserva los recortes por ejemplar al separar el ajuste de centavos", () => {
    const photos = [0, 1, 2].map((capture) => ({ capture, x: 0, y: 0, w: 1, h: 1 }));
    const line = { kind: "carta_gradeada" as const, photos };
    expect(photosForSplit(line, 3, 0, 2)).toEqual(photos.slice(0, 2));
    expect(photosForSplit(line, 3, 2, 1)).toEqual([photos[2]]);
    expect(photosForSplit({ ...line, photos: [photos[0]] }, 3, 2, 1)).toEqual([photos[0]]);
  });
  const total = (rows: Array<{ quantity: number; unitMinor: number }>) => rows.reduce((n, r) => n + r.quantity * r.unitMinor, 0);
  it("deja la suma EXACTA en lo pagado, en proporción al valor", () => {
    const rows = [{ quantity: 10, unitMinor: 880 }, { quantity: 1, unitMinor: 118900 }];
    const out = distributeToTotal(rows, 125000);
    expect(total(out)).toBe(125000);
    expect(out.filter((o) => o.source === 0).reduce((n, o) => n + o.quantity, 0)).toBe(10);
  });
  it("parte un renglón por un centavo cuando no hay otra forma de cerrar exacto", () => {
    const rows = [{ quantity: 2, unitMinor: 8450 }, { quantity: 4, unitMinor: 1000 }];
    const out = distributeToTotal(rows, 20001);
    expect(total(out)).toBe(20001);
    expect(out.length).toBeGreaterThan(2);
    expect(out.filter((o) => o.source === 1).reduce((n, o) => n + o.quantity, 0)).toBe(4);
    const prices = out.filter((o) => o.source === out.find((x, k) => out.findIndex((y) => y.source === x.source) !== k)?.source).map((o) => o.unitMinor);
    expect(Math.max(...prices) - Math.min(...prices)).toBeLessThanOrEqual(1);
  });
  it("propiedad: cualquier combinación cierra exacto sin unidades perdidas", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let t = 0; t < 300; t++) {
      const rows = Array.from({ length: 1 + rnd(6) }, () => ({ quantity: 1 + rnd(12), unitMinor: 1 + rnd(50000) }));
      const sum = total(rows);
      const units = rows.reduce((n, r) => n + r.quantity, 0);
      const target = Math.max(units, sum - rnd(Math.max(1, Math.floor(sum / 3))));
      const out = distributeToTotal(rows, target);
      expect(total(out)).toBe(target);
      rows.forEach((r, i) => expect(out.filter((o) => o.source === i).reduce((n, o) => n + o.quantity, 0)).toBe(r.quantity));
      expect(out.every((o) => o.unitMinor >= 1)).toBe(true);
    }
  });
});

describe("comisión de Taobao", () => {
  const actor = { id: "admin", email: "admin@example.test" };
  const base = { supplier: "Taobao", currency: "RMB", rateToArs10k: 2_000_000, rmbPerUsd10k: 70_000, usdToArs10k: 14_000_000,
    items: [{ productId: "storm-caja", quantity: 2, unitPriceOriginalMinor: 8450 }, { productId: "storm-sobre", quantity: 10, unitPriceOriginalMinor: 880 }] };

  it("se calcula sobre la mercadería neta, una sola fila, por valor, y se recalcula al editar sin duplicarse", async () => {
    const db = await openTestDb();
    const now = Date.now();
    const body = { ...base, purchasedAt: now, taobaoBps: 300, idempotencyKey: "compra-fotos-taobao-0001" };
    expect(taobaoFee(25700, 300)).toBe(771);
    const { id } = await createPurchase(db, body, actor, now, { managedImport: true });
    const fees = () => db.select().from(costExpenses).where(eq(costExpenses.kind, "comisiones_compra"));
    expect(await fees()).toMatchObject([{ currency: "RMB", amountOriginalMinor: 771, amountMinor: 154_200, certainty: "estimado", allocation: "valor" }]);
    expect(savedTaobaoRate((await fees())[0].description)).toBe("3");
    // replay de la misma clave: no crea otra compra ni otra comisión
    expect(await createPurchase(db, body, actor, now, { managedImport: true })).toEqual({ id, replayed: true });
    const options = { managedImport: true, editId: id };
    await createPurchase(db, { ...body, items: [{ ...base.items[0], quantity: 3 }, base.items[1]], taobaoBps: 250, feeConfirmed: true }, actor, now, options);
    await createPurchase(db, { ...body, items: [{ ...base.items[0], quantity: 3 }, base.items[1]], taobaoBps: 250, feeConfirmed: true }, actor, now, options);
    expect(await fees()).toMatchObject([{ amountOriginalMinor: 854, certainty: "definitivo", description: "Taobao · 2.5%" }]);
    // desactivarla la quita
    await createPurchase(db, { ...body, taobaoBps: null }, actor, now, options);
    expect(await fees()).toEqual([]);
  });

  it("no convive con el total real en USD ni con un cargo de plataforma ya leído de la captura", async () => {
    const db = await openTestDb();
    const now = Date.now();
    const body = { ...base, purchasedAt: now, taobaoBps: 300, idempotencyKey: "compra-fotos-taobao-0002" };
    await expect(createPurchase(db, { ...body, paidUsdMinor: 4000 }, actor, now, { managedImport: true })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(createPurchase(db, { ...body, expenses: [{ kind: "otros", currency: "RMB", amountMinor: 500, allocation: "valor", description: "Comisión de la plataforma (incluida en la captura) · pedido …4567" }] }, actor, now, { managedImport: true }))
      .rejects.toMatchObject({ code: "invalid_input" });
    // con el total real pagado en USD: la comisión es la diferencia real, una sola fila
    const { id } = await createPurchase(db, { ...body, taobaoBps: null, paidUsdMinor: 4000 }, actor, now, { managedImport: true });
    const rows = await db.select().from(costExpenses).where(eq(costExpenses.purchaseId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "comisiones_compra", description: "Diferencia entre mercadería y total pagado", certainty: "definitivo" });
  });

  it("entra en el costo por unidad al cerrar (solo si es definitiva) y aparece una vez en Contabilidad como comisión", async () => {
    const db = await openTestDb();
    const now = Date.now();
    const body = { ...base, ownStock: true, purchasedAt: now, taobaoBps: 300, idempotencyKey: "compra-fotos-taobao-0003",
      expenses: [{ kind: "envio", currency: "ARS", amountMinor: 0, allocation: "unidades" }, { kind: "impuestos", currency: "ARS", amountMinor: 0, allocation: "unidades" }] };
    const { id } = await createPurchase(db, body, actor, now, { managedImport: true });
    const fees = async () => (await spendingReport(db, {})).purchase.find((c) => c.key === "fees")?.total ?? 0;
    const estimated = async () => (await spendingReport(db, {})).estimated.find((c) => c.key === "fees")?.total ?? 0;
    expect(await fees()).toBe(0);
    expect(await estimated()).toBe(154_200);
    await expect(confirmPurchase(db, id, actor, now)).rejects.toMatchObject({ code: "order_rule" });
    await createPurchase(db, { ...body, feeConfirmed: true }, actor, now, { managedImport: true, editId: id });
    await confirmPurchase(db, id, actor, now);
    await confirmPurchase(db, id, actor, now); // idempotente
    expect(await fees()).toBe(154_200);
    expect(await estimated()).toBe(0);
    const items = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id)).orderBy(costPurchaseItems.id);
    // mercadería ¥169 y ¥88 → $33.800 y $17.600 (en centavos de ARS); comisión 154.200 repartida por valor
    expect(items.map((i) => i.allocatedExpensesMinor)).toEqual([101_400, 52_800]);
    expect(items.reduce((n, i) => n + i.allocatedExpensesMinor!, 0)).toBe(154_200);
    expect(items[0].finalUnitCostMinor).toBe(Math.round((3_380_000 + 101_400) / 2));
  });

  it("separar por pedido: una compra por pedido con su clave; reintentar no duplica", async () => {
    const db = await openTestDb();
    const now = Date.now();
    const key = "compra-fotos-separar-00001";
    const p1 = { ...base, items: [base.items[0]], purchasedAt: now, reference: "4012345678901234567", taobaoBps: 300, idempotencyKey: `${key}-p1` };
    const p2 = { ...base, items: [base.items[1]], purchasedAt: now, reference: "4012345678901239999", taobaoBps: 300, idempotencyKey: `${key}-p2` };
    const a = await createPurchase(db, p1, actor, now, { managedImport: true });
    const b = await createPurchase(db, p2, actor, now, { managedImport: true });
    expect(a.id).not.toBe(b.id);
    expect((await createPurchase(db, p1, actor, now, { managedImport: true })).replayed).toBe(true);
    expect(await db.select().from(costExpenses)).toHaveLength(2);
  });
});
