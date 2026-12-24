"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { demoSingles } from "@/features/marketing/demo";
import { applyOffer } from "@/features/marketing/ofertas";
import { resolvePalette, type Dominant } from "@/features/marketing/paleta";
import { TEMPLATES } from "@/features/marketing/plantillas";
import { storyItemFromSingle } from "@/features/marketing/privacidad";
import type { CampaignSettings, StoryDesign, StoryItem, TemplateId } from "@/features/marketing/tipos";
import { FONT_URLS, loadStoryFonts, measureText } from "./export";
import { preparePhoto, type PreparedPhoto } from "./foto";
import { StorySvg } from "./story-svg";

/** Galería de plantillas con datos de EJEMPLO (placas dibujadas con la palabra DEMO y precios ficticios, a 1.400 pesos por dólar solo para ilustrar). */
const EXAMPLE_RATE10K = 14_000_000;
const SETTINGS: CampaignSettings = { priceMode: "ambas", order: "personalizado", noRepeat: true, featuredKeys: [], instagram: "", web: "vasconcelo.shop" };

function exampleFor(t: TemplateId, items: StoryItem[]): StoryDesign {
  const k = (n: number) => items.slice(0, n).map((i) => i.key);
  const keys: Record<TemplateId, string[]> = { premium: k(1), personaje: [items[0].key], catalogo: k(4), nuevos: k(5), accesible: [items[5].key, items[1].key, items[2].key], estado: [items[6].key], encuesta: [items[0].key, items[3].key], adivina: [items[2].key], revela: [items[2].key], traigamos: k(4), elegi: [items[1].key, items[2].key, items[5].key], cierre: k(3), precio: [items[1].key], oferta: [items[1].key], grilla: k(9), grupos: k(6) };
  return { uid: `ej-${t}`, template: t, itemKeys: keys[t], overrides: t === "estado" ? { stamp: "vendido" } : {} };
}

/** En el ejemplo de «Cambio de precio» la segunda carta figura con un precio anterior más alto (dato ficticio de la demo). */
function withPreviousPrice(items: StoryItem[]): StoryItem[] {
  return items.map((i, n) => (n === 1 && i.priceUsdMinor ? { ...i, previousPriceUsdMinor: Math.round(i.priceUsdMinor * 1.25 / 100) * 100, previousPriceArsMinor: i.priceArsMinor ? Math.round(i.priceArsMinor * 1.25 / 10000) * 10000 : null } : i));
}

export function TemplateGallery() {
  const items = useMemo(() => demoSingles(Date.UTC(2026, 11, 1)).map((s) => storyItemFromSingle(s, EXAMPLE_RATE10K)).filter((i): i is StoryItem => Boolean(i)).map((i) => ({ ...i, key: `demo:${i.id}`, source: "demo" as const, imageAuthorized: true })), []);
  const shown = useMemo(() => withPreviousPrice(items), [items]);
  const [fontsOk, setFontsOk] = useState(false);
  const [photos, setPhotos] = useState<Record<string, PreparedPhoto>>({});
  useEffect(() => { loadStoryFonts().catch(() => undefined).finally(() => setFontsOk(true)); }, []);
  useEffect(() => {
    let alive = true;
    Promise.all(items.map(async (i) => [i.key, await preparePhoto(i.imageSrc!)] as const)).then((all) => { if (alive) setPhotos(Object.fromEntries(all)); }).catch(() => undefined);
    return () => { alive = false; };
  }, [items]);
  const map = new Map(shown.map((i) => [i.key, i]));
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" data-testid="galeria-plantillas">
      {TEMPLATES.map((t) => {
        const d = exampleFor(t.id, items);
        const first = map.get(d.itemKeys[0] ?? "");
        const palette = resolvePalette({ mode: t.id === "personaje" ? "auto" : "marca", dominant: first ? (photos[first.key]?.dominant as Dominant | null) : null, character: first?.characterName });
        return (
          <li key={t.id} className="rounded-xl border border-ink/15 bg-white p-2">
            <div className="overflow-hidden rounded-lg bg-ink" style={{ aspectRatio: "9 / 16" }}>
              {fontsOk && <StorySvg design={d} items={d.itemKeys.map((k) => (t.id === "oferta" ? applyOffer(items.find((i) => i.key === k)!, { mode: "pct", value: 15 }, EXAMPLE_RATE10K) : map.get(k)!)).filter(Boolean)} photos={photos} settings={SETTINGS} palette={palette} fonts={FONT_URLS} measure={measureText} guides idPrefix={`g${t.id}`} className="h-full w-full" title={`Ejemplo: ${t.name}`} />}
            </div>
            <h2 className="mt-2 font-semibold">{t.name}</h2>
            <p className="mt-1 text-xs text-ink/70">{t.description}</p>
            <Link href={`/admin/marketing/historias?plantilla=${t.id}`} prefetch={false} className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-emerald underline underline-offset-4">Usar esta plantilla</Link>
          </li>
        );
      })}
    </ul>
  );
}
