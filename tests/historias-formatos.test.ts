import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { frameFor, StorySvg, type PhotoInfo } from "@/components/marketing/story-svg";
import { adminSettings } from "@/db/schema";
import { saveCampaign } from "@/features/marketing/campanas";
import { photoFingerprint } from "@/features/marketing/huella";
import { BRAND_PALETTE } from "@/features/marketing/paleta";
import { FORMATS, splitForTemplate, TEMPLATES } from "@/features/marketing/plantillas";
import { arsFromUsd, snapshotOf } from "@/features/marketing/precios";
import { getStoryCrops, saveStoryCrop, STORY_CROPS_KEY } from "@/features/marketing/recortes";
import type { CampaignSettings, StoryDesign, StoryFormat, StoryItem, StoryOverrides, TemplateId } from "@/features/marketing/tipos";
import { openTestDb, type TestDb } from "./helpers/pg";

/** Editor de historias: formatos (historia, publicación, cuadrado), grilla 3×3, lista para grupos, ocultar textos, tamaños y recortes guardados. */

const RATE = 16_700_000;
function item(n: number, extra: Partial<StoryItem> = {}): StoryItem {
  const usd = 1000 + n * 500;
  return {
    key: `single:s${n}`, source: "single", id: `s${n}`, title: `Carta ${n}`, characterName: `Carta${n}`, cardNumber: null, setName: "Set", setCode: null, rarity: "AR",
    language: "Japonés", franchise: "pokemon", gradeLabel: "PCG 10", grader: "PCG", grade: "10", kindLabel: "Carta gradeada", status: "disponible",
    priceUsdMinor: usd, priceArsMinor: arsFromUsd(usd, RATE), imageSrc: "/images/uploads/x.webp", imageIsSupplierReference: false, imageAuthorized: true, createdAt: n * 1000, href: null, ...extra,
  };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => item(i + 1));
const photos = (items: StoryItem[]): Record<string, PhotoInfo> => Object.fromEntries(items.map((i) => [i.key, { src: `data:image/png;base64,${i.id}`, width: 600, height: 1000, mode: "recortada" as const }]));
const settings = (format?: StoryFormat): CampaignSettings => ({ priceMode: "usd", order: "personalizado", noRepeat: true, featuredKeys: [], instagram: "vasconcelo", web: "vasconcelo.shop", format });

function render(template: TemplateId, items: StoryItem[], format?: StoryFormat, overrides: StoryOverrides = {}) {
  const design: StoryDesign = { uid: "u1", template, itemKeys: items.map((i) => i.key), overrides };
  return renderToStaticMarkup(createElement(StorySvg, { design, items, photos: photos(items), settings: settings(format), palette: BRAND_PALETTE, fonts: { anton: "/a.woff2", figtree: "/f.woff2" }, idPrefix: "t" }));
}
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;

describe("formatos y plantillas", () => {
  it("tres formatos de 1080 de ancho; cada plantilla se dibuja en el alto del formato", () => {
    expect(FORMATS).toMatchObject({ historia: { w: 1080, h: 1920 }, publicacion: { w: 1080, h: 1350 }, cuadrado: { w: 1080, h: 1080 } });
    for (const t of TEMPLATES) for (const f of ["historia", "publicacion", "cuadrado"] as const) {
      const html = render(t.id, many(Math.max(t.min, Math.min(t.max, 4))), f);
      expect(html).toContain(`viewBox="0 0 1080 ${FORMATS[f].h}"`);
    }
    // Sin formato guardado (campañas viejas) = historia.
    expect(render("premium", many(1))).toContain('viewBox="0 0 1080 1920"');
  });
  it("las grillas se componen en el alto real; el resto entra a escala dentro del lienzo", () => {
    expect(frameFor("catalogo", "cuadrado")).toEqual({ h: 1080, s: 1, tx: 0, ty: 0 });
    expect(frameFor("premium", "historia")).toEqual({ h: 1920, s: 1, tx: 0, ty: 0 });
    for (const f of ["publicacion", "cuadrado"] as const) {
      const fr = frameFor("premium", f);
      expect(fr.s).toBeLessThan(1);
      expect(fr.ty + 236 * fr.s).toBeGreaterThanOrEqual(0); // la zona útil de la historia empieza dentro del lienzo
      expect(fr.ty + 1636 * fr.s).toBeLessThanOrEqual(fr.h); // y termina dentro
      expect(fr.tx * 2 + 1080 * fr.s).toBeCloseTo(1080); // centrada
    }
  });
  it("grilla 3×3 y lista para grupos: hasta 9 por imagen, la última se adapta", () => {
    expect(splitForTemplate("grilla", many(20)).map((g) => g.length)).toEqual([9, 9, 2]);
    expect(splitForTemplate("grupos", many(9)).map((g) => g.length)).toEqual([9]);
    const grid = render("grilla", many(9), "cuadrado");
    for (let n = 1; n <= 9; n++) expect(grid).toContain(`>CARTA${n}<`);
    expect(count(grid, /<image /g)).toBe(9);
    const groups = render("grupos", many(6), "cuadrado");
    expect(count(groups, /<image /g)).toBe(6);
    expect(groups).toContain("US$15"); // precio de la primera ficha
    expect(groups).not.toContain(">PRECIOS<"); // sin título por defecto
  });
  it("cada texto se puede ocultar sin trucos (título, subtítulo, etiqueta, llamado a la acción, nombre, logo)", () => {
    const base = render("catalogo", many(4), "historia", { subtitle: "Diciembre" });
    expect(base).toContain(">SINGLES DISPONIBLES<");
    expect(base).toContain(">Diciembre<");
    expect(base).toContain("Comprá directamente en vasconcelo.shop");
    expect(base).toContain(">CARTA1<");
    const hidden = render("catalogo", many(4), "historia", { subtitle: "Diciembre", showTitle: false, showSubtitle: false, showCta: false, showName: false, showLogo: false });
    for (const text of [">SINGLES DISPONIBLES<", ">Diciembre<", "Comprá directamente", ">CARTA1<", ">Vasconcelo<"]) expect(hidden).not.toContain(text);
    const premium = render("premium", many(1), "historia", { showTitle: false, showEyebrow: false });
    expect(premium).not.toContain(">CARTA1<");
    expect(premium).not.toContain("NUEVO INGRESO");
    const nuevos = render("nuevos", many(3), "historia", { showCta: false, showSubtitle: false });
    expect(nuevos).not.toContain("PRÓXIMAS HISTORIAS");
    expect(nuevos).not.toContain("Cartas Pokémon gradeadas");
  });
  it("sin título las cartas ganan lugar; tamaño de cartas, nombre y precio son ajustables", () => {
    const height = (html: string) => Math.max(...[...html.matchAll(/<image href="data:image\/png;base64,s1"[^>]*height="([\d.]+)"/g)].map((m) => Number(m[1])));
    const withTitle = height(render("catalogo", many(4), "publicacion"));
    const bare = height(render("catalogo", many(4), "publicacion", { showTitle: false, showLogo: false, showCta: false }));
    expect(bare).toBeGreaterThan(withTitle);
    expect(height(render("catalogo", many(4), "publicacion", { cardScale: 1.3 }))).toBeGreaterThan(withTitle);
    const size = (html: string, re: RegExp) => Number(html.match(re)?.[1]);
    const nameRe = /font-size="([\d.]+)"[^>]*>CARTA1</;
    expect(size(render("grilla", many(9), "historia", { nameScale: 1.5 }), nameRe)).toBeGreaterThan(size(render("grilla", many(9), "historia"), nameRe));
    const priceRe = /font-size="([\d.]+)" fill="#D8F661">US\$15/;
    expect(size(render("grilla", many(9), "historia", { priceScale: 1.5 }), priceRe)).toBeGreaterThan(size(render("grilla", many(9), "historia"), priceRe));
  });
});

let db: TestDb;
beforeEach(async () => { db = await openTestDb(); });
afterEach(async () => { await db.$client.end({ timeout: 2 }).catch(() => undefined); });

describe("campañas con formato y recortes guardados", () => {
  it("la campaña guarda el formato, los nuevos ajustes y hasta 9 cartas por historia", async () => {
    const items = many(9);
    const c = await saveCampaign(db, {
      name: "Grilla", template: "grilla", items: items.map((i) => ({ source: i.source, id: i.id })),
      stories: [{ uid: "g1", template: "grilla", itemKeys: items.map((i) => i.key), overrides: { showTitle: false, showCta: false, showName: true, showSubtitle: false, showEyebrow: false, titleScale: 1.2, nameScale: 1.4, priceScale: 1.6, cardScale: 1.3 } }],
      settings: { ...settings("cuadrado") }, fx: { rate10k: RATE, asOf: 1 }, prices: snapshotOf(items),
    }, { email: "dueno@example.com" });
    expect(c.settings.format).toBe("cuadrado");
    expect(c.stories[0].overrides).toMatchObject({ showTitle: false, nameScale: 1.4 });
    await expect(saveCampaign(db, { name: "x", template: "premium", items: [{ source: "single", id: "s1" }], stories: [{ uid: "a", template: "premium", itemKeys: ["single:s1"], overrides: {} }], settings: { ...settings(), format: "panoramico" }, fx: { rate10k: null, asOf: null }, prices: {} }, { email: "d" })).rejects.toThrow();
  });
  it("guarda el recorte por producto con la huella de la foto, lo reemplaza y lo borra; nunca guarda imágenes", async () => {
    const actor = { email: "dueno@example.com" };
    const photo = photoFingerprint("/images/uploads/x.webp");
    expect(photo).toBe(photoFingerprint("/images/uploads/x.webp"));
    expect(photo).not.toBe(photoFingerprint("/images/uploads/y.webp"));
    expect(await getStoryCrops(db)).toEqual({});
    const saved = await saveStoryCrop(db, { key: "single:s1", photo, crop: { x: 0.1, y: 0.123456, w: 0.5, h: 0.7 }, rotation: 270 }, actor, 1000);
    expect(saved).toEqual({ photo, crop: { x: 0.1, y: 0.1235, w: 0.5, h: 0.7 }, rotation: -90, at: 1000 });
    await saveStoryCrop(db, { key: "producto:caja-1", photo, crop: null, rotation: 90 }, actor, 1001);
    expect(Object.keys(await getStoryCrops(db)).sort()).toEqual(["producto:caja-1", "single:s1"]);
    await saveStoryCrop(db, { key: "single:s1", photo, crop: { x: 0, y: 0, w: 1, h: 0.5 }, rotation: 0 }, actor, 1002);
    expect((await getStoryCrops(db))["single:s1"]).toMatchObject({ crop: { h: 0.5 }, rotation: 0 });
    expect(await saveStoryCrop(db, { key: "single:s1", remove: true }, actor)).toBeNull();
    expect(await saveStoryCrop(db, { key: "producto:caja-1", photo, crop: null, rotation: 0 }, actor)).toBeNull(); // sin recorte ni giro = se borra
    expect(await getStoryCrops(db)).toEqual({});
    const [row] = await db.select().from(adminSettings);
    expect(row.key).toBe(STORY_CROPS_KEY);
    expect(row.value).not.toMatch(/data:|base64|\.webp/);
  });
  it("rechaza recortes fuera de la foto, claves raras y datos de más", async () => {
    const actor = { email: "d" };
    const photo = photoFingerprint("a");
    await expect(saveStoryCrop(db, { key: "single:s1", photo, crop: { x: 0.8, y: 0, w: 0.5, h: 1 }, rotation: 0 }, actor)).rejects.toThrow();
    await expect(saveStoryCrop(db, { key: "otro:s1", photo, crop: null, rotation: 90 }, actor)).rejects.toThrow();
    await expect(saveStoryCrop(db, { key: "single:s1", photo, crop: null, rotation: 90, src: "data:image/png;base64,xx" }, actor)).rejects.toThrow();
    await expect(saveStoryCrop(db, { key: "single:s1", photo: "../x", crop: null, rotation: 90 }, actor)).rejects.toThrow();
  });
});
