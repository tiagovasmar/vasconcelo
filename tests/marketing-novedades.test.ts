import { describe, expect, it, beforeEach, vi } from "vitest";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); }, redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/server/session", () => ({ getUser: async () => null, userFromRequest: async () => null }));

import { catalog } from "@/content/catalog";
import { productAudit } from "@/db/schema";
import { saveProductChange } from "@/features/catalog/overrides";
import type { EffectiveRate } from "@/features/fx/convert";
import { loadNews, parseNewsDays } from "@/features/marketing/novedades";
import { NEWS_THEME, planCampaign } from "@/features/marketing/plan";
import { STORY_ITEM_KEYS } from "@/features/marketing/privacidad";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Historias rápidas: la selección sale del historial real del panel (con una base descartable y datos ficticios). */
const actor = { id: "u1", email: "dueno@example.test" };
const FX: EffectiveRate = { status: "manual", mode: "manual", rate10k: 14_000_000, asOf: 1, providerUpdatedAt: null, source: "prueba", warn: false };
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 17, 12);
let db: TestDb;
beforeEach(async () => { db = await openTestDb({ max: 4 }); });

/** Un producto en dólares, publicado y no retirado del catálogo real (solo se lee). */
const usdProduct = () => catalog.products.find((p) => p.active && !p.retired && !p.addonOnly && p.kind === "box" && (p.priceBase ?? "usd") === "usd")!;

describe("historias rápidas", () => {
  it("cambios de precio: toma el precio de antes del período, pone primero las bajas y no inventa historial", async () => {
    const p = usdProduct();
    const r1 = await saveProductChange(db, catalog.products, p.id, { expectedVersion: 0, priceUsdMinor: 9000 }, actor, NOW - 40 * DAY);
    const r2 = await saveProductChange(db, catalog.products, p.id, { expectedVersion: r1.version, priceUsdMinor: 8000 }, actor, NOW - 5 * DAY);
    await saveProductChange(db, catalog.products, p.id, { expectedVersion: r2.version, priceUsdMinor: 7500 }, actor, NOW - 2 * DAY);
    expect((await loadNews(db, FX, "precios", 15, NOW - 6 * DAY)).items).toEqual([]);
    const news = await loadNews(db, FX, "precios", 15, NOW);
    const item = news.items.find((i) => i.id === p.id)!;
    expect(item).toMatchObject({ priceUsdMinor: 7500, previousPriceUsdMinor: 9000 });
    expect(item.previousPriceArsMinor).toBeGreaterThan(item.priceArsMinor!);
    // Solo claves públicas (nada de costos ni proveedor).
    for (const k of Object.keys(item)) expect(STORY_ITEM_KEYS as readonly string[]).toContain(k);
    // Con un período que no incluye ningún cambio (el último día), no aparece.
    expect((await loadNews(db, FX, "precios", 1, NOW)).items.find((i) => i.id === p.id)).toBeUndefined();

    const plan = planCampaign(news.items, { order: "personalizado", noRepeat: true, theme: "precios" });
    expect(plan.filter((s) => s.template === "precio").map((s) => s.itemKeys[0])).toContain(item.key);
    expect(plan.at(-1)!.template).toBe("cierre");
  });

  it("nuevos en stock: solo lo que pasó de 0 a positivo en el período y sigue con stock", async () => {
    const p = usdProduct();
    const r = await saveProductChange(db, catalog.products, p.id, { expectedVersion: 0, stock: 0 }, actor, NOW - 20 * DAY);
    await saveProductChange(db, catalog.products, p.id, { expectedVersion: r.version, stock: 4 }, actor, NOW - 3 * DAY);
    const news = await loadNews(db, FX, "stock", 15, NOW);
    expect(news.items.map((i) => i.id)).toContain(p.id);
    expect(news.items.find((i) => i.id === p.id)!.status).toBe("disponible");
    const plan = planCampaign(news.items, { order: "personalizado", noRepeat: true, theme: "stock" });
    const solo = plan.find((s) => s.template === "premium" || s.template === "personaje");
    expect(solo?.overrides).toMatchObject(NEWS_THEME.stock.single);
    // Una suba de stock que ya tenía stock no es «nuevo en stock».
    await db.delete(productAudit);
    expect((await loadNews(db, FX, "stock", 15, NOW)).items).toEqual([]);
  });

  it("sin novedades devuelve una nota clara y el período se limita a valores conocidos", async () => {
    const empty = await loadNews(db, FX, "precios", 15, NOW);
    expect(empty.items).toEqual([]);
    expect(empty.note).toMatch(/No cambió el precio/);
    expect((await loadNews(db, FX, "proximos", 15, NOW)).note).toMatch(/en camino/);
    expect(parseNewsDays("30")).toBe(30);
    expect(parseNewsDays("999")).toBe(15);
  });
});
