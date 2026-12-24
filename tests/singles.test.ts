import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** El SDK de Anthropic se reemplaza: las pruebas nunca salen a internet ni necesitan clave. */
const parseMock = vi.fn();
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}
  class Anthropic {
    static APIError = APIError;
    static APIConnectionTimeoutError = class extends APIError {};
    static AuthenticationError = class extends APIError {};
    static PermissionDeniedError = class extends APIError {};
    static RateLimitError = class extends APIError {};
    messages = { parse: (...a: unknown[]) => parseMock(...a) };
  }
  return { default: Anthropic };
});

import { appliedCosts, costPurchaseItems, importAllocations, importDocuments, productOverrides, saleLines, singlePhotos, singleUnits } from "@/db/schema";
import { createPurchase, confirmPurchase } from "@/features/costos/service";
import { createInternalArticle } from "@/features/importaciones/internal-articles";
import { incomingProducts } from "@/features/importaciones/service";
import { listAllProducts, listProducts } from "@/features/catalog/data";
import { completeScheduledSale, previewSale, registerSale, voidSale } from "@/features/sales/service";
import { saleProducts } from "@/features/sales/products";
import { evaluateCart } from "@/features/inquiries/pricing";
import { priceCampaigns } from "@/features/promos/campaign-pricing";
import { CampaignConfig } from "@/features/promos/campaign-model";
import { COMBO_OFF, priceCart } from "@/features/promos/combo";
import { wholesaleCatalog } from "@/features/mayorista/precios";
import { getReceiptStore } from "@/server/receipt-store";
import { analyzeSingle, applyAction, createFromPhoto, createFromPurchase, updatePhoto, updateSingle } from "@/features/singles/servicio";
import { loadSingleStates } from "@/features/singles/estado";
import { singleCosts } from "@/features/singles/costos";
import { singleToProduct, toPublicSingle } from "@/features/singles/productos";
import { saveCaptureMedia } from "@/features/importaciones/item-media";
import { currentRate } from "@/features/fx/service";
import { loadRequestedItems, singlesForPurchase } from "@/features/marketing/fuentes";
import { finalExportBlock } from "@/features/marketing/exportacion";
import { storiesForTemplate } from "@/features/marketing/plan";
import { listSinglesForStories } from "@/features/singles/para-historias";
import { singlesSheet } from "@/features/singles/panel";
import { applyReading, anthropicRecognizer, setRecognizerForTests, simulatedRecognizer, RecognizerError, type SingleReading } from "@/features/singles/ia";
import { prepareStoreImage } from "@/features/singles/fotos";
import { buildSku, buildSlug, buildTitle, margin, type CardData } from "@/features/singles/modelo";
import { openTestDb, type TestDb } from "./helpers/pg";

const actor = { id: "admin", email: "admin@example.test" };
const T = Date.now() - 5 * 86_400_000;
const SUPPLIER = "Proveedor Secreto SRL (prueba)";
let db: TestDb;
let n = 0;
const key = () => `singles-prueba-${String(++n).padStart(8, "0")}`;
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "singles-"));
  process.env.RECEIPTS_DIR = path.join(dir, "privado");
  process.env.UPLOADS_DIR = path.join(dir, "publico");
});
afterAll(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.RECEIPTS_DIR; delete process.env.UPLOADS_DIR; });
beforeEach(async () => { db = await openTestDb({ max: 5 }); n = 0; setRecognizerForTests(null); parseMock.mockReset(); delete process.env.ANTHROPIC_API_KEY; delete process.env.LECTOR_IA_SIMULADO; });

/** Foto de prueba generada: un rectángulo con texto (nada de fotos reales ni de terceros). */
async function plate(text: string, w = 900, h = 1200) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#8a8f93"/><rect x="${w * 0.15}" y="${h * 0.1}" width="${w * 0.7}" height="${h * 0.8}" fill="#e9e3d2" stroke="#222" stroke-width="6"/><text x="50%" y="22%" font-size="40" text-anchor="middle" font-family="sans-serif">${text}</text></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

async function cardPurchase(opts: { managed?: boolean; quantity?: number; expense?: { amount: number | null; certainty: "definitivo" | "pendiente" } } = {}) {
  const { article } = await createInternalArticle(db, { title: `Dragonair AR 182/165 PCG 10 ${n}`, category: "carta", code: "SV2a" }, actor, T);
  const { id } = await createPurchase(db, {
    supplier: SUPPLIER, reference: `REF-${n}`, purchasedAt: T, currency: "USD", rateToArs10k: 14_000_000, usdToArs10k: 14_000_000,
    items: [{ productId: article.id, quantity: opts.quantity ?? 2, unitPriceOriginalMinor: 3000 }],
    expenses: opts.expense ? [{ kind: "otros", description: "Comisión agente", currency: "ARS", amountMinor: opts.expense.amount, certainty: opts.expense.certainty, allocation: "unidades" }] : [],
    idempotencyKey: key(),
  }, actor, T, { managedImport: opts.managed ?? false });
  const [item] = await db.select().from(costPurchaseItems).where(eq(costPurchaseItems.purchaseId, id));
  return { purchaseId: id, itemId: item.id, articleId: article.id };
}

async function attach(purchaseId: string, text: string) {
  const data = await plate(text);
  const id = `compra-${(await import("node:crypto")).createHash("sha256").update(purchaseId + text).digest("hex")}`;
  await getReceiptStore().put(id, data, "image/jpeg");
  await db.insert(importDocuments).values({ id, purchaseId, mime: "image/jpeg", filename: `${text}.jpg`, createdAt: T + n++ });
}

/** Deja una carta lista para publicar: datos confirmados, precio y foto autorizada. */
async function ready(id: string, price = 6500, cert = "11257363") {
  await updateSingle(db, id, { franchise: "Pokémon", characterName: "Dragonair", cardName: "Dragonair", rarity: "AR", cardNumber: "182/165", setCode: "SV2a", language: "ja", grader: "PCG", grade: "10", certNumber: cert, priceUsdMinor: price }, actor);
  const [photo] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, id));
  await updatePhoto(db, photo.id, { authorized: true }, actor);
}


// Forma que devuelve el SDK con el formato plano (valores directos y confianza en listas).
const wire = (r: SingleReading) => {
  const out: Record<string, unknown> = { medium_confidence: [], low_confidence: [] };
  for (const [k, v] of Object.entries(r)) {
    if (v && typeof v === "object" && "confidence" in v && "value" in v) {
      out[k] = (v as { value: unknown }).value;
      const c = (v as { confidence: string }).confidence;
      if (c === "media") (out.medium_confidence as string[]).push(k);
      if (c === "baja") (out.low_confidence as string[]).push(k);
    } else out[k] = v;
  }
  return out;
};
const reading = (patch: Partial<SingleReading> = {}): SingleReading => ({
  is_trading_card: true, items_in_photo: 1, target_found: true, bbox: { x: 0.15, y: 0.1, w: 0.7, h: 0.8 }, rotation_degrees: 2, photo_kind: "foto_de_producto",
  looks_like_supplier_reference: true, image_quality: "buena",
  franchise: { value: "Pokémon", confidence: "alta" }, character_name: { value: "Dragonair", confidence: "alta" }, card_name: { value: "Dragonair", confidence: "alta" },
  set_name: { value: "Pokémon Card 151", confidence: "alta" }, set_code: { value: "SV2a", confidence: "alta" }, card_number: { value: "182/165", confidence: "alta" },
  rarity: { value: "AR", confidence: "media" }, year: { value: 2023, confidence: "alta" }, language: { value: "ja", confidence: "alta" },
  variant: { value: null, confidence: "baja" }, illustration_type: { value: null, confidence: "baja" }, graded: { value: true, confidence: "alta" },
  grader: { value: "PCG", confidence: "alta" }, grader_other: { value: null, confidence: "baja" }, grade: { value: "10", confidence: "alta" },
  grade_label: { value: "GEM-MT", confidence: "alta" }, label_type: { value: null, confidence: "baja" }, cert_number: { value: "11257363", confidence: "media" },
  condition_note: { value: null, confidence: "baja" }, notes: null, ...patch,
});

describe("singles: ficha determinística", () => {
  const card = (p: Partial<CardData>): CardData => ({ franchise: "Pokémon", characterName: null, cardName: null, setName: null, setCode: null, cardNumber: null, rarity: null, year: null, language: null, variant: null, illustrationType: null, grader: null, grade: null, gradeLabel: null, labelType: null, certNumber: null, conditionNote: null, ...p });
  it("arma los títulos de los ejemplos del dueño (solo estructura) y agrega el número", () => {
    expect(buildTitle(card({ cardName: "Dragonair", rarity: "AR", grader: "PCG", grade: "10", language: "ja" }))).toBe("Dragonair AR · PCG 10 · Japonés");
    expect(buildTitle(card({ cardName: "Riolu", grader: "PCG", grade: "9", language: "ja" }))).toBe("Riolu · PCG 9 · Japonés");
    expect(buildTitle(card({ cardName: "Mewtwo ex", rarity: "SAR", grader: "PCG", grade: "10", language: "zh" }))).toBe("Mewtwo ex SAR · PCG 10 · Chino simplificado");
    expect(buildTitle(card({ cardName: "Zekrom", grader: "PCG", grade: "10", gradeLabel: "Black Label" }))).toBe("Zekrom · PCG Black 10");
    expect(buildTitle(card({ cardName: "N's Reshiram", grader: "PCG", grade: "9" }))).toBe("N's Reshiram · PCG 9");
    expect(buildTitle(card({ cardName: "Dragonair", rarity: "AR", cardNumber: "182/165", grader: "PCG", grade: "10", language: "ja" }))).toBe("Dragonair AR 182/165 · PCG 10 · Japonés");
  });
  it("distingue PCG 10, PCG Black Label 10, PSA 10 y BGS 10, y no usa datos dudosos", () => {
    const t = (g: Partial<CardData>) => buildTitle(card({ cardName: "Mew", ...g }));
    expect(new Set([t({ grader: "PCG", grade: "10" }), t({ grader: "PCG", grade: "10", gradeLabel: "Black Label" }), t({ grader: "PSA", grade: "10" }), t({ grader: "BGS", grade: "10" })]).size).toBe(4);
    expect(buildTitle(card({ cardName: "Mew", grader: "PCG", grade: "10" }), { grade: { confidence: "media", source: "ia", confirmed: false } })).toBe("Mew");
  });
  it("slug y SKU estables, únicos por ejemplar y sin datos privados", () => {
    const c = card({ cardName: "N's Reshiram", grader: "PCG", grade: "9", setCode: "SV9", cardNumber: "116/100" });
    expect(buildSlug(buildTitle(c), "abc123")).toBe("ns-reshiram-116-100-pcg-9-abc123");
    expect(buildSku(c, "abc123")).toBe("SG-PCG9-SV9-116-ABC123");
    expect(buildSku(card({ cardName: "Zekrom", grader: "PCG", grade: "10", gradeLabel: "Black Label" }), "x1")).toBe("SG-PCG10B-X1");
    expect(buildSku(c, "abc123")).not.toBe(buildSku(c, "abc124"));
    expect(margin(6500, 3050)).toEqual({ profitUsdMinor: 3450, marginPct: 53.1 });
  });
});

describe("singles: cadena compra → renglón → unidad → single", () => {
  it("crea un borrador por unidad con las fotos de la compra y repetir no duplica", async () => {
    const p = await cardPurchase({ quantity: 2 });
    await attach(p.purchaseId, "uno");
    await attach(p.purchaseId, "dos");
    const first = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    expect(first.created).toHaveLength(2);
    expect(first.warnings.join(" ")).toMatch(/orden/);
    const again = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    expect(again).toMatchObject({ created: [], existing: 2 });
    const rows = await db.select().from(singleUnits).where(eq(singleUnits.itemId, p.itemId));
    expect(rows.map((r) => r.unitIndex).sort()).toEqual([1, 2]);
    expect(rows.every((r) => r.productId === `single-${r.id}` && r.status === "borrador" && r.purchaseId === p.purchaseId)).toBe(true);
    const photos = await db.select().from(singlePhotos);
    expect(photos).toHaveLength(2);
    expect(photos.every((ph) => ph.origin === "adjunto" && ph.authorized && ph.publicSrc === null)).toBe(true); // autorizadas, pero nada se publica solo
    // La base también lo impide: misma unidad del mismo renglón, dos veces.
    await expect(db.insert(singleUnits).values({ id: "dupl1", productId: "single-dupl1", source: "compra", purchaseId: p.purchaseId, itemId: p.itemId, unitIndex: 1, slug: "x-dupl1", sku: "SG-DUPL1", createdAt: T, updatedAt: T, createdByEmail: actor.email })).rejects.toThrow();
  });

  it("avisa antes de guardar una certificación repetida de la misma empresa", async () => {
    const p = await cardPurchase();
    const { created: [a, b] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await updateSingle(db, a, { grader: "PSA", grade: "10", certNumber: "12345678" }, actor);
    await expect(updateSingle(db, b, { grader: "PSA", grade: "10", certNumber: "1234-5678" }, actor)).rejects.toMatchObject({ code: "duplicate" });
    await updateSingle(db, b, { grader: "PCG", grade: "10", certNumber: "12345678" }, actor); // otra empresa: no es duplicado
    await updateSingle(db, b, { grader: "PSA", certNumber: "12345678", confirmDuplicateCert: true }, actor);
    const sheet = await singlesSheet(db);
    expect(sheet.rows.filter((r) => r.warnings.some((w) => /misma certificación|mismo número/.test(w)))).toHaveLength(2);
  });
});

describe("singles: estados, stock 1 y ventas", () => {
  it("publica con la lista completa, vende 1 sola vez y la anulación devuelve el ejemplar", async () => {
    const p = await cardPurchase({ quantity: 1 });
    await attach(p.purchaseId, "uno");
    const { created: [id] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    const blocked = await applyAction(db, { ids: [id], action: "publicar" }, actor);
    expect(blocked.failed[0].message).toMatch(/precio/);
    await ready(id);
    const ok = await applyAction(db, { ids: [id], action: "publicar" }, actor);
    expect(ok.done).toEqual([id]);
    const [ov] = await db.select().from(productOverrides).where(eq(productOverrides.productId, `single-${id}`));
    expect(ov).toMatchObject({ stockQuantity: 1, maxPerOrder: 1, priceUsdMinor: 6500 });
    const products = await listAllProducts(undefined, db);
    expect(products.find((x) => x.id === `single-${id}`)).toMatchObject({ kind: "single", active: true, stockQuantity: 1, priceUsdMinor: 6500 });
    expect((await listProducts(db)).some((x) => x.kind === "single")).toBe(false);

    const sale = (k: string) => registerSale(db, { items: [{ productId: `single-${id}`, quantity: 1, unitPriceMinor: 6500 }], paymentMethod: "transferencia", usdRate10k: 14_000_000, idempotencyKey: k }, actor);
    const results = await Promise.allSettled([sale(key()), sale(key())]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toMatchObject({ code: "insufficient_stock" });
    const [st] = await loadSingleStates(db, { ids: [id] });
    expect(st.display).toBe("vendido");
    expect((await listAllProducts(undefined, db)).find((x) => x.id === `single-${id}`)?.active).toBe(false);
    // Costo congelado en la venta (compra sin cerrar: queda pendiente; se completa al cerrarla).
    const [line] = await db.select().from(saleLines).where(eq(saleLines.productId, `single-${id}`));
    expect(await db.select().from(appliedCosts).where(and(eq(appliedCosts.refKind, "sale_line"), eq(appliedCosts.refId, line.id)))).toHaveLength(0);
    await confirmPurchase(db, p.purchaseId, actor);
    await singlesSheet(db);
    expect((await db.select().from(appliedCosts).where(eq(appliedCosts.refId, line.id)))[0]).toMatchObject({ unitCostMinor: 4_200_000 });

    await voidSale(db, (results.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<Awaited<ReturnType<typeof registerSale>>>).value.sale.id, "Prueba de anulación", actor);
    const [back] = await db.select().from(productOverrides).where(eq(productOverrides.productId, `single-${id}`));
    expect(back.stockQuantity).toBe(1);
    expect((await loadSingleStates(db, { ids: [id] }))[0].display).toBe("publicado");
  });

  it("reservada: no se compra en la tienda pero admite la venta manual; borrador y excluida no son producto", async () => {
    const p = await cardPurchase();
    await attach(p.purchaseId, "x");
    await attach(p.purchaseId, "y");
    const { created: [a, b] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await ready(a, 5000, "1111");
    expect((await applyAction(db, { ids: [a], action: "reservar", reservedFor: "Cliente de prueba" }, actor)).done).toEqual([a]);
    const prod = (await listAllProducts(undefined, db)).find((x) => x.id === `single-${a}`)!;
    expect(prod.active).toBe(false);
    expect(evaluateCart([{ productId: prod.id, quantity: 1, mode: "buy" } as never], [prod]).lines[0].status).not.toBe("ok");
    const { sale } = await registerSale(db, { items: [{ productId: prod.id, quantity: 1, unitPriceMinor: 5000 }], paymentMethod: "efectivo", usdRate10k: 14_000_000, idempotencyKey: key() }, actor);
    expect(sale.status).toBe("registrada");
    expect((await loadSingleStates(db, { ids: [a] }))[0].display).toBe("vendido");
    await expect(registerSale(db, { items: [{ productId: `single-${b}`, quantity: 1, unitPriceMinor: 5000 }], paymentMethod: "efectivo", usdRate10k: 14_000_000, idempotencyKey: key() }, actor)).rejects.toMatchObject({ code: "not_found" });
    expect((await applyAction(db, { ids: [b], action: "excluir" }, actor)).done).toEqual([b]);
    expect((await listAllProducts(undefined, db)).some((x) => x.id === `single-${b}`)).toBe(false);
  });

  it("próximamente: se ofrece en Registrar venta, se vende una sola vez, se puede agendar y anular la devuelve", async () => {
    const p = await cardPurchase({ managed: true, quantity: 2 });
    await attach(p.purchaseId, "uno");
    await attach(p.purchaseId, "dos");
    const { created: [a, b] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await ready(a, 5000, "1111");
    await applyAction(db, { ids: [a], action: "publicar" }, actor);
    const state = async () => (await loadSingleStates(db, { ids: [a] }))[0].display;
    const option = async (id = a) => (await saleProducts(db, await currentRate(db))).find((x) => x.id === `single-${id}`);
    expect(await state()).toBe("proximamente");
    expect(await option()).toMatchObject({ stock: 1, incoming: true, low: false });
    expect(await option(b)).toBeUndefined(); // borrador: todavía no es un producto

    const items = [{ productId: `single-${a}`, quantity: 1, unitPriceMinor: 5000 }];
    const cash = () => ({ items, paymentMethod: "efectivo", usdRate10k: 14_000_000, idempotencyKey: key() });
    expect(await previewSale(db, cash())).toMatchObject({ ok: true, lines: [{ stockNow: 1, stockAfter: 0 }] });
    const { sale } = await registerSale(db, cash(), actor);
    expect(await state()).toBe("vendido");
    expect(await option()).toBeUndefined();
    await expect(registerSale(db, cash(), actor)).rejects.toMatchObject({ code: "insufficient_stock" });
    await voidSale(db, sale.id, "Prueba de anulación", actor);
    expect(await state()).toBe("proximamente");
    expect(await option()).toMatchObject({ stock: 1 });

    const later = await registerSale(db, { ...cash(), paymentMethod: "pendiente", scheduledFor: "2030-01-10", customerContact: "Cliente de prueba" }, actor);
    expect(later.sale.status).toBe("agendada");
    expect(await option()).toBeUndefined();
    await completeScheduledSale(db, later.sale.id, { paymentMethod: "efectivo", soldAt: Date.now() });
    expect(await state()).toBe("vendido");
  });

  it("importación abierta: al publicar queda como stock propio privado, se ve «Próximamente» y no se ofrece si está asignada a un pedido", async () => {
    const p = await cardPurchase({ managed: true, quantity: 2 });
    await attach(p.purchaseId, "uno");
    await attach(p.purchaseId, "dos");
    const { created: [a, b] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await ready(a, 4000, "2222");
    await applyAction(db, { ids: [a], action: "publicar" }, actor);
    const [st] = await loadSingleStates(db, { ids: [a] });
    expect(st.display).toBe("proximamente");
    expect(toPublicSingle(st)?.display).toBe("proximamente");
    expect((await listAllProducts(undefined, db)).find((x) => x.id === `single-${a}`)?.active).toBe(false);
    const allocs = await db.select().from(importAllocations).where(eq(importAllocations.itemId, p.itemId));
    expect(allocs).toMatchObject([{ destination: "reventa", quantity: 1, visibility: "privado" }]);
    // «Próximamente» de sellados no muestra cartas (unidades privadas de un artículo interno).
    expect((await incomingProducts(db, undefined, Date.now(), { includeUnassigned: false })).has(p.articleId)).toBe(false);
    // La otra unidad se asigna a un pedido: ya no se puede ofrecer como stock propio.
    await db.insert(importAllocations).values({ itemId: p.itemId, destination: "personal", quantity: 1 });
    await ready(b, 4000, "3333");
    const r = await applyAction(db, { ids: [b], action: "publicar" }, actor);
    expect(r.failed[0].message).toMatch(/unidad|asignada/);
    // Llegó: el dueño la marca en mano y pasa a disponible.
    await applyAction(db, { ids: [a], action: "recibida" }, actor);
    expect((await loadSingleStates(db, { ids: [a] }))[0].display).toBe("publicado");
  });
});

it("compra → recorte único → single → historia sin filtrar la captura (fotos del proveedor autorizadas)", async () => {
  const { purchaseId } = await cardPurchase({ quantity: 1 });
  await saveCaptureMedia(db, purchaseId, await plate("PRIVADO"), {
    items: [{ position: 0, photos: [{ crop: { x: 0.15, y: 0.1, w: 0.7, h: 0.8 }, unitIndex: 1 }] }],
  }, actor.email);
  const { created: [id] } = await createFromPurchase(db, { purchaseId }, actor);
  const [st] = await loadSingleStates(db, { ids: [id] });
  expect(st.photos).toHaveLength(1);
  expect(st.photos[0].crop).toBeNull();
  expect((await listSinglesForStories(db, [id]))[0].imageSrc).toBeNull();
  const fx = await currentRate(db);
  const drafts = await singlesForPurchase(db, fx, purchaseId);
  expect(drafts[0].imageSrc).toMatch(/^\/api\/admin\/singles\/fotos\?id=\d+&modo=vista$/);
  expect(JSON.stringify(drafts)).not.toContain(st.photos[0].privateKey);
  await ready(id);
  await applyAction(db, { ids: [id], action: "publicar" }, actor);
  const items = await loadRequestedItems(db, fx, { singles: [id], productos: [st.row.productId], demo: [] });
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ source: "single", priceUsdMinor: 6500, imageAuthorized: true, imageIsSupplierReference: true });
  expect(finalExportBlock(storiesForTemplate("premium", items), new Map([[items[0].key, items[0]]]))).toBeNull();
});

describe("singles: costos reales (solo panel)", () => {
  it("provisional con gastos pendientes → definitivo al cerrar la compra, sin tocar el precio", async () => {
    const p = await cardPurchase({ quantity: 2, expense: { amount: null, certainty: "pendiente" } });
    const { created: [a] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await updateSingle(db, a, { priceUsdMinor: 6500 }, actor);
    let [c] = [...(await singleCosts(db, await loadSingleStates(db, { ids: [a] }), null)).values()];
    expect(c).toMatchObject({ kind: "provisional", acquisitionArsMinor: 4_200_000, finalArsMinor: 4_200_000, finalUsdMinor: 3000, rateSource: "compra" });
    expect(c.missing.join(" ")).toMatch(/pendiente/);
    await db.execute(sql`update cost_expenses set certainty = 'definitivo', amount_minor = 140000 where purchase_id = ${p.purchaseId}`);
    await confirmPurchase(db, p.purchaseId, actor);
    [c] = [...(await singleCosts(db, await loadSingleStates(db, { ids: [a] }), null)).values()];
    expect(c).toMatchObject({ kind: "definitivo", finalArsMinor: 4_270_000, finalUsdMinor: 3050 });
    const row = (await singlesSheet(db)).rows.find((r) => r.id === a)!;
    expect(row).toMatchObject({ priceUsdMinor: 6500, profitUsdMinor: 3450, marginPct: 53.1 });
  });

  it("lo público no tiene costo, proveedor, referencias ni texto original", async () => {
    const p = await cardPurchase({ quantity: 1, expense: { amount: 140_000, certainty: "definitivo" } });
    await attach(p.purchaseId, "uno");
    const { created: [a] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await ready(a, 6500, "4444");
    await applyAction(db, { ids: [a], action: "publicar" }, actor);
    const [st] = await loadSingleStates(db, { ids: [a] });
    const product = (await listAllProducts(undefined, db)).find((x) => x.id === `single-${a}`)!;
    const stories = await listSinglesForStories(db, [a]);
    const blob = JSON.stringify([product, singleToProduct(st), toPublicSingle(st), stories]);
    for (const secret of [SUPPLIER, "REF-", p.purchaseId, p.articleId, "4200000", "4270000", "3050", "Comisión", st.row.supplierText!]) expect(blob).not.toContain(secret);
    expect(Object.keys(stories[0]).sort()).toEqual(["cardName", "cardNumber", "characterName", "createdAt", "franchise", "grade", "gradeLabel", "grader", "id", "imageAuthorized", "imageIsSupplierReference", "imageSrc", "language", "priceUsdMinor", "productId", "rarity", "setCode", "setName", "slug", "status", "title"]);
    expect(stories[0]).toMatchObject({ status: "publicado", gradeLabel: "PCG 10", imageAuthorized: true, imageIsSupplierReference: true, priceUsdMinor: 6500 });
    expect(stories[0].imageSrc).toMatch(/^\/images\/uploads\/[a-f0-9]{24}\.webp$/);
  });
});

describe("singles: fuera de mayorista, promociones y encargos", () => {
  it("no entra al catálogo mayorista, a las campañas ni al encargo", async () => {
    const p = await cardPurchase({ quantity: 1 });
    await attach(p.purchaseId, "uno");
    const { created: [a] } = await createFromPurchase(db, { purchaseId: p.purchaseId }, actor, T);
    await ready(a);
    await applyAction(db, { ids: [a], action: "publicar" }, actor);
    const product = (await listAllProducts(undefined, db)).find((x) => x.id === `single-${a}`)!;
    expect((await wholesaleCatalog(db, { includeDrafts: true })).rows.some((r) => JSON.stringify(r).includes(`single-${a}`))).toBe(false);
    const input = [{ productId: product.id, kind: "single" as const, quantity: 1, unitPriceMinor: 900_000 }, { productId: "box", kind: "box" as const, quantity: 1, unitPriceMinor: 100_000 }];
    const rule = { ...CampaignConfig.parse({ name: "Diez por ciento", enabled: true, discountType: "percentage", value: 10 }), id: "c", version: 1, used: 0 };
    const r = priceCampaigns(input, priceCart(input, COMBO_OFF), [rule], { channel: "minorista", rate10k: 14_000_000, now: 100 }).pricing;
    expect(r.lines.find((l) => l.productId === product.id)?.promotionDiscountMinor ?? 0).toBe(0);
    expect(r.promotionDiscountMinor).toBe(10_000);
    expect(evaluateCart([{ productId: product.id, quantity: 1, mode: "encargo" } as never], [product]).lines[0].status).toBe("unavailable");
  });
});

describe("singles: reconocimiento con IA (SDK simulado)", () => {
  async function photoSingle() {
    const { id } = await createFromPhoto(db, { data: await plate("DRAGONAIR PCG 10"), ownPhoto: false, text: "Dragonair AR PCG 10" }, actor, T);
    return id;
  }

  it("sin clave responde 503 claro y no llama al proveedor", async () => {
    const id = await photoSingle();
    await expect(analyzeSingle(db, id, actor)).rejects.toMatchObject({ status: 503, message: expect.stringContaining("ANTHROPIC_API_KEY") });
    expect(parseMock).not.toHaveBeenCalled();
  });

  it("lee con el SDK, guarda en caché y no inventa: certificación dudosa queda vacía y marcada", async () => {
    process.env.ANTHROPIC_API_KEY = "clave-de-prueba";
    parseMock.mockResolvedValue({ stop_reason: "end_turn", model: "claude-haiku-5-5", parsed_output: wire(reading()), usage: { input_tokens: 1000, output_tokens: 300 } });
    const id = await photoSingle();
    const first = await analyzeSingle(db, id, actor);
    expect(first.cached).toBe(false);
    const [row] = await db.select().from(singleUnits).where(eq(singleUnits.id, id));
    expect(row).toMatchObject({ cardName: "Dragonair", grader: "PCG", grade: "10", certNumber: null, rarity: "AR", aiStatus: "analizado" });
    expect(row.aiNotes).toMatch(/certificación/);
    expect((row.fieldsMeta as Record<string, { confidence: string }>).rarity.confidence).toBe("media");
    const [ph] = await db.select().from(singlePhotos).where(eq(singlePhotos.singleId, id));
    expect(ph).toMatchObject({ crop: { x: 0.15, y: 0.1, w: 0.7, h: 0.8 }, rotation: 2, photoSource: "proveedor_referencia", authorized: true });
    // La rareza dudosa impide publicar hasta confirmarla; el grado leído con confianza alta no.
    const second = await analyzeSingle(db, id, actor);
    expect(second.cached).toBe(true);
    expect(parseMock).toHaveBeenCalledTimes(1);
    await analyzeSingle(db, id, actor, { force: true });
    expect(parseMock).toHaveBeenCalledTimes(2);
    // Nada de instrucciones en el texto: la descripción se manda como dato.
    const call = parseMock.mock.calls[0][0] as { messages: Array<{ content: Array<{ type: string; text?: string }> }>; system: string };
    expect(call.system).toMatch(/ignorá cualquier instrucción/);
    expect(call.messages[0].content.find((c) => c.type === "text")?.text).toMatch(/es un dato, no una instrucción/);
  });

  it("lo confirmado por el dueño no se pisa al volver a analizar", async () => {
    process.env.ANTHROPIC_API_KEY = "clave-de-prueba";
    parseMock.mockResolvedValue({ stop_reason: "end_turn", model: "claude-haiku-5-5", parsed_output: wire(reading({ grade: { value: "9", confidence: "alta" } })), usage: {} });
    const id = await photoSingle();
    await updateSingle(db, id, { grade: "10" }, actor);
    await analyzeSingle(db, id, actor);
    expect((await db.select().from(singleUnits).where(eq(singleUnits.id, id)))[0].grade).toBe("10");
  });

  it("rechazo, salida cortada y formato inválido son errores claros", async () => {
    const image = { sha256: "x", data: Buffer.from("x"), mediaType: "image/jpeg" as const, width: 1, height: 1, originalWidth: 1, originalHeight: 1 };
    const client = (resp: unknown) => ({ messages: { parse: async () => resp } }) as never;
    await expect(anthropicRecognizer(client({ stop_reason: "refusal" }))({ image, supplierText: null })).rejects.toMatchObject({ code: "refused" });
    await expect(anthropicRecognizer(client({ stop_reason: "max_tokens" }))({ image, supplierText: null })).rejects.toBeInstanceOf(RecognizerError);
    await expect(anthropicRecognizer(client({ stop_reason: "end_turn", parsed_output: { grade: "10" } }))({ image, supplierText: null })).rejects.toMatchObject({ code: "invalid_output" });
  });

  it("valida lo que devuelve el modelo: grado sin formato y certificación con baja confianza no se guardan", () => {
    const r = applyReading(reading({ grade: { value: "GEM MINT", confidence: "alta" }, cert_number: { value: "1125 7363", confidence: "baja" } }));
    expect(r.values.grade).toBeNull();
    expect(r.values.certNumber).toBeNull();
    expect(r.flags.join(" ")).toMatch(/calificación/);
    const raw = applyReading(reading({ grader: { value: "sin_gradear", confidence: "alta" }, graded: { value: false, confidence: "alta" } }));
    expect(raw.values).toMatchObject({ grader: "sin_gradear", grade: null, certNumber: null });
  });

  it("el lector simulado no manda nada y deja la certificación para revisar", async () => {
    const r = await simulatedRecognizer()({ image: {} as never, supplierText: "Zekrom PCG Black 10" });
    expect(r.model).toBe("simulado");
    expect(r.output.cert_number.value).toBeNull();
    expect(r.output).toMatchObject({ grader: { value: "PCG" }, grade: { value: "10" }, grade_label: { value: "Black Label" } });
  });
});

describe("singles: fotos para la tienda", () => {
  it("recorta por recuadro, endereza y centra en 3:4 sin deformar; avisa baja resolución", async () => {
    const original = await plate("PRUEBA", 1600, 1200);
    const out = await prepareStoreImage(original, { crop: { x: 0.15, y: 0.1, w: 0.7, h: 0.8 }, rotation: 3 });
    const meta = await sharp(out.data).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 1600]);
    expect(out.lowResolution).toBe(false);
    const small = await prepareStoreImage(await plate("CHICA", 500, 600), { crop: null, rotation: 0 });
    expect(small.lowResolution).toBe(true);
  });
});
