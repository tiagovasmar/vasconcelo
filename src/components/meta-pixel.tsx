"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { chooseMeta, configureMeta, META_CHANGE, metaChoice, pauseMeta, startMeta, trackMeta } from "@/features/meta/client";
import { DEFAULT_META_CONFIG, publicMetaLocation, safeMetaSearch, type MetaConfig } from "@/features/meta/model";

export function MetaPixel() {
  const path = usePathname() ?? "";
  const params = useSearchParams();
  const search = params.get("q") ?? "";
  const [config, setConfig] = useState<MetaConfig>(DEFAULT_META_CONFIG);
  const [choice, setChoice] = useState<ReturnType<typeof metaChoice>>(null);
  const [preferences, setPreferences] = useState(false);
  const lastPage = useRef("");
  const publicPage = publicMetaLocation(path, params.toString());
  useEffect(() => {
    if (!publicPage) return;
    configureMeta(DEFAULT_META_CONFIG);
    const ctl = new AbortController();
    void fetch("/api/meta/config", { cache: "no-store", signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(5000)]) }).then((r) => r.ok ? r.json() : DEFAULT_META_CONFIG).then((value: MetaConfig) => { configureMeta(value); setConfig(value); }).catch(() => {});
    return () => ctl.abort();
  }, [publicPage]);
  useEffect(() => {
    const refresh = () => { const value = metaChoice(); setChoice(value); if (value === "denied" && document.cookie.includes("vas-meta-consent=granted")) chooseMeta("denied"); };
    refresh(); window.addEventListener(META_CHANGE, refresh); window.addEventListener("storage", refresh);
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
      const href = link?.getAttribute("href") ?? "";
      if (/^https:\/\/(wa\.me|api\.whatsapp\.com)(\/|\?)/i.test(href)) trackMeta("Contact");
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, [publicPage]);
  if (!publicPage || !config.enabled || !config.pixelId) return null;
  const select = (value: "granted" | "denied") => { chooseMeta(value); setChoice(metaChoice()); setPreferences(false); };
  return <>
    <button type="button" onClick={() => setPreferences(true)} className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-2 z-40 rounded-full border border-ink/30 bg-white px-3 py-2 text-xs text-ink shadow-sm lg:bottom-2" aria-label="Preferencias de cookies de publicidad">Cookies</button>
    {(choice === null || preferences) && <section aria-label="Cookies de publicidad" className="fixed inset-x-3 bottom-4 z-[80] mx-auto max-w-xl rounded-xl border border-ink/20 bg-white p-4 text-ink shadow-xl" data-testid="meta-consent">
      <h2 className="font-bold">¿Nos permitís medir nuestros anuncios?</h2>
      <p className="mt-2 text-sm">Usamos Meta para medir visitas, productos y resultados de los anuncios. Podés comprar sin aceptar y cambiar tu elección desde «Cookies». <Link href="/privacidad" className="underline">Ver privacidad</Link>.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={() => select("denied")} className="min-h-11 rounded border border-ink/40 px-4 font-semibold">Rechazar</button><button type="button" onClick={() => select("granted")} className="min-h-11 rounded bg-emerald px-4 font-semibold text-white">Aceptar publicidad</button>{preferences && <button type="button" onClick={() => setPreferences(false)} className="min-h-11 px-3 underline">Cerrar</button>}</div>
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
