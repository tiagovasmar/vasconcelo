"use client";

import { preference } from "@/features/metricas/client";
import { section } from "@/features/metricas/model";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chooseMeta, configureMeta, META_CHANGE, metaChoice, pauseMeta, startMeta, trackMeta } from "@/features/meta/client";
import { DEFAULT_META_CONFIG, publicMetaLocation, safeMetaSearch, type MetaConfig } from "@/features/meta/model";

export function MetaPixel() {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const search = params.get("q") ?? "";
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<MetaConfig>(DEFAULT_META_CONFIG);
  const [choice, setChoice] = useState<ReturnType<typeof metaChoice>>(null);
  const [stats, setStats] = useState<string | null>("loading");
  const [preferences, setPreferences] = useState(false);
  const lastPage = useRef("");
  const publicPage = publicMetaLocation(path, params.toString());
  useEffect(() => {
    if (!publicPage) return;
    configureMeta(DEFAULT_META_CONFIG);
    const ctl = new AbortController();
    void fetch("/api/meta/config", { cache: "no-store", signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(5000)]) }).then((r) => r.ok ? r.json() : DEFAULT_META_CONFIG).then((value: MetaConfig) => { configureMeta(value); setConfig(value); }).catch(() => {}).finally(() => { if (!ctl.signal.aborted) setLoaded(true); });
    return () => ctl.abort();
  }, [publicPage]);
  useEffect(() => {
    const refresh = () => { const value = metaChoice(); setChoice(value); if (value === "denied" && document.cookie.includes("vas-meta-consent=granted")) chooseMeta("denied"); };
    const readStats = () => {
      try {
        setStats(navigator.doNotTrack === "1" || (navigator as Navigator & {globalPrivacyControl?: boolean}).globalPrivacyControl ? "blocked" : localStorage.getItem(preference));
      } catch { setStats("blocked"); }
    };
    readStats(); refresh(); window.addEventListener(META_CHANGE, refresh); window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(META_CHANGE, refresh); window.removeEventListener("storage", refresh); };
  }, []);
  useEffect(() => {
    if (!publicPage || metaChoice() !== "granted") { if (!publicPage) lastPage.current = ""; pauseMeta(); return; }
    if (!config.enabled) { pauseMeta(false); return; }
    if (!startMeta()) return;
    const page = `${path}?${safeMetaSearch(search) ?? ""}`;
    if (lastPage.current === page) return;
    lastPage.current = page;
    trackMeta("PageView");
    const term = safeMetaSearch(search);
    if (path === "/sellados" && term) trackMeta("Search", { search_string: term });
  }, [path, search, choice, config, publicPage]);
  useEffect(() => {
    if (!publicPage) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.("a[href]");
      if (link?.getAttribute("data-meta-contact") === "custom") return;
      const href = link?.getAttribute("href") ?? "";
      if (/^https:\/\/(wa\.me|api\.whatsapp\.com)(\/|\?)/i.test(href)) trackMeta("Contact");
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [publicPage]);
  const ads = Boolean(publicPage && config.enabled && config.pixelId);
  const measure = Boolean(section(path) && stats !== "blocked" && stats !== "loading");
  if ((!ads && !measure) || (publicPage && !loaded)) return null;
  const select = (allowStats: boolean, allowAds: boolean) => {
    if (measure && (preferences || stats === null)) {
      const value = allowStats ? "yes" : "no";
      try {
        localStorage.setItem(preference, value);
        if (!allowStats) localStorage.removeItem("vas-metricas-dia");
      } catch { /* El navegador bloqueó el almacenamiento. */ }
      setStats(value);
      window.dispatchEvent(new Event(preference));
    }
    if (ads && (preferences || choice === null)) {
      chooseMeta(allowAds ? "granted" : "denied");
      setChoice(metaChoice());
    }
    setPreferences(false);
  };
  const askAds = ads && (preferences || choice === null);
  const askStats = measure && (preferences || stats === null);
  return <>
    <div className="cookie-access bg-ink px-4 text-center text-paper">
      <button type="button" onClick={() => setPreferences(true)} className="min-h-11 px-3 text-sm underline underline-offset-4 hover:text-gold" aria-label="Preferencias de cookies y métricas">Preferencias de cookies y métricas</button>
    </div>
    {(askAds || askStats) && <section aria-label="Preferencias de privacidad" className="fixed inset-x-3 bottom-4 z-[80] mx-auto max-w-xl rounded-xl border border-ink/20 bg-white p-4 text-ink shadow-xl" data-testid="meta-consent">
      <h2 className="font-bold">Preferencias de privacidad</h2>
      {askStats && <p className="text-sm">¿Nos permitís medir qué productos mirás y agregás al carrito? Usamos un identificador aleatorio que cambia cada día.</p>}
      {askAds && <p className="text-sm">¿Aceptás las cookies de publicidad de Meta?</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => select(false, false)} className="min-h-11 rounded border border-ink/40 px-4 font-semibold">Rechazar</button>
        {askStats && askAds && <button type="button" onClick={() => select(true, false)} className="min-h-11 rounded border px-3">Solo métricas</button>}
        <button type="button" onClick={() => select(true, true)} className="min-h-11 rounded bg-emerald px-4 font-semibold text-white">Aceptar</button>
        {preferences && <button type="button" onClick={() => setPreferences(false)} className="min-h-11 px-3 underline">Cerrar</button>}
      </div>
    </section>}
  </>;
}

export function MetaProductView({ id, priceMinor }: { id: string; priceMinor: number | null }) {
  const event = useRef<string | null>(null);
  const eventProduct = useRef<string | null>(null);
  useEffect(() => {
    if (eventProduct.current !== id) { event.current = crypto.randomUUID(); eventProduct.current = id; }
    const send = () => trackMeta("ViewContent", { content_ids: [id], content_type: "product", ...(priceMinor !== null ? { value: priceMinor / 100, currency: "ARS" as const } : {}) }, event.current!);
    send(); window.addEventListener(META_CHANGE, send);
    return () => window.removeEventListener(META_CHANGE, send);
  }, [id, priceMinor]);
  return null;
}
