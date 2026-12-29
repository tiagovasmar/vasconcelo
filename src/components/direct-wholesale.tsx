"use client";

import { withoutCode } from "@/content/real/codigos";
import { Flag } from "./language-badge";
import { StoreSignature } from "./store-signature";
import { aliases, holder } from "@/content/wholesale-bank";
import { mayorista } from "@/content/politicas";
import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DirectCategory, DirectGroup, DirectQuote } from "@/features/mayorista/directo";
import { DIRECT_DELIVERY_LABEL, DIRECT_DELIVERY_METHODS, type DirectDeliveryMethod } from "@/features/mayorista/directo-cliente";
import { quote, tierFor, type WholesaleRow, type WholesaleRules } from "@/features/mayorista/calc";
import { senaUsdFor } from "@/features/pedidos/etapas";
import { trackMeta } from "@/features/meta/client";
import { wholesaleMetaData } from "@/features/meta/model";
import { formatARS } from "@/lib/format";
import { CopyButton } from "./copy-button";
import { SafeImage } from "./safe-image";
import { WholesalePdfShare } from "./wholesale-pdf-share";
import type { EffectiveRate } from "@/features/fx/convert";

/**
 * Landing mayorista directa: catálogo para reventa con identidad propia (editorial, esmeralda + crema + oro, producto protagonista).
 * Los precios mayoristas se fijan en USD y se muestran en USD; los pesos son una referencia con la cotización de hoy (la seña se transfiere en pesos).
 * Todo lo que se calcula acá es para MOSTRAR mientras la persona elige: al enviar, el servidor vuelve a validar apertura, tramos, mínimo y total.
 * El surtido y los UTM se recuerdan en este navegador solo como comodidad (si el almacenamiento falla, la página funciona igual).
 */
export type DirectCard = {
  productId: string; title: string; code: string | null; group: DirectGroup | null; slim: boolean; language: string; languageName: string; kind: string; kindName: string;
  boosters: number | null; variant: string | null; image: { src: string; alt: string } | null; tiers: WholesaleRow["tiers"]; countsForMinimum: boolean; game?: WholesaleRow["game"];
  collection: string; series: string; seriesOrder: number; category: DirectCategory;
  englishSets?: string | null;
  /** `publicado` se puede comprar; `borrador` y `pendiente` solo aparecen en la vista previa del administrador. */
  priceState: "publicado" | "borrador" | "pendiente";
};
export type HeroPhoto = { src: string; alt: string };
/** `minUsd`: pedido mínimo en USD (centavos), que se SUMA al mínimo de cajas del panel. La venta mayorista es únicamente por encargo. */
type Policy = { cancellation: string; payment: string; pickup: string; senaPercent: number; minUsd: number };

const gameOf=(c:DirectCard)=>c.group?.startsWith("pokemon-")?"pokemon":c.group;
const GROUPS: Array<{ id: DirectGroup; label: string; short: string }> = [
  { id: "pokemon-ja", label: "Pokémon japonés", short: "Pokémon JP" },
  { id: "pokemon-zh", label: "Pokémon chino", short: "Pokémon CN" },
  { id: "one-piece", label: "One Piece", short: "One Piece" },
  { id: "dragon-ball", label: "Dragon Ball", short: "Dragon Ball" },
  { id: "lorcana", label: "Disney Lorcana", short: "Lorcana" },
];
const CATEGORIES: Array<{ id: DirectCategory; label: string; one: string }> = [
  { id: "caja", label: "Cajas de sobres", one: "Caja" },
  { id: "slim", label: "Cajas Slim", one: "Caja Slim" },
  { id: "especial", label: "Especiales y sets", one: "Especial" },
  { id: "sobres", label: "Sobres sueltos", one: "Sobres" },
];
const SAVED = "vas-mayorista-surtido-v1";
const UTM_KEY = "vas-mayorista-utm-v1";
const LAST = "vas-mayorista-ultimo-v1";
const WHATSAPP_DRAFT = "vas-mayorista-whatsapp-v1";
const UTM_FIELDS = ["source", "medium", "campaign", "content", "term"] as const;
type Utm = Partial<Record<(typeof UTM_FIELDS)[number], string>>;
const key = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random().toString(16).slice(2)}`).replace(/-/g, "").padEnd(24, "0");
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string | null) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* opcional */ } },
};
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const usdWhole = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const usdCents = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** «USD 1.240» o «USD 67,30»: los centavos solo cuando existen. */
const usd = (minor: number) => `USD ${(minor % 100 === 0 ? usdWhole : usdCents).format(minor / 100)}`;
/** «Storm Emeralda · Caja de 30 sobres» → formato «Caja de 30 sobres». */
const formatOf = (c: DirectCard) => { const i = c.title.indexOf(" · "); return i >= 0 ? withoutCode(c.title.slice(i + 3)) : c.kindName; };

/** Lee los UTM del enlace (reel, anuncio) y los conserva para esta visita aunque la persona navegue o recargue. */
function useUtm(): Utm {
  const [utm, setUtm] = useState<Utm>({});
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const fromUrl: Utm = {};
    for (const f of UTM_FIELDS) { const v = params.get(`utm_${f}`)?.trim().slice(0, 80); if (v) fromUrl[f] = v; }
    let next = fromUrl;
    if (Object.keys(fromUrl).length) { try { sessionStorage.setItem(UTM_KEY, JSON.stringify(fromUrl)); } catch { /* opcional */ } }
    else { try { next = JSON.parse(sessionStorage.getItem(UTM_KEY) ?? "{}") as Utm; } catch { next = {}; } }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la URL y el almacenamiento solo existen en el navegador
    setUtm(next);
  }, []);
  return utm;
}

type Done = { kind: "pedido"; reference: string; trackingPath: string; whatsappUrl: string | null; whatsappEventId: string | null };
type Errors = Record<string, string>;

export function DirectWholesale({ brand, open, cards, hero, rules, rate10k, policy, preview = false, groupUrl = null, whatsappUrl = null, fx = null }: { fx?: EffectiveRate | null; brand: string; open: boolean; cards: DirectCard[]; hero: HeroPhoto[]; rules: WholesaleRules | null; rate10k: number | null; policy: Policy; preview?: boolean; groupUrl?: string | null; whatsappUrl?: string | null }) {
  const [game, setGame] = useState<string>("todos");
  const [language,setLanguage]=useState("");
  const [category, setCategory] = useState<"todas" | DirectCategory>("todas");
  const [collection, setCollection] = useState("");
  const [search, setSearch] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [loaded, setLoaded] = useState(false);
  const [sheet, setSheet] = useState(false);
  /* Compra: `qty` es el CARRITO (se recuerda en este navegador); cada ficha edita su cantidad directamente. */
  const [checkout, setCheckout] = useState(false);
  const sentRef = useRef(false);
  const [done, setDone] = useState<Done | null>(null);
  const [last, setLast] = useState<{ reference: string; trackingPath: string } | null>(null);
  const utm = useUtm();

  useEffect(() => {
    const ids = new Set(cards.map((c) => c.productId));
    let saved: Record<string, number> = {};
    try { saved = JSON.parse(store.get(SAVED) ?? "{}"); } catch { saved = {}; }
    const clean = Object.fromEntries(Object.entries(saved).filter(([id, n]) => ids.has(id) && Number.isInteger(n) && n > 0 && n <= 10_000));
    let prev: typeof last = null;
    try { const p = JSON.parse(store.get(LAST) ?? "null"); if (p && typeof p.reference === "string" && typeof p.trackingPath === "string" && p.trackingPath.startsWith("/seguimiento/")) prev = p; } catch { prev = null; }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el surtido guardado solo existe en el navegador
    setQty(clean); setLast(prev); setLoaded(true);
    if (location.hash === "#finalizar") {
      try {
        const parked = JSON.parse(sessionStorage.getItem(WHATSAPP_DRAFT) ?? "null");
        if (prev && parked?.reference === prev.reference && typeof parked.whatsappUrl === "string" && parked.whatsappUrl.startsWith("https://wa.me/")) {
          setCheckout(true);
          setDone({ ...prev, kind: "pedido", whatsappUrl: parked.whatsappUrl, whatsappEventId: parked.whatsappEventId ?? null });
        }
      } catch { /* guardado opcional en la pestaña */ }
    }
  }, [cards]);
  useEffect(() => { if (loaded) store.set(SAVED, JSON.stringify(qty)); }, [qty, loaded]);

  const rows: WholesaleRow[] = useMemo(() => cards.map((c) => ({ ...c, slug: "", sku: "" })), [cards]);
  const lines = useMemo(() => cards.filter((c) => (qty[c.productId] ?? 0) > 0).map((c) => ({ productId: c.productId, quantity: qty[c.productId] })), [cards, qty]);
  const trackWhatsapp = (order: Extract<Done, { kind: "pedido" }>) => {
    if (!preview && order.whatsappEventId) {
      trackMeta("WholesaleWhatsAppClick", wholesaleMetaData("directo", lines), order.whatsappEventId, true);
      trackMeta("Lead", { content_ids: lines.map(l => l.productId), content_type: "product", num_items: lines.reduce((total, line) => total + line.quantity, 0) }, "lead:" + order.reference, true);
    }
  };
  const linesKey = JSON.stringify(lines);
  const local = useMemo(() => (rules ? quote(rows, rules, lines, rate10k) : null), [rows, rules, lines, rate10k]);
  const units = lines.reduce((n, l) => n + l.quantity, 0);
  const boxes = lines.reduce((n, l) => (cards.find((c) => c.productId === l.productId)?.countsForMinimum ? n + l.quantity : n), 0);
  const minBoxes = rules?.minBoxes ?? null;
  const missingBoxes = minBoxes !== null ? Math.max(0, minBoxes - boxes) : 0;

  const unitFor = useCallback((c: DirectCard, n: number) => {
    const basis = rules?.combine === "pedido" ? Math.max(units, n) : n;
    return cardTier(c,basis);
  }, [rules, units]);

  /* Cotización del servidor (la que vale): se pide con una pausa breve cada vez que cambia el surtido. */
  const [server, setServer] = useState<{ key: string; quote: DirectQuote } | null>(null);
  const [quoteError, setQuoteError] = useState<{ key: string; text: string } | null>(null);
  const [priceNotice, setPriceNotice] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const selected = JSON.parse(linesKey) as Array<{ productId: string; quantity: number }>;
    if (!selected.length || !open || preview) return;
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/mayorista-directo/cotizar", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(10_000)]), body: JSON.stringify({ lines: selected }) });
        const body = await r.json().catch(() => ({}));
        if (ctl.signal.aborted) return;
        if (!r.ok) setQuoteError({ key: linesKey, text: body?.error?.message ?? "No pudimos verificar los precios." });
        else { setServer({ key: linesKey, quote: body as DirectQuote }); setQuoteError(null); }
      } catch { if (!ctl.signal.aborted) setQuoteError({ key: linesKey, text: "No pudimos verificar los precios. Revisá tu conexión." }); }
    }, 300);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [linesKey, retry, open, preview]);
  const fresh = server?.key === linesKey ? server.quote : null;
  const localUsd = lines.reduce((n, l) => { const c = cards.find((x) => x.productId === l.productId); const t = c ? unitFor(c, l.quantity) : null; return n + (t ? t.unitUsdMinor * l.quantity : 0); }, 0);
  const totalUsd = fresh?.totalUsdMinor ?? localUsd;
  const totalArs = fresh?.totalArsMinor ?? local?.totalArsMinor ?? 0;
  const depositUsd = fresh ? fresh.depositUsdMinor : senaUsdFor(totalUsd, "mayorista");
  const balanceUsd = depositUsd === null ? null : totalUsd - depositUsd;
  const aCotizar = (fresh?.lines ?? local?.lines ?? []).some((l) => l.status === "a_cotizar");
  // Dos mínimos a la vez: las cajas del panel Y el total en USD (evita, por ejemplo, 3 cajas Slim por USD 150). Al enviar decide el servidor.
  const minUsd = rules ? policy.minUsd : null;
  const missingUsd = minUsd !== null ? Math.max(0, minUsd - totalUsd) : 0;
  const missing = missingBoxes > 0 || missingUsd > 0;
  const progress = Math.min(minBoxes ? boxes / minBoxes : 1, minUsd ? totalUsd / minUsd : 1);
  const missingText = faltanText(missingBoxes, missingUsd);
  const reachedText = `Mínimo alcanzado${minBoxes !== null ? `: ${plural(boxes, "caja", "cajas")} y ${usd(totalUsd)}` : ""}`;
  const otherProblems = (fresh?.problems ?? local?.problems ?? []).filter((p) => !/compra mínima es de|pedido mínimo es de/i.test(p));
  const canOrder = Boolean(fresh?.ok) && !missing && lines.length > 0;

  const setLine = useCallback((id: string, n: number) => {
    const v = Math.max(0, Math.min(9999, Math.floor(n) || 0));
    const update = (s: Record<string, number>) => { const next = { ...s }; if (v === 0) delete next[id]; else next[id] = v; return next; };
    setQty(update);
    setPriceNotice(null);
  }, []);

  /** «Agregar al carrito»: suma una unidad; después la ficha muestra la cantidad para ajustarla ahí mismo. */
  const addToCart = useCallback((id: string) => {
    setQty((s) => ({ ...s, [id]: Math.min(9999, (s[id] ?? 0) + 1) }));
    trackMeta("AddToCart", { content_ids: [id], content_type: "product", num_items: 1 });
    setPriceNotice(null);
  }, []);

  /* Checkout: se abre como una pantalla propia (con su entrada en el historial: «atrás» vuelve al catálogo). */
  const openCheckout = useCallback(() => {
    setCheckout(true); setSheet(false); setDone(null); setPriceNotice(null);
    try { history.pushState({ checkout: 1 }, "", "#finalizar"); } catch { /* opcional */ }
    window.scrollTo({ top: 0 });
    trackMeta("InitiateCheckout", {});
  }, []);
  const closeCheckout = useCallback(() => {
    setCheckout(false); setDone(null);
    if (sentRef.current) { sentRef.current = false; setQty({}); }
    try { if (location.hash === "#finalizar") history.back(); } catch { /* opcional */ }
  }, []);
  useEffect(() => {
    const onPop = () => { if (location.hash !== "#finalizar") { setCheckout(false); if (sentRef.current) { sentRef.current = false; setQty({}); setDone(null); } } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /* Panel inferior en celular: bloquea el fondo, Escape lo cierra y el foco entra al panel. */
  const summaryTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!sheet) return;
    const mobile = window.matchMedia("(max-width: 1023px)").matches;
    if (!mobile) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    summaryTitle.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSheet(false); };
    window.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", onKey); };
  }, [sheet]);

  /* Filtros: juego → categoría → colección → búsqueda. Los contadores muestran lo que queda con los filtros anteriores. */
  const gameCards=useMemo(()=>cards.filter(c=>game==="todos" || gameOf(c)===game),[cards,game]);
  const byGame=useMemo(()=>gameCards.filter(c=>!language||c.language===language),[gameCards,language]);
  const byCategory = useMemo(() => byGame.filter((c) => category === "todas" || c.category === category), [byGame, category]);
  const collections = useMemo(() => {
    const out = new Map<string, { series: string; order: number; names: Map<string, { n: number; code: string | null }> }>();
    for (const c of byCategory) {
      const s = out.get(c.series) ?? { series: c.series, order: c.seriesOrder, names: new Map() };
      const prev = s.names.get(c.collection);
      s.names.set(c.collection, { n: (prev?.n ?? 0) + 1, code: prev?.code ?? c.code });
      out.set(c.series, s);
    }
    return [...out.values()].sort((a, b) => a.order - b.order);
  }, [byCategory]);
  const activeCollection = collections.some((s) => s.names.has(collection)) ? collection : "";
  const shown = useMemo(() => byCategory.filter((c) => (!activeCollection || c.collection === activeCollection)
    && (!search.trim() || norm(`${c.title} ${c.collection} ${c.englishSets ?? ""} ${c.code ?? ""} ${c.variant ?? ""} ${c.languageName} ${c.series}`).includes(norm(search.trim())))), [byCategory, activeCollection, search]);
  const sections = useMemo(() => {
    const out: Array<{ series: string; items: DirectCard[] }> = [];
    for (const c of shown) { const s = out.find((x) => x.series === c.series); if (s) s.items.push(c); else out.push({ series: c.series, items: [c] }); }
    return out;
  }, [shown]);
  const groups = [{id:"pokemon",label:"Pokémon"},...GROUPS.slice(2)].filter(g=>cards.some(c=>gameOf(c)===g.id));
  const categories = CATEGORIES.filter((k) => byGame.some((c) => c.category === k.id));
  const index = useMemo(() => new Map(cards.map((c, i) => [c.productId, i + 1])), [cards]);
  const clearFilters = () => { setGame("todos"); setLanguage(""); setCategory("todas"); setCollection(""); setSearch(""); };

  const minText = minBoxes !== null ? `${plural(minBoxes, "caja", "cajas")} y ${usd(policy.minUsd)}` : usd(policy.minUsd);
  const pct = policy.senaPercent;

  return (
    <div className="min-h-screen bg-paper pb-28 text-ink lg:pb-0" data-testid="landing-mayorista">
      {preview && <p className="bg-vermilion px-4 py-2.5 text-center text-sm font-bold text-paper" data-testid="aviso-vista-previa">Vista previa del administrador: incluye precios en borrador y fichas pendientes de cotización. Los clientes solo ven los productos visibles con precio publicado. Desde acá no se puede comprar.</p>}
      {/* Barra superior */}
      <div className="store-mast">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3 px-4 py-2.5 sm:px-8">
          <Link href="/" aria-label="Vasconcelo, inicio"><StoreSignature name={brand} subtitle="Mayoristas" /></Link>
          <nav aria-label="Secciones" className="flex items-center gap-1 text-sm font-semibold">
            {!checkout&&open&&<><a className="hidden px-3 lg:block" href="#catalogo">Catálogo</a><a className="hidden px-3 lg:block" href="#calculadora">Calculadora</a></>}
            <a href="#como-funciona" onClick={()=>{if(checkout)closeCheckout()}} className="hidden min-h-10 items-center px-3 hover:text-gold sm:inline-flex">Cómo funciona</a>
            <a href="#preguntas" className="hidden min-h-10 items-center px-3 hover:text-gold sm:inline-flex">Preguntas</a>
            {last && !done
              ? <Link href={last.trackingPath} className="inline-flex min-h-11 items-center rounded-md border border-gold/60 px-2 text-xs font-bold text-gold" data-testid="ultimo-pedido">Mi pedido {last.reference}</Link>
              : <a href="#preguntas" className="inline-flex min-h-10 items-center px-2 text-xs font-bold sm:hidden">Preguntas</a>}
          </nav>
        </div>
      </div>

      {/* Banner y explicación: se ocultan durante el checkout, que ocupa la pantalla. */}
      {!checkout && <>
      <header className="trade-hero relative overflow-hidden bg-emerald text-paper">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.5] [background:radial-gradient(60%_80%_at_85%_40%,rgba(212,184,114,.28),transparent_60%),repeating-linear-gradient(115deg,rgba(243,240,231,.045)_0_2px,transparent_2px_26px)]" />
        <div className="relative mx-auto grid max-w-[1280px] gap-4 px-4 pb-6 pt-6 sm:px-8 md:grid-cols-[1.05fr_.95fr] md:items-center md:gap-8 md:pb-12 md:pt-12">
          <div className="min-w-0">
            <p className="eyebrow text-gold">Distribución mayorista en Argentina</p>
            <h1 className="display mt-2 text-[clamp(2.9rem,13vw,4.6rem)] leading-[1.02] md:text-[clamp(3.2rem,5.6vw,5rem)]">
              <span className="block">Cajas de TCG</span>
              <span className="block text-gold">por mayor</span>
            </h1>
            <p className="mt-4 max-w-xl text-[1.05rem] leading-snug text-paper/90 sm:text-lg">Armá tu surtido de Pokémon, One Piece y Dragon Ball. Combiná <b>{minText}</b> como mínimo y reservá con el <b>{pct}%</b>.</p>
            <p className="trade-notice" data-testid="solo-por-encargo"><b>Solo por encargo.</b> {mayorista.delay.text} desde {mayorista.delay.from}.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="#catalogo" className="inline-flex min-h-13 items-center justify-center gap-2 rounded-lg bg-gold px-4 text-sm font-extrabold text-ink shadow-[0_5px_0_rgba(0,0,0,.28)] transition hover:-translate-y-0.5 hover:bg-paper" data-testid="cta-catalogo">Ver cajas y precios <span aria-hidden="true">→</span></a>
              <a href={open?"#calculadora":"#como-funciona"} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-paper/40 px-3 text-sm font-bold hover:bg-paper/10">{open?"Calcular ganancia":"Cómo comprar"}</a>
            </div>

          </div>
          {hero.length >= 2 && (
            <div className="trade-art relative mx-auto w-full max-w-[560px]" aria-hidden="true">
              {/* Góndola: las cajas apoyadas sobre una misma base, con un leve solapamiento. */}
              <div className="relative flex h-[150px] items-end justify-center sm:h-[230px] md:h-[clamp(220px,24vw,320px)]">
                {hero.map((h, i) => {
                  const tilt = ["-rotate-[4deg]", "rotate-[2deg]", "-rotate-[2deg]", "rotate-[4deg]"][i];
                  const z = ["z-10", "z-30", "z-20", "z-10"][i];
                  const height = ["h-[78%]", "h-[100%]", "h-[86%]", "h-[70%]"][i];
                  return (
                    <div key={h.src} className={`relative ${height} ${z} ${tilt} ${i ? "-ml-[7%]" : ""} w-[30%] origin-bottom drop-shadow-[0_16px_18px_rgba(0,0,0,.5)]`}>
                      <SafeImage src={h.src} alt="" fill sizes="(min-width: 768px) 200px, 120px" className="object-contain object-bottom" priority fallback={<span className="block h-full w-full" />} />
                    </div>
                  );
                })}
              </div>
              <div className="absolute top-0 right-0 z-40 grid aspect-square w-[26%] rotate-12 place-content-center rounded-full bg-gold text-center text-xs font-bold text-ink shadow-lg">Reservá con<b className="display text-3xl sm:text-5xl">{pct}%</b>del total</div>
              <div className="relative -mt-1 h-3 rounded-full bg-[radial-gradient(closest-side,rgba(0,0,0,.45),transparent)]" />
              <div className="mx-auto h-[3px] w-[92%] rounded-full bg-gold/70" />
            </div>
          )}
        </div>
        {/* Datos clave, numerados */}
        <dl className="trade-facts" data-testid="datos-clave">
          {[
            ["Mínimo", minText, "Combiná distintos juegos"],
            ["Precios finales", "En dólares", "Importación incluida"],
            ["Seña", `${pct}% del total`, "Por transferencia"],
            ["Entrega", "A todo el país", "Envío local aparte"],
          ].map(([k, v, d], i) => (
            <div key={k} className="min-w-0">
              <dt className="eyebrow text-[.6rem] text-gold"><span className="sr-only">0{i + 1}</span>{k}</dt>
              <dd className="my-1 text-base font-extrabold leading-tight lg:text-lg">{v}</dd>
              <dd className="text-xs text-paper/75">{d}</dd>
            </div>
          ))}
        </dl>
      </header>

      {open && <Resale cards={cards} qty={qty} units={units} combined={rules?.combine==="pedido"} preview={preview} add={(id,n)=>{
        setLine(id,(qty[id]??0)+n);
        trackMeta("AddToCart",{content_ids:[id],content_type:"product",num_items:n});
        document.getElementById("catalogo")?.scrollIntoView();
      }}/>}
      {open && <TradeHelp questions={faq({minText,pct,policy})} group={groupUrl} />}
      </>}

      {open && checkout ? (
        <main id="finalizar" className="mx-auto max-w-[1100px] px-4 pb-16 pt-6 sm:px-8 lg:pt-10" data-testid="checkout-directo">
          <button type="button" onClick={closeCheckout} className="min-h-11 text-sm font-bold underline" data-testid="volver-catalogo">← {done ? "Volver al catálogo" : "Seguir comprando"}</button>
          <h2 className="display mt-2 text-[clamp(2.2rem,8vw,3.6rem)] normal-case leading-none">{done ? "Enviá tu pedido." : "Finalizar compra."}</h2>
          <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
            <div className="min-w-0 rounded-2xl bg-emerald p-5 text-paper sm:p-6">
              {done && done.kind === "pedido" ? <OrderDone done={done} onWhatsapp={() => trackWhatsapp(done)} />
                : <CheckoutForm preview={preview} lines={lines} expectedTotal={fresh?.totalArsMinor ?? null} expectedTotalUsd={fresh?.totalUsdMinor ?? null} canOrder={canOrder} utm={utm} pickup={policy.pickup}
                    onStale={(q) => { setServer({ key: linesKey, quote: q }); setPriceNotice(`Cambió un precio. El total actualizado es ${usd(q.totalUsdMinor)}. Revisalo y volvé a enviar.`); }}
                    onDone={(d) => {
                      setDone(d);
                      store.set(SAVED, null); sentRef.current = true; // el carrito guardado se borra ya; en pantalla se vacía al salir del checkout (mientras, el resumen muestra lo enviado)
                      const recent = { reference: d.reference, trackingPath: d.trackingPath };
                      setLast(recent);
                      store.set(LAST, JSON.stringify(recent));
                      try { sessionStorage.setItem(WHATSAPP_DRAFT, JSON.stringify(d)); } catch { /* guardado opcional en la pestaña */ }
                      window.scrollTo({ top: 0 });
                      // El pedido se cierra por WhatsApp: se abre el chat con el resumen en esta misma pestaña (funciona también dentro de Instagram).
                      // Al volver, la página muestra el pedido y el botón para reintentar.
                      if (d.whatsappUrl && !preview) {
                        trackWhatsapp(d);
                        const url = d.whatsappUrl;
                        window.setTimeout(() => window.location.assign(url), 250);
                      }
                    }} />}
            </div>
            <section aria-labelledby="checkout-resumen" className="min-w-0 rounded-2xl bg-white p-5 ring-1 ring-ink/10 lg:sticky lg:top-4" data-testid="checkout-resumen">
              <h3 id="checkout-resumen" className="display text-2xl normal-case">Resumen del pedido</h3>
              {lines.length === 0 ? <p className="mt-3 text-sm text-ink/70">No hay productos en este pedido. <button type="button" onClick={closeCheckout} className="font-bold underline">Volver al catálogo</button></p> : (
                <ul className="mt-2 divide-y divide-ink/10" aria-label="Productos del pedido">
                  {lines.map((l) => {
                    const c = cards.find((x) => x.productId === l.productId)!;
                    const ql = (fresh?.lines ?? local?.lines ?? []).find((x) => x.productId === l.productId);
                    const unitUsd = ql?.unitUsdMinor ?? unitFor(c, l.quantity)?.unitUsdMinor ?? null;
                    return (
                      <li key={l.productId} className="flex gap-3 py-3" data-testid="linea-checkout">
                        <span className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-paper-2" data-testid="foto-checkout">
                          {c.image ? <SafeImage src={c.image.src} alt={c.image.alt} fill sizes="64px" className="object-contain p-1" fallback={<span className="block h-full w-full" />} /> : <span className="grid h-full place-items-center text-[.6rem] text-ink/60">Sin foto</span>}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold leading-tight [overflow-wrap:anywhere]">{c.collection}{c.code ? <span className="ml-1 font-mono text-xs text-emerald">{c.code}</span> : null}</p>
                          <p className="text-xs text-ink/65">{formatOf(c)} · {c.languageName}</p>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            {done ? <span className="text-sm font-semibold">× {l.quantity}</span> : <Stepper value={l.quantity} label={c.title} onChange={(v) => setLine(l.productId, v)} />}
                            <p className="text-right tabular-nums"><b className="block">{unitUsd != null ? usd(unitUsd * l.quantity) : "A cotizar"}</b>{unitUsd != null && <span className="text-xs text-ink/60">{usd(unitUsd)} c/u</span>}</p>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {minUsd !== null && lines.length > 0 && <p className={`mt-2 text-sm font-bold ${missing ? "text-vermilion" : "text-emerald"}`} data-testid="checkout-minimo">{missing ? `${missingText}: sumá más cantidad o volvé al catálogo.` : reachedText}</p>}
              {lines.length > 0 && <dl className="mt-3 space-y-1.5 border-t border-ink/15 pt-3 text-sm" data-testid="checkout-totales">
                <div className="flex items-baseline justify-between gap-4"><dt className="font-bold">Total{aCotizar ? " (sin lo que va a cotizar)" : ""}</dt><dd className="text-2xl font-extrabold tabular-nums text-emerald" data-testid="checkout-total">{usd(totalUsd)}</dd></div>
                {totalArs > 0 && <div className="flex justify-end text-xs text-ink/60"><span>≈ {formatARS(totalArs)} con la cotización de hoy</span></div>}
                <div className="flex items-baseline justify-between gap-4"><dt>Seña para reservar ({pct}%)</dt><dd className="font-extrabold tabular-nums" data-testid="checkout-sena">{depositUsd === null ? "—" : usd(depositUsd)}</dd></div>
                <div className="flex items-baseline justify-between gap-4"><dt>Saldo al recibir</dt><dd className="font-bold tabular-nums">{balanceUsd === null ? "—" : usd(balanceUsd)}</dd></div>
                <div className="flex items-baseline justify-between gap-4"><dt>Envío</dt><dd className="font-bold">Se cotiza aparte</dd></div>
                <p className="border-t border-ink/15 pt-2 text-sm" data-testid="checkout-demora">Tarda de <b>{mayorista.delay.text}</b> desde {mayorista.delay.from}.</p>
              </dl>}
              {lines.length > 0 && !fresh && quoteError?.key !== linesKey && <p role="status" className="mt-2 text-xs text-ink/60">Verificando precios…</p>}
              {quoteError?.key === linesKey && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion">{quoteError.text} <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></p>}
              {priceNotice && <p role="alert" className="mt-3 rounded-xl bg-gold px-3 py-2 text-sm font-bold text-ink" data-testid="aviso-precio">{priceNotice}</p>}
              {lines.length > 0 && otherProblems.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-vermilion">{otherProblems.map((p) => <li key={p}>{p}</li>)}</ul>}
            </section>
          </div>
        </main>
      ) : !open ? (
        <main className="mx-auto max-w-2xl px-4 py-10 sm:px-8" data-testid="landing-cerrada">
          <h2 className="display text-4xl normal-case">El catálogo mayorista se está actualizando.</h2>
          <p className="mt-3 text-lg text-ink/80">Por ahora no hay precios publicados. {whatsappUrl ? "Escribinos por WhatsApp desde el botón verde y te pasamos la lista." : "Volvé a entrar en unos días."}</p>
        </main>
      ) : (
        <main id="catalogo" className="mx-auto grid max-w-[1280px] scroll-mt-2 gap-6 px-4 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:pt-12">
          <section aria-labelledby="catalogo-titulo" className="min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <h2 id="catalogo-titulo" className="display text-[clamp(2.2rem,8vw,4rem)] normal-case">El catálogo mayorista.</h2>
              <p className="text-sm text-ink/70">{plural(cards.length, "producto", "productos")} · precios por unidad en USD</p>
            </div>
            {!preview && fx && <WholesalePdfShare catalog={{ rows: cards, fx, minBoxes: rules?.minBoxes, minUsdMinor: policy.minUsd }} />}

            {/* Filtros: juego, categoría, colección y búsqueda */}
            <div className="sticky top-0 z-20 -mx-4 mt-3 border-b border-ink/10 bg-paper/95 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8 lg:mx-0 lg:px-0">
              <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]" role="group" aria-label="Juego e idioma">
                {[{ id: "todos" as const, label: "Todo", short: "Todo" }, ...groups].map((g) => {
                  const n = g.id === "todos" ? cards.length : cards.filter((c) => gameOf(c) === g.id).length;
                  return (
                    <button key={g.id} type="button" aria-pressed={game === g.id} onClick={() => { setGame(g.id); setLanguage(""); setCategory("todas"); setCollection(""); }}
                      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-bold ring-1 transition ${game === g.id ? "bg-ink text-paper ring-ink" : "bg-white text-ink ring-ink/20 hover:ring-ink/50"}`} data-testid={`filtro-${g.id}`}>
                      {g.label}<span className={`text-xs tabular-nums ${game === g.id ? "text-gold" : "text-ink/50"}`}>{n}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Idioma">
              <b>Idioma</b>{[["","Todos"],...new Map(gameCards.map(c=>[c.language,c.languageName]))].map(([id,name])=><button key={id} type="button" className="min-h-10 rounded-full border border-ink/20 px-3 aria-pressed:bg-emerald aria-pressed:text-white" aria-pressed={language===id} onClick={()=>{setLanguage(id);setCollection("");setCategory("todas")}}>{name}</button>)}
            </div>
            <div className="mt-2" data-testid="filtros-mayorista">
              {categories.length > 1 && (
                <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Categoría de producto">
                  {[{ id: "todas" as const, label: "Todas", one: "" }, ...categories].map((k) => {
                    const n = k.id === "todas" ? byGame.length : byGame.filter((c) => c.category === k.id).length;
                    return (
                      <button key={k.id} type="button" aria-pressed={category === k.id} onClick={() => { setCategory(k.id); setCollection(""); }}
                        className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md border px-3 text-[.82rem] font-bold transition ${category === k.id ? "border-emerald bg-emerald text-paper" : "border-ink/20 bg-transparent hover:border-ink/50"}`} data-testid={`categoria-${k.id}`}>
                        {k.label}<span className={`text-xs tabular-nums ${category === k.id ? "text-gold" : "text-ink/50"}`}>{n}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="sr-only" htmlFor="coleccion-mayorista">Colección</label>
                <select id="coleccion-mayorista" value={activeCollection} onChange={(e) => setCollection(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-ink/25 bg-white px-2 text-[.9rem] font-semibold sm:px-3 sm:text-base" data-testid="filtro-coleccion">
                  <option value="">Todas las colecciones</option>
                  {collections.map((s) => (
                    <optgroup key={s.series} label={s.series}>
                      {[...s.names.entries()].map(([name, v]) => <option key={`${s.series}-${name}`} value={name}>{v.code ? `${v.code} · ` : ""}{name} ({v.n})</option>)}
                    </optgroup>
                  ))}
                </select>
                <label htmlFor="buscar-mayorista" className="sr-only">Buscar por nombre o código</label>
                <input id="buscar-mayorista" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar: OP-14, Slim…" className="min-h-11 w-full min-w-0 rounded-lg border border-ink/25 bg-white px-3 text-base" />
              </div>
            </div>

            <p className="mt-4 rounded-lg border-l-4 border-gold bg-white px-4 py-3 text-sm" data-testid="aviso-combinar"><b>Combiná colecciones y juegos.</b> El mínimo es de {minText} en total{rules?.combine === "pedido" ? "; todas las unidades suman para el precio por cantidad" : ""}. Las cajas Slim cuentan como caja; los sobres sueltos y los especiales no suman cajas, pero sí al total en USD. Es <b>únicamente por encargo</b>: no hay stock para entrega inmediata.</p>
            <p role="status" className="mt-3 text-sm text-ink/70">{plural(shown.length, "producto", "productos")}{shown.length !== cards.length && <> · <button type="button" onClick={clearFilters} className="font-bold underline">Ver todo</button></>}</p>

            <div data-testid="catalogo-mayorista-directo">
              {sections.map((s) => (
                <section key={s.series} aria-label={s.series} className="mt-6 first:mt-3">
                  <div className="flex items-baseline gap-3 border-b-2 border-ink pb-1.5">
                    <h3 className="display text-[1.55rem] normal-case leading-none">{s.series}</h3>
                    <span className="text-xs font-semibold tabular-nums text-ink/60">{plural(s.items.length, "producto", "productos")}</span>
                  </div>
                  <ul className="mt-3 grid" data-testid="grilla-mayorista">
                    {s.items.map(c => {
                      const n = qty[c.productId] ?? 0;
                      return <TradeCard key={c.productId} c={c} n={n} number={index.get(c.productId) ?? 0}
                        basis={rules?.combine==="pedido" ? Math.max(n,units) : n}
                        preview={preview} setLine={setLine} addToCart={addToCart} />;
                    })}
                  </ul>
                </section>
              ))}
              {shown.length === 0 && <p className="mt-4 rounded-xl bg-white p-6 text-center text-ink/70">No hay productos con esos filtros. <button type="button" onClick={clearFilters} className="font-bold underline">Ver todo el catálogo</button></p>}
            </div>
            <p className="mt-6 text-xs text-ink/70">Precios mayoristas por unidad en USD. El carrito aplica el tramo publicado según la cantidad. Te confirmamos disponibilidad y monto antes de transferir.</p>
          </section>

          <aside aria-labelledby="resumen-titulo" data-testid="resumen-directo" data-open={sheet ? "true" : "false"}
            className={`${sheet ? "fixed inset-x-0 bottom-0 z-50 flex" : "hidden"} max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl bg-emerald text-paper shadow-[0_-12px_40px_rgba(0,0,0,.35)] lg:sticky lg:top-4 lg:z-auto lg:flex lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:rounded-2xl lg:shadow-none`}
            role={sheet ? "dialog" : undefined} aria-modal={sheet ? true : undefined}>
            <div className="flex items-center justify-between gap-3 border-b border-paper/15 px-5 py-4">
              <h2 id="resumen-titulo" ref={summaryTitle} tabIndex={-1} className="display text-3xl normal-case outline-none">Tu carrito</h2>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setSheet(false)} className="grid h-11 w-11 place-items-center rounded-full bg-paper/10 text-xl lg:hidden" aria-label="Cerrar resumen">×</button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              {<>
                  {lines.length === 0 ? <p className="text-paper/85" data-testid="resumen-vacio">Tu carrito está vacío. Sumá cajas desde el catálogo y combiná juegos e idiomas.</p> : (
                    <ul className="divide-y divide-paper/15" aria-label="Productos elegidos">
                      {lines.map((l) => {
                        const c = cards.find((x) => x.productId === l.productId)!;
                        const ql = (fresh?.lines ?? local?.lines ?? []).find((x) => x.productId === l.productId);
                        const unitUsd = ql?.unitUsdMinor ?? unitFor(c, l.quantity)?.unitUsdMinor ?? null;
                        return (
                          <li key={l.productId} className="py-3" data-testid="linea-resumen">
                            <div className="flex items-center gap-3">
                              <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-paper" data-testid="foto-resumen">
                                {c.image ? <SafeImage src={c.image.src} alt={c.image.alt} fill sizes="56px" className="object-contain p-1" fallback={<span className="block h-full w-full" />} /> : <span className="grid h-full place-items-center text-[.6rem] text-ink/60">Sin foto</span>}
                              </span>
                              <div className="min-w-0">
                                <p className="text-sm font-bold leading-tight [overflow-wrap:anywhere]">{c.collection}{c.code ? <span className="ml-1 font-mono text-xs text-gold">{c.code}</span> : null}</p>
                                <p className="text-xs text-paper/70">{formatOf(c)} · {c.languageName}</p>
                              </div>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-3">
                              <Stepper value={l.quantity} label={c.title} onChange={(v) => setLine(l.productId, v)} dark />
                              <p className="text-right tabular-nums"><b className="block text-base text-gold">{unitUsd != null ? usd(unitUsd * l.quantity) : "A cotizar"}</b>{unitUsd != null && <span className="text-xs text-paper/75">{usd(unitUsd)} c/u</span>}</p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {minUsd !== null && (
                    <div className="mt-4" data-testid="progreso-minimo">
                      <div className="h-2 overflow-hidden rounded-full bg-paper/15" aria-hidden="true"><div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.min(100, progress * 100)}%` }} /></div>
                      <p className={`mt-2 text-sm font-bold ${missing ? "text-gold" : "text-paper"}`} data-testid="faltan-minimo">{missing ? missingText : reachedText}</p>
                    </div>
                  )}
                  {lines.length > 0 && <dl className="mt-4 space-y-2 border-t border-paper/15 pt-4 text-sm" data-testid="totales-directo">
                    {fresh && fresh.promotionDiscountMinor > 0 && <div className="flex justify-between gap-4"><dt>Promociones</dt><dd className="tabular-nums">−{formatARS(fresh.promotionDiscountMinor)}</dd></div>}
                    <div className="flex items-baseline justify-between gap-4"><dt className="font-bold">Total estimado{aCotizar ? " (sin lo que va a cotizar)" : ""}</dt><dd className="text-2xl font-extrabold tabular-nums text-gold" data-testid="total-estimado">{usd(totalUsd)}</dd></div>
                    {totalArs > 0 && <div className="flex justify-end text-xs text-paper/70"><span data-testid="total-pesos">≈ {formatARS(totalArs)} con la cotización de hoy</span></div>}
                    <div className="flex items-baseline justify-between gap-4"><dt>Seña al confirmar ({pct}%)</dt><dd className="text-lg font-extrabold tabular-nums text-gold" data-testid="sena-estimada">{depositUsd === null ? "—" : usd(depositUsd)}</dd></div>
                    <div className="flex items-baseline justify-between gap-4"><dt>Saldo al recibir</dt><dd className="font-bold tabular-nums" data-testid="saldo-estimado">{balanceUsd === null ? "—" : usd(balanceUsd)}</dd></div>
                    <div className="flex items-baseline justify-between gap-4"><dt>Envío</dt><dd className="font-bold">A confirmar</dd></div>
                  </dl>}
                  {lines.length > 0 && <p className="mt-3 text-sm" data-testid="demora-carrito">Tarda de <b>{mayorista.delay.text}</b> desde {mayorista.delay.from}.</p>}
                  {lines.length > 0 && <p className="mt-3 rounded-lg bg-paper/10 px-3 py-2 text-xs text-paper/90" data-testid="aclaracion-sena"><b className="text-gold">Seña del {pct}% por transferencia.</b> Se paga cuando te confirmamos disponibilidad y monto. Se descuenta del total; el envío se cotiza aparte. <a href="#preguntas" onClick={() => setSheet(false)} className="font-bold underline">Más sobre la seña</a></p>}
                  {lines.length > 0 && !fresh && quoteError?.key !== linesKey && <p role="status" className="mt-2 text-xs text-paper/80">Verificando precios…</p>}
                  {quoteError?.key === linesKey && <p role="alert" className="mt-2 text-sm font-semibold text-vermilion-bright">{quoteError.text} <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>Reintentar</button></p>}
                  {priceNotice && <p role="alert" className="mt-3 rounded-xl bg-gold px-3 py-2 text-sm font-bold text-ink" data-testid="aviso-precio">{priceNotice}</p>}
                  {lines.length > 0 && otherProblems.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-vermilion-bright">{otherProblems.map((p) => <li key={p}>{p}</li>)}</ul>}
                  <div className="mt-5 grid gap-2">
                        <button type="button" disabled={lines.length === 0 || preview || missing} aria-describedby={missing ? "falta-minimo" : undefined} onClick={openCheckout} className="min-h-13 rounded-lg bg-gold px-5 text-base font-extrabold text-ink disabled:cursor-not-allowed disabled:opacity-45" data-testid="ir-pedido">{lines.length > 0 && missing ? `Hacer pedido · ${missingText.charAt(0).toLowerCase()}${missingText.slice(1)}` : "Hacer pedido"}</button>
                        {lines.length > 0 && missing && <p id="falta-minimo" className="text-center text-xs text-paper/80" data-testid="falta-minimo">El pedido se habilita con {minText}.{whatsappUrl ? " ¿Dudas? Escribinos por WhatsApp desde el botón verde." : ""}</p>}
                      </div>
                </>}
            </div>
          </aside>
        </main>
      )}

      {!checkout && <>
      {/* Cómo funciona y la seña */}
      <section id="como-funciona" aria-labelledby="como-titulo" className="scroll-mt-2 border-b border-ink/10 bg-paper">
        <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-8 md:py-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="como-titulo" className="display text-[clamp(2rem,7vw,3.4rem)] normal-case">Cómo es el pedido</h2>
            <p className="text-sm font-semibold text-emerald">Sin cuenta · Coordinamos por WhatsApp</p>
          </div>
          <ol className="mt-6 grid gap-px overflow-hidden rounded-xl border border-ink/15 bg-ink/15 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Armá el surtido", `Elegí cajas de distintas colecciones y juegos. El mínimo es de ${minText} en total.`],
              ["Finalizá la compra", "Dejás tu nombre, tu teléfono y elegís envío, retiro o punto de encuentro. La dirección y el horario se coordinan por WhatsApp."],
              [`Reservá con el ${pct}%`, `Te confirmamos disponibilidad y monto por WhatsApp. Recién ahí transferís la seña y subís el comprobante desde tu seguimiento.`],
              ["Pagá el resto al recibir", `El ${100 - pct}% restante se paga cuando llega el pedido, antes del envío o al retirar.`],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-4 bg-white p-4 sm:block sm:p-5">
                <p className="display w-12 shrink-0 text-[2.6rem] leading-none text-transparent [-webkit-text-stroke:1.5px_var(--color-emerald)] sm:w-auto sm:text-5xl">0{i + 1}</p>
                <div><p className="text-base font-extrabold sm:mt-3 sm:text-lg">{t}</p>
                <p className="mt-0.5 text-sm text-ink/75 sm:mt-1">{d}</p></div>
              </li>
            ))}
          </ol>
          <div className="deposit-panel" data-testid="explicacion-sena">
            <div><h3 className="display text-3xl text-gold">Cómo funciona la seña</h3>
              <p>El {pct}% se descuenta del total confirmado. Transferí en pesos con la cotización del día de la confirmación y subí el comprobante al seguimiento para que lo revisemos.</p>
            </div>
            <div className="deposit-example">
              <p>Ejemplo de pedido <strong>USD 1.000</strong></p>
              <div aria-hidden="true" style={{background: "linear-gradient(to right,#edcc81 "+pct+"%,#ffffff40 "+pct+"%)"}}/>
              <dl><div><dt>Seña en pesos</dt><dd>USD {pct*10}</dd></div><div><dt>Saldo al recibir</dt><dd>USD {1000-pct*10}</dd></div></dl>
            </div>
          </div>
        </div>
      </section>
      </>}
      {/* Preguntas frecuentes */}
      <section id="preguntas" aria-labelledby="faq-titulo" className="mt-12 scroll-mt-2 border-t border-ink/10 bg-white">
        <div className="mx-auto grid max-w-[1280px] gap-6 px-4 py-10 sm:px-8 md:grid-cols-[.8fr_1.2fr] md:gap-12 md:py-14">
          <div>
            <p className="eyebrow text-vermilion">Preguntas frecuentes</p>
            <h2 id="faq-titulo" className="display mt-2 text-[clamp(2.2rem,8vw,3.8rem)] normal-case">Antes de pedir.</h2>
            {whatsappUrl && <p className="mt-3 text-ink/75">¿No encontrás tu respuesta? Escribinos por WhatsApp desde el botón verde de la esquina, aunque todavía no llegues al mínimo.</p>}
          </div>
          <div className="divide-y divide-ink/10 border-y border-ink/10" data-testid="faq">
            {faq({ minText, pct, policy }).map(([q, a], i) => (
              <details key={q} className="group py-1" open={i === 0}>
                <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-4 py-2 text-base font-extrabold [&::-webkit-details-marker]:hidden">
                  <span>{q}</span>
                  <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-paper-2 text-lg transition group-open:rotate-45">+</span>
                </summary>
                <div className="pb-4 pr-10 text-[.95rem] leading-relaxed text-ink/80">{a}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {open && !sheet && !checkout && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-2 lg:hidden" data-bottom-bar>
          <button type="button" onClick={() => setSheet(true)} className="flex w-full items-center gap-3 rounded-2xl bg-emerald py-2.5 pl-2.5 pr-3.5 text-left text-paper shadow-[0_10px_30px_rgba(11,64,50,.45)] ring-1 ring-gold/25" data-testid="barra-resumen" aria-label={`Ver carrito: ${plural(boxes, "caja", "cajas")}${lines.length ? `, total ${usd(totalUsd)}` : ""}`}>
            <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-paper/10" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg>
              {boxes > 0 && <span key={boxes} className="trade-added absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-gold px-1 text-[.68rem] font-extrabold tabular-nums text-ink">{boxes}</span>}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm font-bold">{lines.length ? (minBoxes !== null ? `${Math.min(boxes, minBoxes)} de ${plural(minBoxes, "caja", "cajas")}` : plural(boxes, "caja", "cajas")) : "Tu carrito está vacío"}</span>
                {lines.length > 0 && <b className="shrink-0 text-base tabular-nums text-gold">{usd(totalUsd)}</b>}
              </span>
              {minUsd !== null && <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-paper/15"><span className="block h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.min(100, progress * 100)}%` }} /></span>}
              <span className="mt-1 flex items-center justify-between gap-2 text-[.72rem] text-paper/80">
                <span className="min-w-0 leading-tight">{lines.length ? (missing ? missingText : "Mínimo alcanzado") : `Mínimo ${minText}`}</span>
                <span className="shrink-0 font-semibold text-paper">Ver carrito ›</span>
              </span>
            </span>
          </button>
        </div>
      )}
      {open && !sheet && <BackToTop raised={!checkout} />}
      {whatsappUrl && !sheet && !preview && <WhatsAppBubble href={whatsappUrl} raised={open && !checkout} />}
      {sheet && <button type="button" aria-label="Cerrar resumen" onClick={() => setSheet(false)} className="fixed inset-0 z-40 bg-ink/50 lg:hidden" tabIndex={-1} />}

      <footer className="bg-ink px-4 py-8 text-center text-xs text-paper/70 sm:px-8">
        <p className="display text-2xl italic text-paper">{brand}</p>
        <p className="mt-1">Venta mayorista únicamente por encargo, con mínimo de {minText} en total. Precios en USD sujetos a confirmación de disponibilidad.</p>
      </footer>
    </div>
  );
}

/** Preguntas frecuentes: solo reglas ya definidas por el dueño (mínimo, seña, saldo, entrega, pagos, cancelación). Lo no definido no se promete. */
function faq({ minText, pct, policy }: { minText: string; pct: number; policy: Policy }): Array<[string, React.ReactNode]> {
  return [
    ["¿Qué incluye el precio?", "Los precios finales incluyen la importación. El envío local hasta tu domicilio se cotiza aparte."],
    ["¿Puedo combinar juegos e idiomas?", "Sí. Las cajas Slim también cuentan para el mínimo de cajas. Los sobres sueltos y productos especiales solo suman al importe."],
    ["¿Cómo sigo mi pedido?", "Con tu enlace privado podés ver el estado del pedido, consultar pagos y subir comprobantes."],
    ["¿Qué es la seña y cuándo la pago?", <>Es el <b>{pct}% del total</b> y reserva tu pedido. Primero te confirmamos disponibilidad y monto por WhatsApp; recién ahí ves en tu seguimiento la seña exacta en pesos, el alias y el titular, y <b>subís el comprobante desde tu seguimiento</b>. La seña queda confirmada cuando vemos la transferencia acreditada: mientras tanto, el pago está en revisión.</>],
    ["¿La seña se suma al precio?", <>No. Se <b>descuenta del total</b>. Ejemplo: en un pedido de USD 1.000 pagás USD 100 de seña (en pesos) al confirmar y USD 900 al recibir.</>],
    ["¿Por qué los precios están en dólares? ¿Cómo pago?", <>Los precios mayoristas se fijan en USD. Pagás <b>en pesos</b>: la seña se calcula con la cotización del día en que confirmamos tu pedido y queda a la vista en tu seguimiento. {policy.payment}</>],
    ["¿Cuándo pago el resto?", <>El {100 - pct}% restante, cuando el pedido llega: antes del envío o al retirarlo. Te avisamos el importe en tu seguimiento.</>],
    ["¿Hay stock para entrega inmediata?", <>No. La venta mayorista es <b>únicamente por encargo</b>: con la seña confirmada pedimos tu surtido al proveedor y te avisamos en tu seguimiento cuando llega.</>],
    ["¿Cuál es la compra mínima?", <><b>{minText} en total</b>: hacen falta las dos cosas (por ejemplo, 3 cajas Slim que no llegan a USD 300 no alcanzan). Se pueden <b>combinar colecciones, idiomas y juegos</b> (Pokémon japonés y chino, One Piece y Dragon Ball). Las cajas Slim cuentan como caja; los sobres sueltos y los productos especiales no suman cajas, pero sí al total en USD.</>],
    ["¿Cuánto tarda?", <>Tarda de <b>{mayorista.delay.text}</b> desde {mayorista.delay.from}.</>],
    ["¿Cómo recibo el pedido?", <>Elegís una de tres opciones al finalizar: <b>envío a domicilio</b> (el costo se cotiza aparte y lo ves en tu seguimiento), <b>retirar el pedido</b> en {policy.pickup} o un <b>punto de encuentro en CABA</b>. La dirección, el lugar y el horario exactos se coordinan por WhatsApp.</>],
    ["¿Puedo cancelar? ¿Me devuelven la seña?", <>{policy.cancellation} Si el paquete se pierde o un problema nos impide cumplir el pedido, se reintegra la seña.</>],
    ["¿Necesito una cuenta?", <>No. Dejás tu nombre, tu teléfono y cómo recibís el pedido. Te damos un <b>enlace privado de seguimiento</b> para ver el estado, pagar la seña y subir el comprobante: guardalo y no lo compartas.</>],
    ["¿Hay precio por cantidad?", <>Los tramos por cantidad aparecen en cada ficha. Al agregar unidades, el carrito aplica el precio que corresponda. El último tramo sigue vigente para cantidades mayores.</>],
  ];
}

function Stepper({ value, label, onChange, dark = false, compact = false }: { value: number; label: string; onChange: (n: number) => void; dark?: boolean; compact?: boolean }) {
  const size = compact ? "h-10 w-7 sm:h-11 sm:w-10" : "h-11 w-11";
  const btn = `grid ${size} shrink-0 place-items-center rounded-lg ${compact ? "text-base sm:text-xl" : "text-xl"} font-extrabold ${dark ? "bg-paper/15 text-paper" : "bg-emerald text-paper"} disabled:opacity-40`;
  return (
    <div className={`flex items-center ${compact ? "w-full min-w-0 justify-between gap-0.5 sm:gap-1" : "gap-1.5"}`} role="group" aria-label={`Cantidad de ${label}`}>
      <button type="button" className={btn} onClick={() => onChange(value - 1)} disabled={value <= 0} aria-label={`Quitar una unidad de ${label}`}>−</button>
      <input inputMode="numeric" pattern="[0-9]*" value={value || ""} placeholder="0" onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 4)))}
        aria-label={`Cantidad de ${label}`} className={`${compact ? "h-10 w-0 min-w-0 flex-1 text-sm sm:h-11 sm:text-lg" : "h-11 w-14 text-lg"} rounded-lg text-center font-extrabold tabular-nums ${dark ? "bg-paper text-ink" : "border border-ink/25 bg-white"}`} />
      <button type="button" className={btn} onClick={() => onChange(value + 1)} aria-label={`Sumar una unidad de ${label}`}>+</button>
    </div>
  );
}

const field = "mt-1 block min-h-12 w-full rounded-lg border-0 bg-paper px-3 text-base text-ink placeholder:text-ink/50 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-vermilion-bright";
const lab = "block text-[.72rem] font-bold uppercase tracking-[.12em] text-paper/85";

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: React.ReactNode }) {
  return <div><label htmlFor={id} className={lab}>{label}</label>{children}{error && <p id={`${id}-err`} className="mt-1 text-sm font-semibold text-vermilion-bright">{error}</p>}</div>;
}

async function post(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> & { error?: { code?: string; message?: string; details?: unknown } } }> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}
const errorsFrom = (details: unknown): Errors => Array.isArray(details) ? Object.fromEntries(details.filter((d) => d && typeof d.path === "string").map((d) => [d.path, d.message])) : {};

function CheckoutForm({ preview, lines, expectedTotal, expectedTotalUsd, canOrder, utm, pickup, onStale, onDone }: { preview: boolean; lines: Array<{ productId: string; quantity: number }>; expectedTotal: number | null; expectedTotalUsd: number | null; canOrder: boolean; utm: Utm; pickup: string; onStale: (q: DirectQuote) => void; onDone: (d: Extract<Done, { kind: "pedido" }>) => void }) {
  const [f, setF] = useState({ customerType: "" as "" | "primero" | "habitual", name: "", phone: "", method: "" as "" | DirectDeliveryMethod, area: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const idem = useRef(key());
  const sending = useRef(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const err = (p: string) => errors[p] ? { "aria-invalid": true as const, "aria-describedby": `${p}-err` } : {};

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return; // doble toque: el segundo no sale
    const local: Errors = {};
    if (!f.customerType) local.customerType = "Elegí si ya pediste anteriormente.";
    if (f.name.trim().split(/\s+/).length < 2) local.contactName = "Escribí tu nombre y apellido.";
    if (f.phone.replace(/\D/g, "").length < 8) local.contactPhone = "Escribí tu teléfono con característica.";
    if (!f.method) local["delivery.method"] = "Elegí cómo recibís el pedido.";
    setErrors(local);
    if (Object.keys(local).length) { setMsg("Revisá los datos marcados."); return; }
    if (!canOrder || expectedTotal === null) { setMsg(lines.length ? "Revisá el resumen: todavía no se puede enviar (mínimo o precios sin verificar)." : "No hay productos en el pedido."); return; }
    sending.current = true; setBusy(true); setMsg(null);
    // Intención de enviar (pasó la validación): antes de la solicitud y aunque falle. Nunca en la vista previa del administrador.
    if (!preview) trackMeta("WholesaleOrderSubmitClick", wholesaleMetaData("directo", lines), `wholesale-click:${idem.current}`);
    const delivery = f.method === "retiro" ? { method: "retiro" } : { method: f.method, area: f.area.trim() || null };
    try {
      const r = await post("/api/mayorista-directo/pedido", { lines, expectedTotalMinor: expectedTotal, expectedTotalUsdMinor: expectedTotalUsd, customerType: f.customerType, contactName: f.name, contactPhone: f.phone, delivery, note: f.note || null, utm, idempotencyKey: idem.current });
      if (r.ok) {
        idem.current = key();
        onDone({
          kind: "pedido", reference: String(r.data.reference), trackingPath: String(r.data.trackingPath),
          whatsappUrl: typeof r.data.whatsappUrl === "string" ? r.data.whatsappUrl : null,
          whatsappEventId: typeof r.data.whatsappEventId === "string" ? r.data.whatsappEventId : null,
        });
        return;
      }
      const details = r.data.error?.details as { quote?: DirectQuote } | unknown;
      if (r.data.error?.code === "stale" && details && typeof details === "object" && "quote" in details && details.quote) { onStale(details.quote as DirectQuote); setMsg("El total cambió. Revisalo en el resumen y volvé a tocar «Enviar pedido por WhatsApp»."); return; }
      setErrors(errorsFrom(details));
      setMsg(r.data.error?.message ?? "No pudimos enviar el pedido. Volvé a intentar.");
    } catch {
      setMsg("No hay conexión. No se envió nada: tu pedido sigue armado. Volvé a intentar.");
    } finally { sending.current = false; setBusy(false); }
  }

  const hint: Record<DirectDeliveryMethod, string> = {
    envio: "El costo se cotiza aparte: lo ves en tu seguimiento cuando lo confirmemos.",
    retiro: `En ${pickup}. Horario y dirección exacta a coordinar por WhatsApp.`,
    encuentro: "Lugar y horario exactos a coordinar por WhatsApp.",
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4" data-testid="form-pedido-directo">
      <fieldset className="space-y-3">
        <legend className="display text-2xl normal-case text-gold">1. ¿Ya compraste?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {([["primero", "Mi primer pedido"], ["habitual", "Ya pedí anteriormente"]] as const).map(([value, label]) => (
            <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 font-semibold ${f.customerType === value ? "border-gold bg-paper text-ink" : "border-paper/50"}`}>
              <input type="radio" name="customerType" checked={f.customerType === value} onChange={() => setF(current => ({ ...current, customerType: value }))} className="size-5 accent-emerald" />
              {label}
            </label>
          ))}
        </div>
        {f.customerType === "habitual" && <p className="text-sm text-paper/85">Usá el mismo nombre y teléfono de tu pedido anterior.</p>}
        {errors.customerType && <p className="text-sm font-semibold text-vermilion-bright">{errors.customerType}</p>}
      </fieldset>
      <fieldset className="space-y-3">
        <legend className="display text-2xl normal-case text-gold">2. Tus datos</legend>
        <Field id="contactName" label="Nombre y apellido" error={errors.contactName}><input id="contactName" autoComplete="name" value={f.name} onChange={set("name")} className={field} {...err("contactName")} /></Field>
        <Field id="contactPhone" label="Teléfono (WhatsApp)" error={errors.contactPhone}><input id="contactPhone" type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder="11 2345 6789" className={field} {...err("contactPhone")} /></Field>
      </fieldset>
      <fieldset>
        <legend className="display text-2xl normal-case text-gold">3. Entrega</legend>
        <p className="mt-1 text-sm text-paper/80">Elegí qué necesitás: los detalles los coordinamos por WhatsApp.</p>
        <div className="mt-2 grid gap-2">
          {DIRECT_DELIVERY_METHODS.map((m) => (
            <label key={m} className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 ring-2 ${f.method === m ? "bg-paper text-ink ring-gold" : "ring-paper/30"}`}>
              <input type="radio" name="metodo" value={m} checked={f.method === m} onChange={() => setF((s) => ({ ...s, method: m }))} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald" data-testid={`entrega-${m}`} />
              <span><b className="block text-sm">{DIRECT_DELIVERY_LABEL[m]}</b><span className={`block text-xs ${f.method === m ? "text-ink/70" : "text-paper/75"}`}>{hint[m]}</span></span>
            </label>
          ))}
        </div>
        {errors["delivery.method"] && <p className="mt-1 text-sm font-semibold text-vermilion-bright">{errors["delivery.method"]}</p>}
        {(f.method === "envio" || f.method === "encuentro") && <div className="mt-3"><Field id="delivery.area" label={f.method === "envio" ? "Localidad (opcional)" : "Zona de CABA (opcional)"} error={errors["delivery.area"]}><input id="delivery.area" maxLength={120} value={f.area} onChange={set("area")} placeholder={f.method === "envio" ? "Ej.: Rosario, Santa Fe" : "Ej.: Caballito"} className={field} {...err("delivery.area")} /></Field></div>}
      </fieldset>
      <Field id="note" label="Nota (opcional)"><textarea id="note" rows={2} maxLength={500} value={f.note} onChange={set("note")} className={`${field} py-2`} /></Field>
      <button type="submit" disabled={busy || !canOrder} className="min-h-13 w-full rounded-lg bg-gold px-5 text-base font-extrabold text-ink disabled:cursor-not-allowed disabled:opacity-50" data-testid="enviar-pedido-directo">{busy ? "Abriendo WhatsApp…" : "Enviar pedido por WhatsApp"}</button>
      <p className="text-xs text-paper/80">Enviar el pedido no te compromete a pagar: te confirmamos disponibilidad y monto antes de que transfieras la seña.</p>
      {msg && <p role="alert" className="rounded-lg bg-paper px-3 py-2 text-sm font-bold text-vermilion" data-testid="error-pedido">{msg}</p>}
    </form>
  );
}

/** Confirmación del pedido y acceso al seguimiento privado. */
function OrderDone({ done, onWhatsapp }: { done: Extract<Done, { kind: "pedido" }>; onWhatsapp: () => void }) {
  const url = typeof window === "undefined" ? done.trackingPath : `${location.origin}${done.trackingPath}`;
  return (
    <div role="status" data-testid="pedido-enviado">
      <p className="text-xl font-extrabold">Tu pedido <span className="font-mono">{done.reference}</span> quedó guardado.</p>
      <p className="mt-1 text-sm text-paper/85">Abrimos WhatsApp con el resumen. Si no se abrió, tocá el botón.</p>

      {done.whatsappUrl && <div className="mt-4">
        <a href={done.whatsappUrl} rel="noopener noreferrer" onClick={onWhatsapp} data-meta-contact="custom" aria-describedby="mayorista-whatsapp-ayuda"
          className="flex min-h-16 w-full items-center justify-center rounded-xl bg-gold px-4 py-4 text-center text-lg font-extrabold text-ink shadow-sm hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-paper sm:min-h-20 sm:text-2xl">
          Enviar pedido por WhatsApp
        </a>
        <p id="mayorista-whatsapp-ayuda" className="mt-3 text-sm text-paper"><b>Último paso:</b> se abre el chat con tu resumen listo. Tocá «Enviar» en WhatsApp para que lo recibamos ahí.</p>
      </div>}

      <div className="mt-5 rounded-xl bg-white p-4 text-ink" data-testid="monto-a-confirmar">
        <p className="font-extrabold">Todavía no transfieras.</p>
        <p className="mt-1 text-sm">Cuando recibamos el mensaje, revisamos disponibilidad y monto. Al aprobar tu pedido vas a ver en tu seguimiento la seña del 10% y dónde subir el comprobante. Confirmá la moneda antes de pagar.</p>
        <p className="mt-3 text-sm font-bold">{holder}</p>
        {Object.entries(aliases).map(([currency, alias]) => <div key={currency} className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 py-2">
          <div><small>{currency === "ARS" ? "Pesos" : "Dólares"} · {currency}</small><strong className="block">{alias}</strong></div>
          <CopyButton label={"Copiar " + currency} text={alias} className="min-h-11 rounded-lg bg-emerald px-3 text-sm font-bold text-paper" />
        </div>)}
      </div>

      <p className="mt-4 text-sm">Tu seguimiento (estado, pagos y comprobantes) es privado: <Link href={done.trackingPath} className="font-bold underline" data-testid="ver-seguimiento">abrir seguimiento</Link>.</p>
      <div className="mt-2"><CopyButton text={url} label="Copiar enlace de seguimiento" className="border-2 border-paper/60 text-paper" testId="copiar-enlace" /></div>
    </div>
  );
}
/** Lo que falta para los dos mínimos: cajas y USD (centavos). */
function faltanText(boxes: number, usdMissing: number) {
  const parts = [boxes > 0 ? (boxes === 1 ? "1 caja" : `${boxes} cajas`) : null, usdMissing > 0 ? usd(usdMissing) : null].filter(Boolean);
  if (!parts.length) return "";
  return `${boxes === 1 && !usdMissing ? "Te falta" : "Te faltan"} ${parts.join(" y ")} para el mínimo`;
}

/** Botón flotante para volver a la parte principal (arriba de todo) cuando ya se bajó por el catálogo. En celular queda arriba de la barra del carrito. */
function BackToTop({ raised }: { raised: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 700);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!show) return null;
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      className={`fixed left-3 z-40 flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-bold text-paper shadow-[0_6px_20px_rgba(0,0,0,.3)] hover:bg-emerald lg:bottom-6 lg:left-6 ${raised ? "bottom-[6.4rem]" : "bottom-4"}`}
      data-testid="volver-inicio">
      <span aria-hidden="true">↑</span><span className="sr-only lg:not-sr-only">Volver al inicio</span>
    </button>
  );
}

/** Globo de WhatsApp en la esquina derecha: abre el chat directo (misma pestaña, para que funcione dentro de Instagram). En celular queda arriba de la barra del carrito. */
function WhatsAppBubble({ href, raised }: { href: string; raised: boolean }) {
  return (
    <a href={href} rel="noopener noreferrer" aria-label="Escribinos por WhatsApp" data-testid="whatsapp-flotante" data-meta-contact="custom"
      className={`fixed right-3 z-40 grid h-12 w-12 place-items-center lg:h-14 lg:w-14 rounded-full bg-[#25D366] text-white shadow-[0_8px_24px_rgba(0,0,0,.3)] ring-2 ring-white transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink lg:bottom-6 lg:right-6 ${raised ? "bottom-[6.4rem]" : "bottom-4"}`}>
      <svg viewBox="0 0 32 32" className="h-7 w-7 lg:h-8 lg:w-8" aria-hidden="true" fill="currentColor">
        <path d="M16 3.2C8.9 3.2 3.2 8.9 3.2 15.9c0 2.4.7 4.7 1.9 6.7L3.2 28.8l6.4-1.8c1.9 1 4.1 1.6 6.4 1.6 7.1 0 12.8-5.7 12.8-12.7S23.1 3.2 16 3.2Zm0 23.1c-2.1 0-4-.6-5.7-1.6l-.4-.2-3.8 1.1 1.1-3.7-.3-.4a10.3 10.3 0 0 1-1.6-5.6c0-5.7 4.7-10.4 10.6-10.4s10.6 4.7 10.6 10.4S21.9 26.3 16 26.3Z" />
        <path d="M21.9 18.6c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6c.2-.2.2-.3.3-.6.1-.2.1-.4 0-.6l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.8s1.2 3.2 1.4 3.5c.2.2 2.4 3.6 5.8 5 2.8 1.1 3.4.9 4 .8.6-.1 1.9-.8 2.2-1.5.3-.8.3-1.4.2-1.5-.1-.2-.3-.3-.6-.4Z" />
      </svg>
    </a>
  );
}

function cardTier(c:DirectCard,basis:number){
    const tiers = c.tiers.map((t) => ({ minQty: t.minQty, unitPriceUsdMinor: t.unitUsdMinor }));
    const t = tierFor(tiers, Math.max(basis, 1)) ?? null;
    return t ? c.tiers.find((x) => x.minQty === t.minQty) ?? null : null;
}

const TradeCard = memo(function TradeCard({c, n, basis, number, preview, setLine, addToCart}: {
  c: DirectCard; n: number; basis: number; number: number; preview: boolean;
  setLine: (id:string,n:number)=>void; addToCart:(id:string)=>void;
}){
  const tier = cardTier(c,basis) ?? c.tiers[0];
  const first = c.tiers[0];
  const reached = !first || basis >= first.minQty;
  const buyable = !preview && c.priceState === "publicado" && Boolean(first);
  const cat = CATEGORIES.find((k) => k.id === c.category)!;
  return (
    <li data-selected={n>0} className={`group relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-white ring-1 transition ${n > 0 ? "ring-2 ring-emerald" : "ring-ink/10 hover:ring-ink/30"}`} data-testid="ficha-mayorista">
      <div className="trade-code flex items-center justify-between">
        <p className="eyebrow flex min-w-0 items-center gap-1.5 truncate text-[.58rem] sm:text-[.62rem]" title={c.languageName}>
          {c.language === "ja" || c.language === "zh" || c.language === "en" || c.language === "es"
            ? <><Flag language={c.language} /><span className="sr-only">{c.languageName}</span></>
            : c.language !== "na" && <span>{c.language}</span>}
          <span className="hidden sm:inline">{String(number).padStart(2, "0")} / {cat.one}</span></p>
        {c.code && <span className="shrink-0 rounded bg-ink px-1.5 py-0.5 font-mono text-[.65rem] font-bold text-paper">{c.code}</span>}
      </div>
      <div className="trade-photo relative overflow-hidden">
        {c.image ? <SafeImage src={c.image.src} alt={c.image.alt} fill sizes="(min-width: 1280px) 226px, (min-width: 640px) 28vw, 30vw" className="object-contain p-1.5 transition duration-300 group-hover:scale-[1.04] sm:p-4" fallback={<span className="block h-full w-full" />} /> : <span className="grid h-full place-items-center text-xs text-ink/60">Sin foto</span>}
        {n > 0 && <span key={n} className="trade-added absolute left-1 top-1 rounded-full bg-emerald px-1.5 py-0.5 text-[.62rem] font-extrabold text-gold sm:left-1.5 sm:top-1.5 sm:px-2 sm:text-[.7rem]">× {n}<span className="hidden sm:inline"> en el carrito</span></span>}
        {c.priceState !== "publicado" && <span className={`absolute right-1.5 top-1.5 rounded-full px-2 py-0.5 text-[.65rem] font-extrabold uppercase tracking-wide ${c.priceState === "borrador" ? "bg-gold text-ink" : "bg-vermilion text-paper"}`} data-testid="estado-precio">{c.priceState === "borrador" ? "Borrador" : "Sin cotizar"}</span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-1.5 sm:p-3">
        <h4 className="text-sm font-extrabold leading-tight [overflow-wrap:anywhere] sm:text-[.95rem]">{c.collection}</h4>
        <p className="mt-0.5 text-xs leading-snug text-ink/70 sm:text-[.82rem]">{formatOf(c)}</p>
        {c.englishSets && <p className="mt-1.5 hidden w-fit rounded-md sm:block bg-emerald/10 px-1.5 py-1 text-[.7rem] leading-snug text-ink" data-testid="coleccion-en-ingles"><span className="font-bold">Referencia en inglés</span> · {c.englishSets}</p>}
        <p className="mt-1 flex flex-wrap gap-0.5 empty:hidden text-[.56rem] font-bold sm:mt-1.5 sm:gap-1 sm:text-[.7rem]">
          {c.boosters && !/sobres?/i.test(formatOf(c)) && <span className="hidden rounded bg-paper-2 px-1.5 py-0.5 sm:inline">{c.boosters} sobres</span>}
          {!c.countsForMinimum && <span className="rounded bg-gold/35 px-1.5 py-0.5">No suma cajas al mínimo</span>}
        </p>
        <div className="trade-price">
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-[.98rem] font-extrabold leading-none tabular-nums text-emerald sm:text-[1.45rem]" data-testid="precio-unidad">{tier ? usd(tier.unitUsdMinor) : "Precio a cotizar"}</span>
            <span className="hidden font-semibold text-ink/60 sm:inline sm:text-[.7rem]">c/u</span>
          </p>
          {tier?.unitArsMinor != null && <p className="mt-0.5 text-[.58rem] text-ink/75 sm:text-[.7rem]" data-testid="precio-pesos">≈ {formatARS(tier.unitArsMinor)}<span className="hidden sm:inline"> hoy</span></p>}
          {first && (c.tiers.every((t) => t.unitUsdMinor === first.unitUsdMinor)
            ? <p className="mt-1 text-[.62rem] text-ink/75 sm:text-xs" data-testid="precio-fijo-mayorista">{first.minQty === 1 ? <>Precio fijo<span className="hidden sm:inline"> por unidad</span></> : `Precio válido desde ${first.minQty} unidades`}</p>
            : <dl className="mt-1.5 space-y-0.5 rounded-md bg-paper-2 px-1.5 py-1 text-[.62rem] tabular-nums sm:px-2 sm:text-xs" aria-label="Precios por cantidad" data-testid="tramos-mayoristas">
              {c.tiers.map((t) => <div key={t.minQty} data-current={tier===t} className="flex flex-wrap justify-between gap-x-1"><dt>{t.minQty}+<span className="hidden sm:inline"> un.</span></dt><dd className="font-semibold">{usd(t.unitUsdMinor)}</dd></div>)}
            </dl>)}
          {first && first.minQty > 1 && n > 0 && !reached && <p className="mt-1 text-[.7rem] font-semibold text-vermilion">Este precio rige desde {first.minQty} unidades.</p>}
        </div>
        <div className="grid gap-1.5 pt-1.5 sm:pt-2.5" data-testid="acciones-ficha">
          {buyable ? (n > 0
            ? <Stepper value={n} label={c.title} onChange={(v) => setLine(c.productId, v)} compact />
            : <button type="button" onClick={() => addToCart(c.productId)} className="flex min-h-10 w-full items-center justify-center rounded-lg bg-ink px-1 text-[.72rem] font-extrabold text-paper transition hover:bg-emerald sm:min-h-11 sm:px-2 sm:text-sm" aria-label={`Agregar ${c.title} al carrito`} data-testid="agregar-carrito"><span className="sm:hidden">Agregar</span><span className="hidden sm:inline">Agregar al carrito</span></button>
          ) : <p className="rounded-lg bg-paper-2 px-1 py-1.5 text-center text-[.6rem] font-semibold text-ink/70 sm:px-2 sm:py-2 sm:text-[.72rem]" data-testid="no-comprable">{c.priceState === "pendiente" ? "Pendiente de cotización" : c.priceState === "borrador" ? "Precio en borrador: no visible para clientes" : "Vista previa"}</p>}
        </div>
      </div>
    </li>
  );
});

function Resale({cards,qty,units,combined,preview,add}:{cards:DirectCard[];qty:Record<string,number>;units:number;combined:boolean;preview:boolean;add:(id:string,n:number)=>void}) {
  const options=cards.filter(c=>c.priceState==="publicado"&&c.tiers.length&&c.countsForMinimum);
  const [id,select]=useState("aura-seeker-caja");
  const [amount,change]=useState("3");
  const [resale,price]=useState("");
  const card=options.find(c=>c.productId===id)??options[0];
  if(!card)return null;
  const n=Number(amount), current=qty[card.productId]??0;
  const tier=cardTier(card,(combined?units:current)+n);
  const unit=tier?.unitUsdMinor??0;
  const example=Math.ceil(unit*1.3/100);
  const sale=Math.round(Number(resale||example)*100);
  const valid=!!tier&&Number.isInteger(n)&&n>0&&n+current<=9999&&sale>0&&sale<=100000000;
  const revenue=n*sale,profit=revenue-n*unit;
  return <section id="calculadora" className="bg-[#062f27] text-paper">
    <div className="mx-auto grid max-w-[1280px] items-center gap-6 px-4 py-9 sm:px-8 md:grid-cols-[1fr_1.25fr] md:gap-12 md:py-14">
      <div><p className="eyebrow text-gold">Calculadora de reventa</p>
        <h2 className="display my-3 text-4xl sm:text-5xl">¿Cuánto podrías ganar?</h2>
        <p>Elegí una caja y probá tu precio de venta. El costo unitario se ajusta según la cantidad {combined?"del pedido":"de ese producto"}.</p>
        <p className="mt-4 text-sm text-gold">Sin cuenta · Seguimiento privado · Atención por WhatsApp</p>
      </div>
      <div className="min-w-0">
        <div className="sim-fields grid grid-cols-2 gap-3 text-sm font-bold">
          <label className="col-span-2 min-w-0">Producto<select value={card.productId} onChange={e=>{select(e.target.value);price("")}}>
            {[...new Set(options.map(c=>c.series))].map(series=><optgroup label={series} key={series}>{options.filter(c=>c.series===series).map(c=><option key={c.productId} value={c.productId}>{c.title} · {c.languageName} {c.variant}</option>)}</optgroup>)}
          </select></label>
          <label>Unidades a sumar<input type="number" min="1" max={9999-current} value={amount} onChange={e=>change(e.target.value)}/></label>
          <label>Reventa c/u (USD)<input type="number" min="0.01" step="0.01" placeholder={String(example)} value={resale} onChange={e=>price(e.target.value)}/></label>
        </div>
        <div aria-live="polite" className="my-4 rounded-xl bg-white/10 p-4 text-sm">
        {valid?[["Costo unitario",usd(unit)],["Costo de productos",usd(unit*n)],["Facturación estimada",usd(revenue)],["Ganancia bruta",usd(profit)],["Margen bruto",(100*profit/revenue).toLocaleString("es-AR",{maximumFractionDigits:1})+" %"]].map(([k,v])=><p key={k} className="flex justify-between gap-1 py-1 nth-4:text-gold"><span>{k}</span><b>{v}</b></p>):"Revisá la cantidad y el precio. El primer tramo empieza en "+card.tiers[0].minQty+" unidades."}
        </div>
        <p className="text-xs text-paper/80">Simulación para las unidades nuevas al tramo resultante. {resale===""&&"Usamos un precio de reventa de ejemplo. "}Excluye envío local, impuestos y comisiones de venta.</p>
        <button className="mt-4 w-full rounded-lg bg-gold p-3 font-bold text-ink disabled:opacity-50" disabled={preview||!valid} onClick={()=>add(card.productId,n)}>Agregar a mi pedido</button>
      </div>
    </div>
  </section>;
}

function TradeHelp({questions, group}: {questions: Array<[string, React.ReactNode]>; group: string | null}) {
  const [choice, setChoice] = useState("");
  return <section aria-label="Ayuda mayorista" className="mx-auto flex max-w-[1280px] flex-wrap items-start gap-3 px-4 pt-6 sm:px-8">
    <div className="min-w-0 flex-[1_1_320px] rounded-xl border border-emerald/25 bg-white p-4 text-ink">
      <label className="block font-bold text-emerald">Asistente automático
        <select className="mt-2 block min-h-11 w-full rounded-lg border border-ink/25 px-2 text-base font-normal text-ink" value={choice} onChange={e=>setChoice(e.target.value)}>
          <option value="">¿Qué querés saber?</option>
          {questions.map(([q],i)=><option value={i} key={q}>{q}</option>)}
        </select>
      </label>
      <div aria-live="polite">{choice && <div className="mt-3 text-sm leading-relaxed">{questions[Number(choice)][1]}</div>}</div>
    </div>
    {group && <a href={group} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className="flex-auto self-center rounded-xl bg-emerald p-4 text-center font-bold text-paper hover:bg-ink">Unirme al grupo de WhatsApp ↗</a>}
  </section>;
}
