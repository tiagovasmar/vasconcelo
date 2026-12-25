"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CampaignRecord } from "@/features/marketing/campanas";
import { storyFileNames } from "@/features/marketing/archivos";
import { resolvePalette, type Dominant } from "@/features/marketing/paleta";
import { applyOffer } from "@/features/marketing/ofertas";
import { newStoryUid, planCampaign, sortItems, storiesForOffers, storiesForTemplate } from "@/features/marketing/plan";
import { FORMATS, formatOf, TEMPLATES, templateInfo } from "@/features/marketing/plantillas";
import { photoFingerprint } from "@/features/marketing/huella";
import type { StoryCrops } from "@/features/marketing/recortes";
import { formatArsStory, formatUsdStory, snapshotOf, visualPriceEdits } from "@/features/marketing/precios";
import type { ActiveStoreOffer, CampaignSettings, FxSnapshot, NewsKind, OrderMode, PriceMode, PriceSnapshot, StoryDesign, StoryFormat, StoryItem, StoryOverrides, TemplateId } from "@/features/marketing/tipos";
import { SaveImages, useTouchDevice } from "./save-images";
import { downloadBlob, exportSvgElement, FONT_URLS, loadStoryFonts, measureText, pngSize, zipBlobs } from "./export";
import { fileToDataUrl, preparePhoto, type PreparedPhoto } from "./foto";
import { CropEditor, croppedDataUrl, type CropBox } from "@/components/crop-editor";
import { GroupCollage } from "./group-collage";
import { StoryOffers } from "./story-offers";
import { StorySvg, type PhotoInfo } from "./story-svg";

/**
 * Editor de historias. Escritorio: productos a la izquierda, historia al centro, opciones a la derecha. Celular: la historia primero y los
 * controles en paneles desplegables abajo, con botones grandes para descargar y avanzar. Nada de lo que se cambia acá toca la ficha ni los precios.
 */
type Props = {
  initialItems: StoryItem[];
  candidates: StoryItem[];
  fx: FxSnapshot;
  defaults: { instagram: string; web: string };
  campaign: CampaignRecord | null;
  stale: { fxChanged: boolean; changed: string[] } | null;
  initialTemplate: string | null;
  missing: number;
  lab: boolean;
  /** El recorte con IA está disponible (clave configurada o detector local de la vista previa). */
  cropAi?: boolean;
  /** Historias rápidas cargadas desde la URL (`?novedades=`). */
  news?: { kind: NewsKind; days: number; count: number; note: string | null } | null;
  /** Recortes guardados por producto (se reaplican solos si la foto no cambió). */
  savedCrops?: StoryCrops;
  /** Ofertas que se están cobrando en la tienda. */
  storeOffers?: ActiveStoreOffer[];
};

const NEWS_LINKS: Array<[NewsKind, string]> = [["proximos", "Próximos ingresos"], ["stock", "Nuevos en stock"], ["nuevos", "Nuevos productos"], ["precios", "Cambios de precio"]];

/** Foto usada SOLO en estas historias: reemplazada a mano y/o recortada (`base` = la foto antes de recortar). */
type PhotoOverride = { src: string; base?: string; crop?: CropBox | null; rotation?: number };
type PhotoState = (PreparedPhoto & { error?: undefined }) | { error: string };

const defaultBg = (t: TemplateId) => (t === "personaje" ? "auto" : t === "grupos" ? "manual" : "marca");
const defaultColor = (t: TemplateId) => (t === "grupos" ? "#e8e5db" : "#1f4fa0");
const FORMAT_ORDER: StoryFormat[] = ["historia", "publicacion", "cuadrado"];
const ORDER_LABEL: Record<OrderMode, string> = { "precio-asc": "Precio: menor a mayor", "precio-desc": "Precio: mayor a menor", recientes: "Más recientes", personalizado: "Personalizado", destacados: "Destacados primero" };
const PRICE_LABEL: Record<PriceMode, string> = { usd: "Dólares", ars: "Pesos", ambas: "Dólares y pesos", ninguno: "Sin precio" };
const STATUS_LABEL: Record<StoryItem["status"], string> = { disponible: "En stock", proximamente: "Próximamente", reservado: "Reservado", vendido: "Vendido", agotado: "Agotado", "sin-confirmar": "Sin confirmar", borrador: "Borrador" };
const ACCESIBLE_TITLES = ["EMPEZÁ TU COLECCIÓN", "TU PRIMERA CARTA GRADEADA", "SINGLES PARA TODOS LOS PRESUPUESTOS"];

const btn = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const btnMain = `${btn} bg-emerald text-paper hover:bg-emerald-2`;
const btnGold = `${btn} bg-gold text-ink hover:brightness-105`;
const btnLine = `${btn} border border-ink/25 bg-white hover:border-emerald`;
const field = "mt-1 min-h-10 w-full rounded-md border border-ink/30 bg-white px-2 text-sm";

const SIGNS = ["OFERTA", "SOLO POR HOY", "ÚLTIMAS UNIDADES", "PRECIO ESPECIAL"];
const stampFor = (i: StoryItem | undefined): StoryOverrides["stamp"] => (i?.status === "reservado" ? "reservado" : i?.status === "agotado" ? "agotado" : "vendido");

function itemLine(i: StoryItem) {
  return [i.gradeLabel, i.rarity, i.priceUsdMinor !== null ? formatUsdStory(i.priceUsdMinor) : i.priceArsMinor !== null ? formatArsStory(i.priceArsMinor) : "sin precio"].filter(Boolean).join(" · ");
}

export function StoryEditor(props: Props) {
  const router = useRouter();
  const c = props.campaign;
  const [items, setItems] = useState<StoryItem[]>(props.initialItems);
  const [pool, setPool] = useState<StoryItem[]>(props.candidates);
  const [settings, setSettings] = useState<CampaignSettings>(c?.settings ?? { priceMode: "usd", order: "personalizado", noRepeat: true, featuredKeys: [], instagram: props.defaults.instagram, web: props.defaults.web, theme: props.news?.kind ?? null });
  // Primera vez con productos (desde Singles, Productos, Compras o una venta): la campaña (o la plantilla pedida) se arma sola.
  const [stories, setStories] = useState<StoryDesign[]>(() => {
    if (c) return c.stories;
    if (!props.initialItems.length) return [];
    const t = TEMPLATES.find((x) => x.id === props.initialTemplate)?.id;
    if (t) return storiesForTemplate(t, props.initialItems).map((d) => (t === "estado" ? { ...d, overrides: { ...d.overrides, stamp: stampFor(props.initialItems.find((i) => i.key === d.itemKeys[0])) } } : d));
    return planCampaign(props.initialItems, { order: "personalizado", noRepeat: true, theme: props.news?.kind ?? null });
  });
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fx, setFx] = useState<FxSnapshot>(c ? { ...props.fx, rate10k: c.fx.rate10k, asOf: c.fx.asOf } : props.fx);
  const [prices, setPrices] = useState<PriceSnapshot>(c?.prices ?? snapshotOf(props.initialItems));
  const [stale, setStale] = useState(props.stale && (props.stale.fxChanged || props.stale.changed.length) ? props.stale : null);
  const [campaignId, setCampaignId] = useState<string | null>(c?.id ?? null);
  const [name, setName] = useState(c?.name ?? `Historias ${new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit" }).format(new Date())}`);
  const [template, setTemplate] = useState<TemplateId>(() => (TEMPLATES.some((t) => t.id === props.initialTemplate) ? (props.initialTemplate as TemplateId) : "premium"));
  const [fontsOk, setFontsOk] = useState(false);
  const [loadedPhotos, setPhotos] = useState<Record<string, { src: string; photo: PhotoState }>>({});
  const [overridePhotos, setOverridePhotos] = useState<Record<string, PhotoOverride>>({});
  const [crops, setCrops] = useState<StoryCrops>(props.savedCrops ?? {});
  const [guides, setGuides] = useState(true);
  const [collage, setCollage] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [search, setSearch] = useState("");
  const [acceptStale, setAcceptStale] = useState(false);
  const [newsDays, setNewsDays] = useState(props.news?.days ?? 15);
  const [mobilePanel, setMobilePanel] = useState<"productos" | "opciones" | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  /** Con las ofertas aplicadas: es lo que se dibuja. `itemMap` conserva siempre los precios del catálogo. */
  const shownMap = useMemo(() => new Map(items.map((i) => [i.key, applyOffer(i, settings.offers?.[i.key], fx.rate10k)])), [items, settings.offers, fx.rate10k]);
  const story = stories[Math.min(current, Math.max(0, stories.length - 1))];

  /* -------------------------------------------------------------- fuentes y fotos -------------------------------------------------------------- */
  useEffect(() => { loadStoryFonts().then(() => setFontsOk(true)).catch(() => setFontsOk(true)); }, []);

  const photoSrc = useCallback((i: StoryItem) => overridePhotos[i.key]?.src ?? i.imageSrc, [overridePhotos]);
  const photos = useMemo(() => {
    const current: Record<string, PhotoState> = {};
    for (const i of items) {
      const saved = loadedPhotos[i.key];
      if (saved && saved.src === photoSrc(i)) current[i.key] = saved.photo;
    }
    return current;
  }, [items, loadedPhotos, photoSrc]);
  const pending = useRef(new Map<string, string>());
  useEffect(() => {
    for (const i of items) {
      const src = photoSrc(i);
      if (!src || pending.current.get(i.key) === src) continue;
      pending.current.set(i.key, src);
      const finish = (photo: PhotoState) => {
        if (pending.current.get(i.key) === src) setPhotos(all => ({ ...all, [i.key]: { src, photo } }));
      };
      preparePhoto(src).then(finish).catch((e: Error) => finish({ error: e.message }));
    }
  }, [items, photoSrc]);
  const photoInfo = useMemo(() => {
    const out: Record<string, PhotoInfo | undefined> = {};
    for (const [k, v] of Object.entries(photos)) if (!("error" in v && v.error)) out[k] = v as PreparedPhoto;
    return out;
  }, [photos]);

  /* -------------------------------------------------------------- generación -------------------------------------------------------------- */
  const generateCampaign = useCallback((list = items, s = settings) => {
    const plan = planCampaign(list, { order: s.order, noRepeat: s.noRepeat, featuredKeys: s.featuredKeys, theme: s.theme ?? null });
    setStories(plan); setCurrent(0); setSelected(new Set());
    setMessage({ kind: "ok", text: `Campaña generada: ${plan.length} historias con ${list.length} productos.` });
  }, [items, settings]);
  const applyTemplate = useCallback((t: TemplateId, list = items) => {
    const sorted = sortItems(list, settings.order, settings.featuredKeys);
    const out = storiesForTemplate(t, sorted).map((d) => (t === "estado" ? { ...d, overrides: { ...d.overrides, stamp: stampFor(itemMap.get(d.itemKeys[0])) } } : d));
    setStories(out); setCurrent(0); setSelected(new Set());
    setMessage({ kind: "ok", text: `${templateInfo(t).name}: ${out.length} ${out.length === 1 ? "historia" : "historias"}.` });
  }, [items, settings.order, settings.featuredKeys, itemMap]);

  const createOffers = () => {
    const list = storiesForOffers(sortItems(items, settings.order, settings.featuredKeys).map((i) => shownMap.get(i.key)!));
    if (!list.length) return;
    setStories(list); setCurrent(0); setSelected(new Set());
    setMessage({ kind: "ok", text: `Ofertas listas: ${list.length} ${list.length === 1 ? "historia" : "historias"}.` });
  };

  /* -------------------------------------------------------------- edición -------------------------------------------------------------- */
  const patch = (o: Partial<StoryOverrides>) => setStories((all) => all.map((s, i) => (i === current ? { ...s, overrides: { ...s.overrides, ...o } } : s)));
  const setStoryTemplate = (t: TemplateId) => setStories((all) => all.map((s, i) => (i === current ? { ...s, template: t, itemKeys: s.itemKeys.slice(0, Math.max(templateInfo(t).max, 0)), overrides: t === "estado" ? { ...s.overrides, stamp: s.overrides.stamp ?? "vendido" } : s.overrides } : s)));
  const resetDesign = () => setStories((all) => all.map((s, i) => (i === current ? { ...s, overrides: s.template === "estado" ? { stamp: s.overrides.stamp ?? "vendido" } : s.template === "nuevos" && s.overrides.variant ? { variant: s.overrides.variant } : {} } : s)));
  const applyToAll = () => {
    if (!story) return;
    const { bgMode, bgColor, cardScale, cardX, cardY, cardTilt, shadow, priceScale, titleScale, nameScale, showLogo, showWeb, showGrade, showSet, showLanguage, showPrice, showInstagram, showTitle, showSubtitle, showEyebrow, showCta, showName, sign, signShape, signColor, signScale, signX, signY } = story.overrides;
    const shared = Object.fromEntries(Object.entries({ bgMode, bgColor, cardScale, cardX, cardY, cardTilt, shadow, priceScale, titleScale, nameScale, showLogo, showWeb, showGrade, showSet, showLanguage, showPrice, showInstagram, showTitle, showSubtitle, showEyebrow, showCta, showName, sign, signShape, signColor, signScale, signX, signY }).filter(([, v]) => v !== undefined));
    setStories((all) => all.map((s) => ({ ...s, overrides: { ...s.overrides, ...shared } })));
    setMessage({ kind: "ok", text: "Ajustes visuales aplicados a todas las historias (títulos y precios propios de cada una se conservan)." });
  };
  const move = (from: number, to: number) => setStories((all) => {
    if (to < 0 || to >= all.length) return all;
    const next = [...all];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    return next;
  });
  const regenerate = (index: number) => setStories((all) => all.map((s, i) => (i === index ? { ...s, uid: newStoryUid(), overrides: s.template === "estado" ? { stamp: s.overrides.stamp ?? "vendido" } : {} } : s)));
  const duplicateStory = (index: number) => setStories((all) => { const next = [...all]; next.splice(index + 1, 0, { ...all[index], uid: newStoryUid() }); return next; });
  const removeStory = (index: number) => { setStories((all) => all.filter((_, i) => i !== index)); setCurrent((x) => Math.max(0, Math.min(x, stories.length - 2))); };

  const addItem = (i: StoryItem) => { setItems((all) => [...all, i]); setPool((p) => p.filter((x) => x.key !== i.key)); setPrices((p) => ({ ...p, [i.key]: { usdMinor: i.priceUsdMinor, arsMinor: i.priceArsMinor } })); };
  const removeItem = (key: string) => {
    const it = itemMap.get(key);
    setItems((all) => all.filter((x) => x.key !== key));
    if (it) setPool((p) => [it, ...p]);
    setStories((all) => all.map((s) => ({ ...s, itemKeys: s.itemKeys.filter((k) => k !== key) })).filter((s) => s.itemKeys.length || s.template === "cierre"));
  };
  const moveItem = (index: number, to: number) => setItems((all) => { if (to < 0 || to >= all.length) return all; const next = [...all]; const [x] = next.splice(index, 1); next.splice(to, 0, x); return next; });
  const toggleFeatured = (key: string) => setSettings((s) => ({ ...s, featuredKeys: s.featuredKeys.includes(key) ? s.featuredKeys.filter((k) => k !== key) : [...s.featuredKeys, key] }));

  const replacePhoto = async (key: string, file: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 15_000_000) { setMessage({ kind: "error", text: "Elegí una imagen PNG, JPG o WEBP de hasta 15 MB." }); return; }
    const src = await fileToDataUrl(file);
    setOverridePhotos((o) => ({ ...o, [key]: { src } }));
    setMessage({ kind: "info", text: "Foto reemplazada SOLO para estas historias (no se sube ni cambia la ficha)." });
  };

  /* -------------------------------------------------------------- recorte -------------------------------------------------------------- */
  const [cropKey, setCropKey] = useState<string | null>(null);
  const baseSrc = useCallback((i: StoryItem) => overridePhotos[i.key]?.base ?? overridePhotos[i.key]?.src ?? i.imageSrc, [overridePhotos]);
  // Recortes guardados: si la foto del producto es la misma sobre la que se recortó, se vuelve a aplicar sola (sin IA ni créditos).
  // Productos cuyo recorte guardado ya se aplicó (o que se descartó a mano): no se vuelven a restaurar.
  const [restored] = useState(() => new Set<string>());
  useEffect(() => {
    for (const i of items) {
      if (!i.imageSrc || restored.has(i.key) || overridePhotos[i.key]) continue;
      const saved = crops[i.key];
      if (!saved || saved.photo !== photoFingerprint(i.imageSrc)) continue;
      restored.add(i.key);
      const base = i.imageSrc;
      croppedDataUrl(base, saved.crop, saved.rotation)
        .then((src) => setOverridePhotos((o) => (o[i.key] ? o : { ...o, [i.key]: { src, base, crop: saved.crop, rotation: saved.rotation } })))
        .catch(() => undefined);
    }
  }, [items, crops, overridePhotos, restored]);
  /** Guarda (o borra) el recorte del producto en el servidor. Solo para la foto del producto: una foto subida a mano no se guarda. */
  const persistCrop = async (i: StoryItem, entry: { crop: CropBox | null; rotation: number } | null): Promise<boolean> => {
    if (!i.imageSrc) return false;
    const payload = entry && (entry.crop || entry.rotation) ? { key: i.key, photo: photoFingerprint(i.imageSrc), crop: entry.crop, rotation: entry.rotation } : { key: i.key, remove: true };
    if (!entry && !crops[i.key]) return true;
    try {
      const r = await fetch("/api/admin/marketing/recortes", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo guardar el recorte.");
      restored.add(i.key);
      setCrops((all) => { const n = { ...all }; if (data.crop) n[i.key] = data.crop; else delete n[i.key]; return n; });
      return true;
    } catch (e) {
      setMessage({ kind: "error", text: `El recorte se aplicó a estas historias, pero no se pudo guardar: ${(e as Error).message}` });
      return false;
    }
  };
  /** Aplica el recorte y, si es sobre la foto del producto, lo deja guardado. Devuelve si quedó guardado. */
  const applyCrop = async (i: StoryItem, base: string, crop: CropBox | null, rotation: number): Promise<boolean> => {
    const own = base === i.imageSrc;
    if (!crop && !rotation) {
      setOverridePhotos((o) => { const n = { ...o }; if (own) delete n[i.key]; else n[i.key] = { src: base }; return n; });
      return own ? persistCrop(i, null) : false;
    }
    const src = await croppedDataUrl(base, crop, rotation);
    setOverridePhotos((o) => ({ ...o, [i.key]: { src, base, crop, rotation } }));
    return own ? persistCrop(i, { crop, rotation }) : false;
  };
  const askAiCrop = async (i: StoryItem): Promise<{ crop: CropBox | null; rotation: number; note: string | null }> => {
    const base = baseSrc(i);
    if (!base) throw new Error("Este producto no tiene foto.");
    const blob = await (await fetch(base)).blob();
    const form = new FormData();
    form.append("file", blob, "foto");
    form.append("ref", i.key);
    const r = await fetch("/api/admin/marketing/recorte", { method: "POST", body: form });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo recortar con IA.");
    return data;
  };
  const aiCropItems = async (list: StoryItem[]) => {
    const withPhoto = list.filter((i) => baseSrc(i));
    if (!withPhoto.length) return;
    setBusy("recorte");
    let done = 0, missed = 0;
    try {
      for (const i of withPhoto) {
        setMessage({ kind: "info", text: `Recortando con IA ${done + missed + 1} de ${withPhoto.length}…` });
        const r = await askAiCrop(i);
        if (r.crop) { await applyCrop(i, baseSrc(i)!, r.crop, r.rotation); done++; } else missed++;
      }
      setMessage({ kind: "ok", text: `Recortadas ${done} de ${withPhoto.length} fotos con IA${missed ? ` (${missed} sin producto claro: recortalas a mano)` : ""}. Quedan guardadas para las próximas historias de esos productos (la ficha de la tienda no cambia).` });
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };

  /* -------------------------------------------------------------- precios -------------------------------------------------------------- */
  const refreshPrices = async () => {
    setBusy("precios");
    try {
      const r = await fetch(`/api/admin/marketing/precios?items=${encodeURIComponent(items.map((i) => i.key).join(","))}`, { cache: "no-store" });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudieron leer los precios.");
      const fresh = new Map((data.items as StoryItem[]).map((i) => [i.key, i]));
      const next = items.map((i) => fresh.get(i.key) ?? i);
      setItems(next); setFx(data.fx); setPrices(snapshotOf(next)); setStale(null); setAcceptStale(false);
      setMessage({ kind: "ok", text: "Precios y cotización actualizados con los valores vigentes del catálogo." });
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
    } finally { setBusy(null); }
  };

  /* -------------------------------------------------------------- guardar -------------------------------------------------------------- */
  const payload = () => ({
    name, template: (stories.length && stories.every((s) => s.template === stories[0].template) ? stories[0].template : "campana") as TemplateId | "campana",
    items: items.map((i) => ({ source: i.source, id: i.id })), stories, settings: { ...settings, featuredKeys: settings.featuredKeys.filter((k) => itemMap.has(k)), ...(settings.offers ? { offers: Object.fromEntries(Object.entries(settings.offers).filter(([k]) => shownMap.get(k)?.offerPct !== undefined)) } : {}) },
    fx: { rate10k: fx.rate10k, asOf: fx.asOf }, prices: Object.fromEntries(items.map((i) => [i.key, prices[i.key] ?? { usdMinor: i.priceUsdMinor, arsMinor: i.priceArsMinor }])),
  });
  const save = async () => {
    if (!stories.length) { setMessage({ kind: "error", text: "Generá al menos una historia antes de guardar." }); return; }
    setBusy("guardar");
    try {
      const r = await fetch(campaignId ? `/api/admin/marketing/campanas/${campaignId}` : "/api/admin/marketing/campanas", { method: campaignId ? "PUT" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload()) });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo guardar.");
      setCampaignId(data.campaign.id);
      window.history.replaceState(null, "", `/admin/marketing/historias?campana=${data.campaign.id}`);
      setMessage({ kind: "ok", text: "Campaña guardada como borrador (sin imágenes: solo productos, orden, plantillas, ajustes y precios usados)." });
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };
  const duplicate = async () => {
    if (!campaignId) { setMessage({ kind: "info", text: "Guardá la campaña antes de duplicarla." }); return; }
    setBusy("duplicar");
    try {
      const r = await fetch(`/api/admin/marketing/campanas/${campaignId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "duplicar" }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo duplicar.");
      router.push(`/admin/marketing/historias?campana=${data.campaign.id}`);
      router.refresh();
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); setBusy(null); }
  };
  const saveInstagram = async () => {
    setBusy("instagram");
    try {
      const r = await fetch("/api/admin/marketing/ajustes", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ instagram: settings.instagram }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error?.message ?? "No se pudo guardar.");
      setSettings((s) => ({ ...s, instagram: data.instagram }));
      setMessage({ kind: "ok", text: data.instagram ? `Usuario de Instagram guardado: @${data.instagram}.` : "Usuario de Instagram vacío: no se imprime en las historias." });
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };

  /* -------------------------------------------------------------- exportar -------------------------------------------------------------- */
  const fileNames = useMemo(() => storyFileNames(stories, itemMap), [stories, itemMap]);
  const edits = visualPriceEdits(stories, shownMap, settings.priceMode);
  const waiting = items.filter((i) => photoSrc(i) && !photos[i.key]).length;

  const format: StoryFormat = settings.format ?? "historia";
  const F = formatOf(format);
  const svgFor = (uid: string) => stripRef.current?.querySelector<SVGSVGElement>(`svg[data-export="${uid}"]`) ?? null;

  const preflight = (indexes: number[]): boolean => {
    if (stale && !acceptStale) { setMessage({ kind: "error", text: "Cambiaron precios o la cotización desde que armaste la campaña. Tocá «Actualizar precios» o confirmá que querés exportar con los guardados." }); return false; }
    const chosen = indexes.map((i) => stories[i]);
    if (chosen.some((s) => edits.includes(s.uid)) && !window.confirm("Hay precios escritos a mano que no coinciden con el catálogo (modificación visual). La ficha y el precio real NO cambian. ¿Exportar igual?")) return false;
    return true;
  };
  const record = (kind: "zip" | "png" | "compartir", indexes: number[], names: string[]) => {
    const chosen = indexes.map((i) => stories[i]);
    fetch("/api/admin/marketing/exportaciones", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId, kind, fileNames: names, itemKeys: [...new Set(chosen.flatMap((s) => s.itemKeys))], templates: chosen.map((s) => s.template), final: true, visualPriceEdits: chosen.some((s) => edits.includes(s.uid) || s.itemKeys.some((k) => shownMap.get(k)?.offerPct !== undefined)) }) }).catch(() => undefined);
  };
  const render = async (index: number) => {
    const svg = svgFor(stories[index].uid);
    if (!svg) throw new Error("La historia todavía no está lista.");
    const blob = await exportSvgElement(svg);
    const size = await pngSize(blob);
    if (size.width !== F.w || size.height !== F.h) throw new Error(`El PNG salió de ${size.width}×${size.height}.`);
    return blob;
  };
  const download = async (indexes: number[], asZip: boolean) => {
    if (!indexes.length || !preflight(indexes)) return;
    if (waiting) { setMessage({ kind: "info", text: "Esperá a que terminen de prepararse las fotos." }); return; }
    setBusy("exportar");
    try {
      const files: Array<{ name: string; blob: Blob }> = [];
      for (const i of indexes) files.push({ name: fileNames[i], blob: await render(i) });
      if (asZip) downloadBlob(await zipBlobs(files), `${name.replace(/[^A-Za-z0-9áéíóúñÁÉÍÓÚÑ _-]/g, "").trim().replace(/\s+/g, "-") || "Historias"}.zip`);
      else for (const f of files) downloadBlob(f.blob, f.name);
      record(asZip ? "zip" : "png", indexes, files.map((f) => f.name));
      setMessage({ kind: "ok", text: `Descargadas ${files.length} ${format === "historia" ? "historias" : "imágenes"} (PNG ${F.w}×${F.h}).` });
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };
  const phone = useTouchDevice();
  const [saving, setSaving] = useState<{ files: File[]; indexes: number[] } | null>(null);
  const saveToGallery = async (indexes: number[]) => {
    if (!indexes.length || !preflight(indexes)) return;
    if (waiting) { setMessage({ kind: "info", text: "Esperá a que terminen de prepararse las fotos." }); return; }
    setBusy("exportar");
    try {
      const files: File[] = [];
      for (const i of indexes) files.push(new File([await render(i)], fileNames[i], { type: "image/png" }));
      setSaving({ files, indexes });
    } catch (e) { setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };
  const share = async (indexes: number[]) => {
    if (!indexes.length || !preflight(indexes)) return;
    setBusy("compartir");
    try {
      const files = [];
      for (const i of indexes) files.push(new File([await render(i)], fileNames[i], { type: "image/png" }));
      if (!navigator.canShare?.({ files })) throw new Error("Este navegador no permite compartir archivos. Usá «Descargar».");
      await navigator.share({ files, title: name });
      record("compartir", indexes, files.map((f) => f.name));
    } catch (e) { if ((e as Error).name !== "AbortError") setMessage({ kind: "error", text: (e as Error).message }); } finally { setBusy(null); }
  };

  /* -------------------------------------------------------------- laboratorio (solo vista ficticia) -------------------------------------------------------------- */
  const labState = useRef({ stories, items, photos });
  useEffect(() => { labState.current = { stories, items, photos }; }, [stories, items, photos]);
  useEffect(() => {
    if (!props.lab) return;
    Reflect.set(window, "__historiasLab", {
      load: (data: { items: StoryItem[]; stories?: StoryDesign[]; settings?: Partial<CampaignSettings>; plan?: boolean }) => {
        setItems(data.items); setPrices(snapshotOf(data.items)); setPhotos({}); pending.current.clear();
        const s = { ...settings, ...(data.settings ?? {}) };
        setSettings(s);
        if (data.stories) { setStories(data.stories); setCurrent(0); }
        else if (data.plan !== false) setStories(planCampaign(data.items, { order: s.order, noRepeat: s.noRepeat, featuredKeys: s.featuredKeys }));
      },
      count: () => labState.current.stories.length,
      names: () => storyFileNames(labState.current.stories, new Map(labState.current.items.map((i) => [i.key, i]))),
      stories: () => labState.current.stories,
      ready: () => labState.current.items.every((i) => !i.imageSrc || labState.current.photos[i.key]),
      select: (i: number) => setCurrent(i),
      guides: (on: boolean) => setGuides(on),
      png: async (i: number) => {
        const s = labState.current.stories[i];
        const svg = stripRef.current?.querySelector<SVGSVGElement>(`svg[data-export="${s.uid}"]`);
        if (!svg) throw new Error("sin svg");
        const blob = await exportSvgElement(svg);
        const size = await pngSize(blob);
        const buf = new Uint8Array(await blob.arrayBuffer());
        let bin = "";
        for (let k = 0; k < buf.length; k += 0x8000) bin += String.fromCharCode(...buf.subarray(k, k + 0x8000));
        return { base64: btoa(bin), ...size };
      },
    });
    return () => { Reflect.deleteProperty(window, "__historiasLab"); };
  }, [props.lab, settings]);

  /* -------------------------------------------------------------- vista -------------------------------------------------------------- */
  const paletteFor = (s: StoryDesign) => {
    const first = itemMap.get(s.itemKeys[0] ?? "");
    const ph = first ? photos[first.key] : undefined;
    const dominant = ph && !("error" in ph && ph.error) ? ((ph as PreparedPhoto).dominant as Dominant | null) : null;
    return resolvePalette({ mode: s.overrides.bgMode ?? defaultBg(s.template), color: s.overrides.bgColor, dominant, character: first?.characterName ?? first?.title });
  };
  const renderStory = (s: StoryDesign, opts: { guides: boolean; exportId?: boolean; className: string }) => (
    <StorySvg
      design={s} items={s.itemKeys.map((k) => shownMap.get(k)).filter((i): i is StoryItem => Boolean(i))} photos={photoInfo} settings={settings} palette={paletteFor(s)}
      fonts={FONT_URLS} measure={fontsOk ? measureText : undefined} guides={opts.guides} idPrefix={`s${s.uid}${opts.exportId ? "x" : "p"}`}
      className={opts.className} title={fileNames[stories.indexOf(s)]} exportUid={opts.exportId ? s.uid : undefined}
    />
  );

  const o = story?.overrides ?? {};
  const firstItem = story ? shownMap.get(story.itemKeys[0] ?? "") : undefined;
  const rank = (p: StoryItem) => p.source === "demo" ? 3 : p.status === "disponible" ? 0 : p.status === "proximamente" ? 1 : 2;
  const filteredPool = pool.filter((p) => !search || `${p.title} ${p.characterName ?? ""} ${p.setName ?? ""}`.toLowerCase().includes(search.toLowerCase())).sort((a,b) => rank(a)-rank(b));
  const check = (label: string, key: keyof StoryOverrides, def = true) => (
    <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={o[key] === undefined ? def : Boolean(o[key])} onChange={(e) => patch({ [key]: e.target.checked })} className="size-4 accent-emerald" />{label}</label>
  );
  const range = (label: string, key: keyof StoryOverrides, min: number, max: number, step: number, def: number) => (
    <label className="block text-sm">{label}: <span className="tabular-nums text-ink/70">{String(o[key] ?? def)}</span>
      <input type="range" min={min} max={max} step={step} value={Number(o[key] ?? def)} onChange={(e) => patch({ [key]: Number(e.target.value) })} className="mt-1 w-full accent-emerald" />
    </label>
  );

  const productsPanel = (
    <section aria-labelledby="h-productos" className="rounded-xl border border-ink/15 bg-white p-3">
      <h2 id="h-productos" className="font-semibold">Productos ({items.length})</h2>
      <p className="mt-1 text-xs text-ink/70">Orden de la campaña. ★ = destacado (historia individual).</p>
      {props.cropAi && items.some((i) => baseSrc(i)) && <button type="button" onClick={() => aiCropItems(items)} disabled={busy !== null} className={`${btnLine} mt-2 w-full`} data-testid="historias-recortar-todas">{busy === "recorte" ? "Recortando…" : "Recortar todas las fotos con IA"}</button>}
      <ul className="mt-2 max-h-[46vh] space-y-1 overflow-auto pr-1" data-testid="historias-productos">
        {items.map((i, index) => (
          <li key={i.key} className="flex items-center gap-2 rounded-md border border-ink/10 p-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.imageSrc ? <img src={photos[i.key] && !("error" in photos[i.key]) ? (photos[i.key] as PreparedPhoto).src : i.imageSrc} alt="" className="h-12 w-8 shrink-0 object-contain" /> : <span className="h-12 w-8 shrink-0 rounded bg-ink/10" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{i.characterName ?? i.title}</span>
              <span className="block truncate text-xs text-ink/70">{itemLine(i)}{` · ${STATUS_LABEL[i.status]}`}</span>
            </span>
            <span className="flex shrink-0 flex-col">
              <button type="button" onClick={() => toggleFeatured(i.key)} aria-pressed={settings.featuredKeys.includes(i.key)} aria-label={`Destacar ${i.title}`} className={`size-7 rounded text-base ${settings.featuredKeys.includes(i.key) ? "text-gold" : "text-ink/30"}`}>★</button>
              <button type="button" onClick={() => removeItem(i.key)} aria-label={`Quitar ${i.title}`} className="size-7 rounded text-ink/60 hover:text-vermilion">×</button>
            </span>
            <span className="flex shrink-0 flex-col">
              <button type="button" onClick={() => moveItem(index, index - 1)} disabled={index === 0} aria-label="Subir" className="size-7 rounded text-xs text-ink/60 disabled:opacity-30">▲</button>
              <button type="button" onClick={() => moveItem(index, index + 1)} disabled={index === items.length - 1} aria-label="Bajar" className="size-7 rounded text-xs text-ink/60 disabled:opacity-30">▼</button>
            </span>
          </li>
        ))}
        {!items.length && <li className="rounded-md bg-paper p-3 text-sm text-ink/75">Sumá productos desde la lista de abajo, o llegá acá desde Singles, Productos y stock, una compra o una venta.</li>}
      </ul>
      <details className="mt-3" open={!items.length}>
        <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold">Agregar productos</summary>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar…" aria-label="Buscar productos para agregar" className={field} />
        <ul className="mt-2 max-h-64 space-y-1 overflow-auto">
          {filteredPool.map((p) => (
            <li key={p.key}><button type="button" onClick={() => addItem(p)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-paper">
              <span className="min-w-0 flex-1 break-words">{p.source === "demo" ? "DEMO · " : p.source === "single" ? "Single · " : `${p.kindLabel} · `}{p.characterName ?? p.title}</span><span className={p.status==="disponible"?"rounded bg-emerald/10 px-1.5 py-1 text-xs font-bold text-emerald":"rounded bg-paper px-1.5 py-1 text-xs"}>{STATUS_LABEL[p.status]}</span><span aria-hidden="true">＋</span>
            </button></li>
          ))}
          {!filteredPool.length && <li className="px-2 py-1 text-xs text-ink/70">No hay más productos para sumar.</li>}
        </ul>
      </details>
    </section>
  );

  const newsPanel = (
    <section aria-labelledby="h-rapidas" className="rounded-xl border border-gold/60 bg-gold/10 p-3" data-testid="historias-rapidas">
      <h2 id="h-rapidas" className="font-semibold">Historias rápidas</h2>
      <p className="mt-1 text-xs text-ink/70">Arma la campaña sola con lo que pasó en el panel: compras en camino, stock que entró, productos publicados y precios que cambiaron.</p>
      <label className="mt-2 block text-xs font-semibold">Período
        <select value={newsDays} onChange={(e) => setNewsDays(Number(e.target.value))} className={field}>
          {[7, 15, 30, 60].map((d) => <option key={d} value={d}>Últimos {d} días</option>)}
        </select>
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {NEWS_LINKS.map(([k, label]) => (
          <a key={k} href={`/admin/marketing/historias?novedades=${k}&dias=${newsDays}`} aria-current={props.news?.kind === k ? "true" : undefined}
            className={`${btn} min-h-11 px-2 text-center text-xs ${props.news?.kind === k ? "bg-emerald text-paper" : "border border-ink/25 bg-white hover:border-emerald"}`} data-testid={`rapida-${k}`}>{label}</a>
        ))}
      </div>
      {props.news && (
        <p className="mt-2 text-xs" role="status" data-testid="rapida-resultado">
          {props.news.count ? `${NEWS_LINKS.find(([k]) => k === props.news!.kind)![1]} (últimos ${props.news.days} días): ${props.news.count} ${props.news.count === 1 ? "producto" : "productos"}. Sacá o sumá los que quieras y regenerá.` : props.news.note}
        </p>
      )}
    </section>
  );

  const generatePanel = (
    <section aria-labelledby="h-generar" className="rounded-xl border border-emerald/30 bg-emerald/5 p-3">
      <h2 id="h-generar" className="font-semibold">Generar</h2>
      <button type="button" onClick={() => generateCampaign()} disabled={!items.length} className={`${btnGold} mt-2 w-full text-base`} data-testid="generar-campana">Generar campaña de historias</button>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-semibold">Orden<select value={settings.order} onChange={(e) => setSettings({ ...settings, order: e.target.value as OrderMode })} className={field}>{Object.entries(ORDER_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="text-xs font-semibold">Precio<select value={settings.priceMode} onChange={(e) => setSettings({ ...settings, priceMode: e.target.value as PriceMode })} className={field}>{Object.entries(PRICE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      <label className="mt-2 block text-xs font-semibold">Textos de la campaña
        <select value={settings.theme ?? ""} onChange={(e) => setSettings({ ...settings, theme: (e.target.value || null) as NewsKind | null })} className={field} data-testid="tema-campana">
          <option value="">Nuevos ingresos (normal)</option>
          {NEWS_LINKS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <label className="mt-2 flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={settings.noRepeat} onChange={(e) => setSettings({ ...settings, noRepeat: e.target.checked })} className="size-4 accent-emerald" />No repetir productos</label>
      <div className="mt-3 border-t border-ink/10 pt-3">
        <label className="text-xs font-semibold">Plantilla para toda la selección
          <select value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)} className={field}>{TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </label>
        <p className="mt-1 text-xs text-ink/70">{templateInfo(template).description}</p>
        <button type="button" onClick={() => applyTemplate(template)} disabled={!items.length && template !== "cierre"} className={`${btnLine} mt-2 w-full`}>Generar con esta plantilla</button>
      </div>
      <p className="mt-3 text-xs text-ink/70">Pesos con la cotización del panel {fx.rate10k ? `(${formatArsStory(fx.rate10k / 100)} por dólar)` : "(sin cotización utilizable: los pesos quedan sin mostrar)"}. Generar historias no usa IA ni consume créditos.</p>
    </section>
  );

  const optionsPanel = story && (
    <section aria-labelledby="h-opciones" className="space-y-3 rounded-xl border border-ink/15 bg-white p-3">
      <h2 id="h-opciones" className="font-semibold">Historia {current + 1} de {stories.length}</h2>
      <label className="block text-xs font-semibold">Plantilla<select value={story.template} onChange={(e) => setStoryTemplate(e.target.value as TemplateId)} className={field}>{TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold">Fondo</legend>
        <div className="flex flex-wrap gap-1.5">
          {(["auto", "marca", "manual"] as const).map((m) => <button key={m} type="button" onClick={() => patch({ bgMode: m })} aria-pressed={(o.bgMode ?? defaultBg(story.template)) === m} className={`min-h-9 rounded-full border px-3 text-xs font-semibold ${(o.bgMode ?? defaultBg(story.template)) === m ? "border-emerald bg-emerald text-paper" : "border-ink/25"}`}>{m === "auto" ? "Colores de la foto" : m === "marca" ? "Esmeralda Vasconcelo" : "Color propio"}</button>)}
        </div>
        {(o.bgMode ?? defaultBg(story.template)) === "manual" && <label className="flex items-center gap-2 text-sm">Color <input type="color" value={o.bgColor ?? defaultColor(story.template)} onChange={(e) => patch({ bgColor: e.target.value, bgMode: "manual" })} className="h-9 w-14 rounded border border-ink/30" /></label>}
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="text-xs font-semibold">Carta</legend>
        {range(story.template === "catalogo" || story.template === "grilla" || story.template === "grupos" ? "Tamaño de las cartas" : "Tamaño", "cardScale", 0.6, 1.5, 0.02, 1)}
        {range("Posición horizontal", "cardX", -200, 200, 5, 0)}
        {range("Posición vertical", "cardY", -200, 200, 5, 0)}
        {range("Inclinación", "cardTilt", -15, 15, 0.5, story.template === "personaje" ? 5 : 0)}
        {range("Sombra", "shadow", 0, 1, 0.05, 1)}
      </fieldset>
      <fieldset className="space-y-2" data-testid="historia-cartel">
        <legend className="text-xs font-semibold">Cartel de oferta</legend>
        <div className="flex flex-wrap gap-1.5">
          {([["Automático", undefined], ["Sin cartel", ""], ...SIGNS.map((s) => [s, s])] as Array<[string, string | undefined]>).map(([label, value]) => <button key={label} type="button" onClick={() => patch({ sign: value })} aria-pressed={o.sign === value} className={`min-h-9 rounded-full border px-2.5 text-[11px] font-semibold ${o.sign === value ? "border-emerald bg-emerald text-paper" : "border-ink/25 bg-white"}`}>{label}</button>)}
        </div>
        <label className="block text-xs">Otro texto<input value={o.sign ?? ""} onChange={(e) => patch({ sign: e.target.value })} placeholder={firstItem?.offerPct ? `${firstItem.offerPct}% OFF` : "Ej. 2 x 1"} maxLength={30} className={field} /></label>
        {o.sign !== "" && (o.sign || firstItem?.offerPct) && <>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">Forma<select value={o.signShape ?? "estrella"} onChange={(e) => patch({ signShape: e.target.value as StoryOverrides["signShape"] })} className={field}><option value="estrella">Estrella</option><option value="circulo">Círculo</option><option value="cinta">Cinta</option></select></label>
            <label className="text-xs">Color<select value={o.signColor ?? "rojo"} onChange={(e) => patch({ signColor: e.target.value as StoryOverrides["signColor"] })} className={field}><option value="rojo">Rojo</option><option value="lima">Lima</option><option value="dorado">Dorado</option></select></label>
          </div>
          {range("Tamaño del cartel", "signScale", 0.5, 1.6, 0.05, 1)}
          {range("Mover a los costados", "signX", -800, 150, 10, 0)}
          {range("Mover arriba o abajo", "signY", -600, 900, 10, 0)}
        </>}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold">Textos</legend>
        <label className="block text-xs">Título<input value={o.title ?? ""} onChange={(e) => patch({ title: e.target.value || undefined })} placeholder="Automático" maxLength={80} className={field} /></label>
        {story.template === "accesible" && <div className="flex flex-wrap gap-1">{ACCESIBLE_TITLES.map((t) => <button key={t} type="button" onClick={() => patch({ title: t })} className="rounded-full border border-ink/20 px-2 py-1 text-[11px]">{t}</button>)}<button type="button" onClick={() => patch({ title: undefined })} className="rounded-full border border-ink/20 px-2 py-1 text-[11px]">«DESDE» automático</button></div>}
        <label className="block text-xs">Subtítulo<input value={o.subtitle ?? ""} onChange={(e) => patch({ subtitle: e.target.value || undefined })} placeholder="Automático" maxLength={160} className={field} /></label>
        <label className="block text-xs">Etiqueta superior<input value={o.eyebrow ?? ""} onChange={(e) => patch({ eyebrow: e.target.value || undefined })} placeholder="NUEVO INGRESO" maxLength={60} className={field} /></label>
        <label className="block text-xs">Llamado a la acción<input value={o.cta ?? ""} onChange={(e) => patch({ cta: e.target.value || undefined })} placeholder="Automático" maxLength={120} className={field} /></label>
        {range("Tamaño del título", "titleScale", 0.5, 1.6, 0.05, 1)}
        {range("Tamaño del nombre de las cartas", "nameScale", 0.5, 1.8, 0.05, 1)}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold">Precio</legend>
        <label className="block text-xs">Precio a mano (solo visual)<input value={o.priceText ?? ""} onChange={(e) => patch({ priceText: e.target.value || undefined })} placeholder="Del catálogo" maxLength={40} className={field} /></label>
        {edits.includes(story.uid) && <p className="rounded-md bg-gold/25 p-2 text-xs font-semibold" role="status">Modificación visual: no coincide con el catálogo. La ficha no cambia; se pide confirmación al exportar.</p>}
        {range("Tamaño del precio", "priceScale", 0.5, 1.8, 0.05, 1)}
      </fieldset>
      {(story.template === "estado" || story.template === "premium") && (
        <label className="block text-xs font-semibold">Sello<select value={o.stamp ?? ""} onChange={(e) => patch({ stamp: (e.target.value || null) as StoryOverrides["stamp"], ...(e.target.value ? {} : {}) })} className={field}><option value="">Sin sello</option><option value="vendido">Vendido</option><option value="reservado">Reservado</option><option value="agotado">Agotado</option></select></label>
      )}
      {story.template === "nuevos" && <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={o.variant === "proximamente"} onChange={(e) => patch({ variant: e.target.checked ? "proximamente" : null })} className="size-4 accent-emerald" />Variante «Próximamente» (en camino)</label>}
      <fieldset className="grid grid-cols-2 gap-x-2">
        <legend className="text-xs font-semibold">Mostrar</legend>
        {check("Título", "showTitle", story.template !== "grupos")}{check("Subtítulo", "showSubtitle")}{check("Etiqueta superior", "showEyebrow")}{check("Llamado a la acción", "showCta", story.template !== "grupos")}
        {check("Nombre de las cartas", "showName", story.template !== "grupos")}{check("Logo", "showLogo", story.template !== "grupos")}{check("Web", "showWeb")}{check("Calificación", "showGrade")}{check("Colección", "showSet")}{check("Idioma", "showLanguage")}{check("Precio", "showPrice", story.template !== "estado")}{check("Instagram", "showInstagram")}{story.template === "estado" && check("«Seguinos…»", "followLine")}
      </fieldset>
      {firstItem && (
        <fieldset className="space-y-1">
          <legend className="text-xs font-semibold">Foto de {firstItem.characterName ?? firstItem.title}</legend>
          {photos[firstItem.key] && "note" in photos[firstItem.key] && <p className="text-xs text-ink/70">{(photos[firstItem.key] as PreparedPhoto).note}</p>}
          <div className="flex flex-wrap gap-2">
            {props.cropAi && baseSrc(firstItem) && <button type="button" onClick={() => aiCropItems([firstItem])} disabled={busy !== null} className={`${btnLine} min-h-9 px-3`} data-testid="historia-recorte-ia">Recortar con IA</button>}
            {baseSrc(firstItem) && <button type="button" onClick={() => setCropKey(firstItem.key)} disabled={busy !== null} className={`${btnLine} min-h-9 px-3`} data-testid="historia-recorte-manual">Recortar a mano</button>}
          </div>
          <label className="block text-xs">Reemplazar solo para las historias<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => replacePhoto(firstItem.key, e.target.files?.[0] ?? null)} className="mt-1 block w-full text-xs" /></label>
          {crops[firstItem.key] && overridePhotos[firstItem.key]?.base === firstItem.imageSrc && <p className="text-xs text-emerald" data-testid="recorte-guardado">Recorte guardado: se usa solo en las próximas historias.</p>}
          {overridePhotos[firstItem.key] && (
            <>
              <button type="button" onClick={() => { setOverridePhotos((x) => { const n = { ...x }; delete n[firstItem.key]; return n; }); restored.add(firstItem.key); void persistCrop(firstItem, null); }} className="text-xs underline">Volver a la foto original del producto</button>
            </>
          )}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2 border-t border-ink/10 pt-3">
        <button type="button" onClick={resetDesign} className={btnLine}>Restablecer diseño</button>
        <button type="button" onClick={applyToAll} className={btnLine}>Aplicar ajustes a todas</button>
      </div>
      <fieldset className="space-y-2 border-t border-ink/10 pt-3">
        <legend className="text-xs font-semibold">Campaña</legend>
        <label className="block text-xs">Instagram (sin @)<input value={settings.instagram} onChange={(e) => setSettings({ ...settings, instagram: e.target.value.replace(/^@/, "") })} placeholder="Vacío = no se imprime" maxLength={30} className={field} /></label>
        <button type="button" onClick={saveInstagram} disabled={busy !== null} className="text-xs font-semibold underline">Guardar como predeterminado</button>
        <label className="block text-xs">Web<input value={settings.web} onChange={(e) => setSettings({ ...settings, web: e.target.value })} maxLength={60} className={field} /></label>
      </fieldset>
    </section>
  );

  const exportBar = (
    <div className="flex flex-wrap items-center gap-2">
      {phone && <button type="button" onClick={() => saveToGallery([current])} disabled={!story || busy !== null} className={`${btnMain} max-sm:min-h-12 max-sm:w-full max-sm:text-base`} data-testid="guardar-actual">{busy === "exportar" ? "Preparando…" : "Guardar imagen"}</button>}
      {phone && stories.length > 1 && <button type="button" onClick={() => saveToGallery(stories.map((_, i) => i))} disabled={busy !== null} className={btnGold} data-testid="guardar-todas">Guardar las {stories.length} imágenes</button>}
      <button type="button" onClick={() => download([current], false)} disabled={!story || busy !== null} className={`${phone ? btnLine : btnMain} max-sm:flex-1 max-sm:min-h-12 max-sm:text-base`} data-testid="descargar-actual">Descargar PNG</button>
      <button type="button" onClick={() => setCurrent((x) => Math.min(stories.length - 1, x + 1))} disabled={current >= stories.length - 1} className={`${btnLine} sm:hidden max-sm:flex-1 max-sm:min-h-12 max-sm:text-base`}>Siguiente →</button>
      <button type="button" onClick={() => download(stories.map((_, i) => i), true)} disabled={!stories.length || busy !== null} className={btnGold} data-testid="descargar-todas">Descargar todas (ZIP)</button>
      <button type="button" onClick={() => download([...selected].map((uid) => stories.findIndex((s) => s.uid === uid)).filter((i) => i >= 0).sort((a, b) => a - b), true)} disabled={!selected.size || busy !== null} className={btnLine}>Solo seleccionadas ({selected.size})</button>
      <button type="button" onClick={() => share([current])} disabled={!story || busy !== null} className={btnLine}>Compartir</button>
    </div>
  );

  return (
    <div data-testid="generador-historias">
      {saving && <SaveImages files={saving.files} close={() => setSaving(null)} onShared={() => record("compartir", saving.indexes, saving.files.map((f) => f.name))} />}
      {collage && <GroupCollage items={[...shownMap.values()]} photos={photoInfo} mode={settings.priceMode} close={() => setCollage(false)} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-emerald">Marketing y contenido</p>
          <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Historias de Instagram</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink/75">Elegí productos, generá la campaña, revisá y descargá en PNG: historia (1080×1920), publicación (1080×1350) o cuadrado (1080×1080). Se publican a mano en Instagram: nada se publica solo.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold">Nombre de la campaña<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={`${field} w-56`} /></label>
          <button type="button" className={btnGold} data-testid="collage-grupos" disabled={busy !== null || waiting > 0}
            onClick={() => {
              if (!items.length) { setMobilePanel("productos"); requestAnimationFrame(() => document.getElementById("h-productos")?.scrollIntoView({ block: "center" })); setMessage({ kind: "info", text: "Sumá productos para armar el collage." }); return; }
              if (preflight([])) setCollage(true);
            }}>{waiting ? "Cargando fotos…" : "Collage para grupos"}</button>
          <button type="button" onClick={save} disabled={busy !== null} className={btnMain} data-testid="guardar-campana">{busy === "guardar" ? "Guardando…" : "Guardar borrador"}</button>
          <button type="button" onClick={duplicate} disabled={busy !== null || !campaignId} className={btnLine}>Duplicar campaña</button>
        </div>
      </div>

      {props.missing > 0 && <p role="alert" className="mt-3 rounded-lg bg-vermilion/10 p-3 text-sm font-semibold text-vermilion">{props.missing} producto(s) de esta campaña ya no existen o no se pueden mostrar; se quitaron de las historias.</p>}
      {stale && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-gold bg-gold/20 p-3 text-sm" data-testid="precios-desactualizados">
          <p className="font-semibold">Cambiaron {stale.fxChanged ? "la cotización" : ""}{stale.fxChanged && stale.changed.length ? " y " : ""}{stale.changed.length ? `${stale.changed.length} precio(s)` : ""} desde que se armó la campaña.</p>
          <button type="button" onClick={refreshPrices} disabled={busy !== null} className={btnMain}>Actualizar precios</button>
          <label className="flex items-center gap-2"><input type="checkbox" checked={acceptStale} onChange={(e) => setAcceptStale(e.target.checked)} className="size-4 accent-emerald" />Exportar con los precios guardados</label>
        </div>
      )}
      {message && <p role={message.kind === "error" ? "alert" : "status"} className={`mt-3 rounded-lg p-3 text-sm ${message.kind === "error" ? "bg-vermilion/10 font-semibold text-vermilion" : message.kind === "ok" ? "bg-emerald/10" : "bg-gold/20"}`}>{message.text}</p>}

      <div className="mt-4 grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)_20rem]">
        <div className="order-2 space-y-4 lg:order-1">
          <StoryOffers storeOffers={props.storeOffers ?? []} items={items} settings={settings} rate={fx.rate10k} today={new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date())}
            setOffers={(offers) => setSettings((s) => ({ ...s, offers }))} setUntil={(offerUntil) => setSettings((s) => ({ ...s, offerUntil }))} create={createOffers} />
          {newsPanel}
          {generatePanel}
          <button type="button" onClick={() => setMobilePanel((x) => (x === "productos" ? null : "productos"))} aria-expanded={mobilePanel === "productos"} className={`${btnLine} w-full lg:hidden`}>Productos ({items.length}) {mobilePanel === "productos" ? "▲" : "▼"}</button>
          <div className={mobilePanel === "productos" ? "" : "max-lg:hidden"}>{productsPanel}</div>
        </div>

        <div className="order-1 min-w-0 lg:order-2">
          {story ? (
            <div className="rounded-xl bg-ink p-3 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-paper">
                <p className="text-sm"><span className="font-semibold">{templateInfo(story.template).name}</span> · <span className="font-mono text-xs text-paper/75">{fileNames[current]}</span> · <span className="text-xs text-paper/75">{F.w}×{F.h}</span></p>
                {format === "historia" && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} className="size-4 accent-gold" />Zonas seguras y stickers</label>}
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5" role="group" aria-label="Formato">
                {FORMAT_ORDER.map((f) => (
                  <button key={f} type="button" onClick={() => setSettings((x) => ({ ...x, format: f }))} aria-pressed={format === f} data-testid={`formato-${f}`} title={`PNG de ${FORMATS[f].w}×${FORMATS[f].h}`}
                    className={`min-h-9 rounded-full px-3 text-xs font-semibold ${format === f ? "bg-gold text-ink" : "bg-paper/10 text-paper hover:bg-paper/20"}`}>
                    {FORMATS[f].name} {FORMATS[f].ratio}
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center justify-center gap-2">
                <button type="button" onClick={() => setCurrent((x) => Math.max(0, x - 1))} disabled={current === 0} aria-label="Historia anterior" className="hidden size-11 shrink-0 rounded-full bg-paper/10 text-paper disabled:opacity-30 sm:block">←</button>
                <div className="relative w-full overflow-hidden rounded-[1.4rem] shadow-2xl ring-1 ring-paper/20" style={{ aspectRatio: `${F.w} / ${F.h}`, maxWidth: `min(100%, calc((100dvh - 17rem) * ${(F.w / F.h).toFixed(4)}))` }} data-testid="vista-historia">
                  {fontsOk ? renderStory(story, { guides, className: "absolute inset-0 h-full w-full" }) : <div className="grid h-full place-items-center text-sm text-paper/70">Cargando fuentes…</div>}
                </div>
                <button type="button" onClick={() => setCurrent((x) => Math.min(stories.length - 1, x + 1))} disabled={current >= stories.length - 1} aria-label="Historia siguiente" className="hidden size-11 shrink-0 rounded-full bg-paper/10 text-paper disabled:opacity-30 sm:block">→</button>
              </div>
              {waiting > 0 && <p className="mt-2 text-center text-xs text-paper/75" role="status">Preparando {waiting} foto(s) en el navegador…</p>}
              <div className="mt-3">{exportBar}</div>
            </div>
          ) : (
            <div className="grid min-h-[50vh] place-items-center rounded-xl border border-dashed border-ink/30 bg-white p-6 text-center">
              <div>
                <p className="text-lg font-semibold">Todavía no hay historias</p>
                <p className="mt-1 text-sm text-ink/70">Sumá productos y tocá «Generar campaña de historias» o elegí una plantilla.</p>
              </div>
            </div>
          )}

          {stories.length > 0 && (
            <section aria-labelledby="h-secuencia" className="mt-4">
              <h2 id="h-secuencia" className="text-sm font-semibold">Secuencia ({stories.length})</h2>
              <div ref={stripRef} className="mt-2 flex gap-3 overflow-x-auto pb-3" data-testid="secuencia">
                {stories.map((s, index) => (
                  <div key={s.uid} className={`w-28 shrink-0 rounded-lg p-1 ${index === current ? "bg-emerald" : "bg-ink/5"}`}>
                    <button type="button" onClick={() => setCurrent(index)} aria-label={`Ver historia ${index + 1}: ${fileNames[index]}`} aria-current={index === current} className="block w-full overflow-hidden rounded-md" style={{ aspectRatio: `${F.w} / ${F.h}` }}>
                      {fontsOk && renderStory(s, { guides: false, exportId: true, className: "h-full w-full" })}
                    </button>
                    <div className={`mt-1 flex items-center justify-between text-[11px] ${index === current ? "text-paper" : ""}`}>
                      <label className="flex items-center gap-1"><input type="checkbox" checked={selected.has(s.uid)} onChange={(e) => setSelected((x) => { const n = new Set(x); if (e.target.checked) n.add(s.uid); else n.delete(s.uid); return n; })} className="size-3.5" aria-label={`Seleccionar historia ${index + 1}`} />{String(index + 1).padStart(2, "0")}</label>
                    </div>
                    <div className={`mt-0.5 flex justify-between text-xs ${index === current ? "text-paper" : "text-ink/70"}`}>
                      <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0} aria-label={`Mover historia ${index + 1} antes`} className="size-7 disabled:opacity-30">◀</button>
                      <button type="button" onClick={() => regenerate(index)} aria-label={`Regenerar historia ${index + 1}`} title="Regenerar (vuelve al diseño automático)" className="size-7">↻</button>
                      <button type="button" onClick={() => duplicateStory(index)} aria-label={`Duplicar historia ${index + 1}`} className="size-7">⧉</button>
                      <button type="button" onClick={() => removeStory(index)} aria-label={`Quitar historia ${index + 1}`} className="size-7">×</button>
                      <button type="button" onClick={() => move(index, index + 1)} disabled={index === stories.length - 1} aria-label={`Mover historia ${index + 1} después`} className="size-7 disabled:opacity-30">▶</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="order-3">
          {story && <button type="button" onClick={() => setMobilePanel((x) => (x === "opciones" ? null : "opciones"))} aria-expanded={mobilePanel === "opciones"} className={`${btnLine} w-full lg:hidden`}>Opciones de la historia {mobilePanel === "opciones" ? "▲" : "▼"}</button>}
          <div className={mobilePanel === "opciones" ? "mt-2" : "max-lg:hidden"}>{optionsPanel}</div>
        </div>
      </div>
      {cropKey && itemMap.get(cropKey) && baseSrc(itemMap.get(cropKey)!) && (() => {
        const it = itemMap.get(cropKey)!;
        const ov = overridePhotos[cropKey];
        return (
          <CropEditor
            src={baseSrc(it)!}
            title={`Recortar la foto de ${it.characterName ?? it.title}`}
            initialCrop={ov?.crop ?? null}
            initialRotation={ov?.rotation ?? 0}
            onCancel={() => setCropKey(null)}
            onAi={props.cropAi ? () => askAiCrop(it) : undefined}
            onApply={async (crop, rotation) => {
              const base = baseSrc(it)!;
              const saved = await applyCrop(it, base, crop, rotation);
              setCropKey(null);
              if (saved || base === it.imageSrc) setMessage({ kind: "ok", text: crop || rotation ? "Recorte aplicado y guardado: las próximas historias de este producto ya salen recortadas (la ficha no cambia)." : "Se volvió a la foto completa." });
              else setMessage({ kind: "ok", text: "Recorte aplicado a la foto reemplazada (las fotos subidas a mano no se guardan)." });
            }}
          />
        );
      })()}
    </div>
  );
}
