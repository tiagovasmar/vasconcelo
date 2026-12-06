"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { StorefrontConfig } from "@/features/admin/storefront";

const homeSections = [
  { key: "games", label: "Comprá por juego" },
  { key: "inStock", label: "Productos en stock" },
  { key: "upcoming", label: "Próximos ingresos en la portada" },
  { key: "formats", label: "Formatos de productos" },
  { key: "cards", label: "Cartas destacadas" },
  { key: "carousel", label: "Carrusel de banners" },
  { key: "collections", label: "Colecciones" },
  { key: "featured", label: "Productos destacados" },
  { key: "community", label: "Grupo de WhatsApp e Instagram" },
  { key: "buyingGuide", label: "Guía de compra" },
] as const;

type ProductOption = { id: string; title: string; sku: string; automatic: boolean };
type BannerOption = { id: string; title: string; code: string };

export function AdminStorefrontSettings({ initial, version, options, bannerOptions }: { initial: StorefrontConfig; version: number; options: ProductOption[]; bannerOptions: BannerOption[] }) {
  const router = useRouter();
  const [config, setConfig] = useState(initial);
  const [expectedVersion, setVersion] = useState(version);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string }>();
  const query = search.trim().toLowerCase();
  const filtered = options.filter(({ title, sku }) => `${title} ${sku}`.toLowerCase().includes(query));
  const bannersById = new Map(bannerOptions.map((banner) => [banner.id, banner]));
  const orderedBanners = config.homeCarousel.order.flatMap((id) => {
    const banner = bannersById.get(id);
    return banner ? [banner] : [];
  });
  const firstVisible = orderedBanners.find(({ id }) => !config.homeCarousel.hidden.includes(id))?.id;
  const bannerButton = "min-h-11 rounded-md border border-ink/25 px-3 text-sm font-semibold hover:border-emerald disabled:opacity-45";

  function moveBanner(id: string, direction: -1 | 1) {
    setConfig((current) => {
      const order = [...current.homeCarousel.order];
      const from = order.indexOf(id);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= order.length) return current;
      [order[from], order[to]] = [order[to], order[from]];
      return { ...current, homeCarousel: { ...current.homeCarousel, order } };
    });
  }

  function setBannerVisible(id: string, visible: boolean) {
    setConfig((current) => {
      const remaining = current.homeCarousel.hidden.filter((hiddenId) => hiddenId !== id);
      const hidden = visible ? remaining : [...remaining, id];
      return { ...current, homeCarousel: { ...current.homeCarousel, hidden } };
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const response = await fetch("/api/admin/tienda", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...config, expectedVersion }),
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice({ error: true, text: result.error?.message ?? "No se pudo guardar la configuración." });
        return;
      }
      setConfig(result.config);
      setVersion(result.version);
      setNotice({ error: false, text: "Configuración guardada." });
      router.refresh();
    } catch {
      setNotice({ error: true, text: "No se pudo confirmar el guardado. Recargá la página para comprobarlo." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="mt-6">
      <fieldset disabled={busy} className="grid min-w-0 gap-5">
        <section className="rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="config-inicio">
          <h2 id="config-inicio" className="scroll-mt-24 text-lg font-semibold">Secciones de la portada</h2>
          <p className="mt-1 text-sm text-ink/75">Elegí qué bloques se muestran en el inicio de la tienda.</p>
          <div className="mt-2 grid gap-x-6 sm:grid-cols-2">
            {homeSections.map(({ key, label }) => <label key={key} className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-5" checked={config.homeSections[key]} onChange={(event) => {
                const checked = event.target.checked;
                setConfig(current => ({ ...current, homeSections: { ...current.homeSections, [key]: checked } }));
              }} />
              {label}
            </label>)}
          </div>
        </section>
        <section className="rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="config-carrusel">
          <h2 id="config-carrusel" className="scroll-mt-24 text-lg font-semibold">Banners de la portada</h2>
          <p className="mt-1 text-sm text-ink/75">El carrusel abre con el primer banner visible. Usá Subir y Bajar para cambiar el orden.</p>
          <label htmlFor="carousel-placement" className="mt-3 block text-sm font-semibold">Ubicación del carrusel</label>
          <select id="carousel-placement" value={config.homeCarousel.placement} className="mt-1 min-h-11 w-full max-w-md rounded-md border border-ink/40 bg-white px-3" onChange={(event) => {
            const placement = event.target.value === "top" ? "top" : "after-cards";
            setConfig((current) => ({ ...current, homeCarousel: { ...current.homeCarousel, placement } }));
          }}>
            <option value="top">Arriba de todo</option>
            <option value="after-cards">Más abajo, después de las cartas destacadas</option>
          </select>
          <div>
            <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-5" checked={config.homeCarousel.autoplay} onChange={(event) => {
                const autoplay = event.target.checked;
                setConfig((current) => ({ ...current, homeCarousel: { ...current.homeCarousel, autoplay } }));
              }} />
              Pasar banners automáticamente
            </label>
          </div>
          <ol className="mt-2 divide-y divide-ink/10 rounded-lg border border-ink/15 px-3" aria-label="Orden de los banners">
            {orderedBanners.map(({ id, title, code }, index) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <label className="flex min-h-11 min-w-0 items-center gap-3 text-sm">
                  <input type="checkbox" className="size-5 shrink-0" checked={!config.homeCarousel.hidden.includes(id)} onChange={(event) => setBannerVisible(id, event.target.checked)} />
                  <span><span className="sr-only">Mostrar </span><strong>{title}</strong> <span className="text-ink/70">· {code}{id === firstVisible && config.homeSections.carousel && " · Primero"}</span></span>
                </label>
                <div className="flex gap-2">
                  <button type="button" className={bannerButton} disabled={index === 0} aria-label={`Subir ${title}`} onClick={() => moveBanner(id, -1)}>Subir</button>
                  <button type="button" className={bannerButton} disabled={index === orderedBanners.length - 1} aria-label={`Bajar ${title}`} onClick={() => moveBanner(id, 1)}>Bajar</button>
                </div>
              </li>
            ))}
          </ol>
          {!firstVisible && <p className="mt-2 text-sm text-ink/75">El carrusel se oculta si todos los banners están desmarcados.</p>}
          <button type="button" className="mt-2 min-h-11 text-sm font-semibold underline underline-offset-4" onClick={() => {
            const order = bannerOptions.map(({ id }) => id);
            setConfig((current) => ({ ...current, homeCarousel: { ...current.homeCarousel, order } }));
          }}>Restablecer orden original</button>
        </section>
        <section className="rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="config-social">
          <h2 id="config-social" className="scroll-mt-24 text-lg font-semibold">WhatsApp e Instagram</h2>
          <label htmlFor="whatsapp-group-url" className="mt-3 block text-sm font-semibold">Enlace de invitación al grupo de WhatsApp</label>
          <input id="whatsapp-group-url" type="url" required value={config.whatsappGroupUrl} onChange={(event) => setConfig({ ...config, whatsappGroupUrl: event.target.value })} maxLength={300} className="mt-1 min-h-11 w-full max-w-md rounded-md border border-ink/40 px-3" />
          <label htmlFor="instagram-profile" className="mt-3 block text-sm font-semibold">Usuario o enlace del perfil</label>
          <input id="instagram-profile" value={config.instagram} onChange={(event) => setConfig({ ...config, instagram: event.target.value })} placeholder="@usuario" maxLength={300} className="mt-1 min-h-11 w-full max-w-md rounded-md border border-ink/40 px-3" />
          <p className="mt-1 text-sm text-ink/75">Completalo para mostrar el botón de Instagram al lado de WhatsApp en el inicio.</p>
        </section>
        <section className="rounded-xl border border-ink/15 bg-white p-4 sm:p-5" aria-labelledby="config-proximamente">
          <h2 id="config-proximamente" className="scroll-mt-24 text-lg font-semibold">Próximamente en toda la tienda</h2>
          <label className="mt-2 inline-flex min-h-11 items-center gap-2 font-semibold">
            <input type="checkbox" className="size-5" checked={config.upcomingEnabled} onChange={(event) => setConfig({ ...config, upcomingEnabled: event.target.checked })} />
            Mostrar «Próximamente» en la tienda
          </label>
          <p className="text-sm text-ink/75">En modo automático, el producto aparece si tiene un ingreso publicado desde Compras. También podés mostrarlo u ocultarlo manualmente. Esto controla los anuncios de próximos ingresos. Las preventas se gestionan desde Compras.</p>
          <label htmlFor="upcoming-search" className="mt-4 block text-sm font-semibold">Buscar producto por nombre o SKU</label>
          <input id="upcoming-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="mt-1 min-h-11 w-full max-w-md rounded-md border border-ink/40 px-3" />
          <ul className="mt-3 max-h-96 divide-y divide-ink/10 overflow-y-auto rounded-lg border border-ink/15 px-3">
            {filtered.map(({ id, title, sku, automatic }) => <li key={id} className="grid items-center gap-2 py-2 sm:grid-cols-[1fr_auto]">
              <label htmlFor={`upcoming-${id}`} className="min-w-0 text-sm font-semibold">
                {title} <span className="block text-xs font-normal text-ink/75">{sku}</span>
              </label>
              <select id={`upcoming-${id}`} className="min-h-11 w-full rounded-md border border-ink/35 bg-white px-2 sm:w-auto" value={config.products[id] ?? ""} onChange={(event) => {
                const choice = event.target.value;
                setConfig((current) => {
                  const products = { ...current.products };
                  if (choice === "mostrar" || choice === "ocultar") products[id] = choice;
                  else delete products[id];
                  return { ...current, products };
                });
              }}>
                <option value="">{automatic ? "Automático · visible" : "Automático · oculto"}</option>
                <option value="mostrar">Mostrar</option>
                <option value="ocultar">Ocultar</option>
              </select>
            </li>)}
            {!filtered.length && <li className="py-3 text-sm text-ink/75">No encontramos productos.</li>}
          </ul>
        </section>
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-t-xl border border-ink/15 bg-white p-3 shadow-sm sm:px-5">
          <button type="submit" className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald disabled:opacity-50">{busy ? "Guardando…" : "Guardar configuración"}</button>
          {notice && <p className={`text-sm font-semibold ${notice.error ? "text-vermilion" : "text-emerald"}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
        </div>
      </fieldset>
    </form>
  );
}
