import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StorySvg } from "@/components/marketing/story-svg";
import { CampaignInputSchema } from "@/features/marketing/campanas";
import { applyOffer, offerLabel, parseOfferPrice } from "@/features/marketing/ofertas";
import { BRAND_PALETTE } from "@/features/marketing/paleta";
import { storiesForOffers } from "@/features/marketing/plan";
import { arsFromUsd } from "@/features/marketing/precios";
import type { CampaignSettings, StoryItem, StoryOverrides, TemplateId } from "@/features/marketing/tipos";

const RATE = 17_050_000;
const item = (n = 1, extra: Partial<StoryItem> = {}): StoryItem => ({
  key: `producto:p${n}`, source: "producto", id: `p${n}`, title: `Caja ${n}`, characterName: null, cardNumber: null, setName: null, setCode: null, rarity: null, language: "Japonés", franchise: "pokemon",
  gradeLabel: null, grader: null, grade: null, kindLabel: "Caja", status: "disponible", priceUsdMinor: 13_000, priceArsMinor: arsFromUsd(13_000, RATE), imageSrc: "/x.webp", imageIsSupplierReference: false,
  imageAuthorized: true, createdAt: n, href: null, ...extra,
});
const settings: CampaignSettings = { priceMode: "usd", order: "personalizado", noRepeat: true, featuredKeys: [], instagram: "", web: "vasconcelo.shop" };
const render = (template: TemplateId, items: StoryItem[], overrides: StoryOverrides = {}, extra: Partial<CampaignSettings> = {}) =>
  renderToStaticMarkup(createElement(StorySvg, { design: { uid: "u", template, itemKeys: items.map((i) => i.key), overrides }, items, photos: {}, settings: { ...settings, ...extra }, palette: BRAND_PALETTE, fonts: { anton: "/a", figtree: "/f" }, idPrefix: "t" }));

describe("ofertas en las historias", () => {
  it("porcentaje: baja el precio en las dos monedas y conserva el del catálogo como anterior", () => {
    const base = item(), o = applyOffer(base, { mode: "pct", value: 15 }, RATE);
    expect(o).toMatchObject({ priceUsdMinor: 11_000, priceArsMinor: arsFromUsd(11_000, RATE), previousPriceUsdMinor: 13_000, previousPriceArsMinor: base.priceArsMinor, offerPct: 15 });
    expect(base.priceUsdMinor).toBe(13_000);
  });
  it("lo barato conserva los centavos", () => {
    expect(applyOffer(item(1, { priceUsdMinor: 350, priceArsMinor: null }), { mode: "pct", value: 10 }, RATE).priceUsdMinor).toBe(315);
  });
  it("precio final: el % anunciado nunca supera el descuento real", () => {
    expect(applyOffer(item(), { mode: "usd", value: 11_000 }, RATE)).toMatchObject({ priceUsdMinor: 11_000, offerPct: 15 }); // 15,38 %
    expect(applyOffer(item(1, { priceUsdMinor: null, priceArsMinor: 350_000 }), { mode: "ars", value: 300_000 }, RATE)).toMatchObject({ priceUsdMinor: null, priceArsMinor: 300_000, offerPct: 14 });
  });
  it("no aplica ofertas que no bajan el precio, imposibles o sin precio de catálogo", () => {
    const base = item();
    for (const o of [{ mode: "usd", value: 13_000 }, { mode: "usd", value: 20_000 }, { mode: "pct", value: 95 }, { mode: "pct", value: 0 }] as const) expect(applyOffer(base, o, RATE)).toBe(base);
    expect(applyOffer(item(1, { priceUsdMinor: null, priceArsMinor: null }), { mode: "pct", value: 10 }, RATE).offerPct).toBeUndefined();
  });
  it("lee importes escritos con punto de miles o coma decimal", () => {
    expect(parseOfferPrice("45.000")).toBe(4_500_000);
    expect(parseOfferPrice("110,50")).toBe(11_050);
    expect(parseOfferPrice("110.5")).toBe(11_050);
    expect(parseOfferPrice("abc")).toBeNull();
  });
  it("muestra los dos precios en las plantillas de producto, catálogos y listas; el cartel es automático", () => {
    const o = applyOffer(item(), { mode: "pct", value: 15 }, RATE);
    for (const t of ["oferta", "premium", "personaje", "catalogo", "grilla", "grupos"] as const) {
      const html = render(t, [o]);
      expect(html, t).toContain(">US$130<");
      expect(html, t).toContain(">US$110<");
      expect(html, t).toContain(["oferta", "premium", "personaje"].includes(t) ? "data-cartel" : ">-15%<");
    }
    expect(render("oferta", [o], {}, { offerUntil: "2026-12-31" })).toContain("OFERTA HASTA EL 31/12");
    expect(offerLabel(null)).toBe("OFERTA");
  });
  it("cartel a mano en cualquier historia; se puede sacar; sin oferta no aparece solo", () => {
    expect(render("premium", [item()])).not.toContain("data-cartel");
    expect(render("premium", [item()], { sign: "2 x 1", signShape: "cinta" })).toContain('data-cartel="cinta"');
    expect(render("catalogo", [item()], { sign: "solo por hoy" })).toContain("data-cartel");
    expect(render("oferta", [applyOffer(item(), { mode: "pct", value: 15 }, RATE)], { sign: "" })).not.toContain("data-cartel");
  });
  it("con un precio escrito a mano no inventa un precio anterior ni un porcentaje", () => {
    const html = render("oferta", [applyOffer(item(), { mode: "pct", value: 15 }, RATE)], { priceText: "US$99" });
    expect(html).toContain(">US$99<");
    expect(html).not.toContain(">US$130<");
    expect(html).not.toContain("data-cartel");
  });
  it("arma catálogo y una historia por producto solo con los que están en oferta", () => {
    const all = [1, 2, 3, 4].map((n) => (n === 4 ? item(n) : applyOffer(item(n), { mode: "pct", value: 10 }, RATE)));
    expect(storiesForOffers(all).map((s) => [s.template, s.itemKeys.length])).toEqual([["catalogo", 3], ["oferta", 1], ["oferta", 1], ["oferta", 1]]);
    expect(storiesForOffers([item()])).toEqual([]);
  });
  it("el borrador guarda ofertas y carteles, y rechaza valores fuera de rango", () => {
    const input = (offers: unknown) => ({ name: "Ofertas", template: "campana", items: [{ source: "producto", id: "p1" }], stories: [{ uid: "u", template: "oferta", itemKeys: ["producto:p1"], overrides: { sign: "OFERTA", signColor: "lima", signX: -300 } }], settings: { ...settings, offers, offerUntil: "2026-12-31" }, fx: { rate10k: RATE, asOf: 1 }, prices: {} });
    expect(CampaignInputSchema.safeParse(input({ "producto:p1": { mode: "pct", value: 15 } })).success).toBe(true);
    expect(CampaignInputSchema.safeParse(input({ "producto:p1": { mode: "pct", value: 100 } })).success).toBe(false);
  });
});
