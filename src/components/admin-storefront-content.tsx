"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { StoreContent } from "@/features/admin/storefront-content";

type Option = { id: string; label: string; hint?: string };
type BannerOption = { id: string; title: string; code: string; tagline: string; image: string };
type Defaults = { announcementPrimary: string; announcementSecondary: string; pickupNote: string; shippingText: string; payOnDelivery: string; paymentMethodsText: string; ctaText: string };

const field = "mt-1 min-h-11 w-full rounded-md border border-ink/40 bg-white px-3";
const card = "rounded-xl border border-ink/15 bg-white p-4 sm:p-5";
const small = "min-h-11 rounded-md border border-ink/25 px-3 text-sm font-semibold hover:border-emerald disabled:opacity-45";
const TOPICS = [
  { id: "contenido-aviso", label: "Aviso superior" },
  { id: "contenido-banners", label: "Textos e imagen de banners" },
  { id: "contenido-destacados", label: "Destacados" },
  { id: "contenido-contacto", label: "Contacto, retiro y envíos" },
  { id: "contenido-preguntas", label: "Preguntas frecuentes" },
] as const;

/** Mismas reglas que valida el servidor (el servidor decide; esto solo avisa antes). */
const hrefOk = (v: string) => !v || /^\/(?!\/)\S*$/.test(v) || /^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/.test(v);
const httpsOk = (v: string) => !v || /^https:\/\/[^\s/@]+\.[^\s/@]+(\/\S*)?$/.test(v);
const phoneOk = (v: string) => !v || (/^\+?[\d\s().-]+$/.test(v) && v.replace(/\D/g, "").length >= 10 && v.replace(/\D/g, "").length <= 15);

function move<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * Contenido comercial y visual de la tienda. Todo es informativo: estos textos no calculan precios, cobros, descuentos ni stock.
 * «Vista previa» guarda un borrador privado y lo muestra solo al administrador; «Publicar» lo pasa a la tienda; «Descartar» vuelve a lo publicado.
 */
export function AdminStorefrontContent(props: {
  initial: StoreContent; version: number; draft: StoreContent | null; empty: StoreContent; defaults: Defaults; defaultFaq: Array<{ q: string; a: string }>;
  pickupAddress: string; envWhatsapp: string | null; products: Option[]; collections: Option[]; banners: BannerOption[]; images: string[];
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(props.initial);
  const [version, setVersion] = useState(props.version);
  const [c, setC] = useState<StoreContent>(props.initial);
  const [hasDraft, setHasDraft] = useState(Boolean(props.draft));
  const [bannerId, setBannerId] = useState(props.banners[0]?.id ?? "");
  const [productSearch, setProductSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string }>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ path: string; stamp: number } | null>(null);
  const [previewPath, setPreviewPath] = useState("/");
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const productLabel = useMemo(() => new Map(props.products.map((p) => [p.id, p])), [props.products]);
  const collectionLabel = useMemo(() => new Map(props.collections.map((p) => [p.id, p])), [props.collections]);
  const banner = props.banners.find((b) => b.id === bannerId);
  const bo = c.banners[bannerId] ?? { title: "", tagline: "", image: "", ctaText: "", ctaHref: "" };

  const local: Record<string, string> = {};
  if (!hrefOk(c.announcement.href)) local["announcement.href"] = "El destino tiene que empezar con «/» o ser un enlace https://.";
  for (const [id, b] of Object.entries(c.banners)) {
    if (!hrefOk(b.ctaHref)) local[`banners.${id}.ctaHref`] = "El destino tiene que empezar con «/» o ser un enlace https://.";
    if (b.image && !props.images.includes(b.image)) local[`banners.${id}.image`] = "Elegí una imagen existente de la tienda.";
  }
  if (!phoneOk(c.contact.whatsappNumber)) local["contact.whatsappNumber"] = "Escribí el número con código de país, por ejemplo +54 9 11 1234 5678.";
  if (!httpsOk(c.contact.facebook)) local["contact.facebook"] = "Usá un enlace https://.";
  if (!httpsOk(c.contact.tiktok)) local["contact.tiktok"] = "Usá un enlace https://.";
  c.faq.forEach((f, i) => { if (f.q.trim().length < 3 || f.a.trim().length < 3) local[`faq.${i}`] = "Completá la pregunta y la respuesta (o quitala)."; });
  const allErrors = { ...errors, ...local };
  const err = (path: string) => allErrors[path] ? <span className="mt-1 block text-sm text-vermilion" role="alert">{allErrors[path]}</span> : null;

  function update(next: (old: StoreContent) => StoreContent) {
    setErrors({});
    setNotice(undefined);
    setC(next);
  }
  function setBanner(patch: Partial<typeof bo>) {
    update((old) => {
      const merged = { ...bo, ...patch };
      const banners = { ...old.banners };
      if (Object.values(merged).every((v) => !v)) delete banners[bannerId];
      else banners[bannerId] = merged;
      return { ...old, banners };
    });
  }

  async function call(method: "PUT" | "POST", body: unknown) {
    const res = await fetch("/api/admin/tienda/contenido", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const details = Array.isArray(data?.error?.details) ? data.error.details as Array<{ path: string; message: string }> : [];
      setErrors(Object.fromEntries(details.map((d) => [d.path, d.message])));
      throw new Error(data?.error?.message ?? "No se pudo guardar.");
    }
    return data;
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try { await action(); } catch (e) { setNotice({ error: true, text: e instanceof Error ? e.message : "No se pudo completar." }); } finally { setBusy(false); }
  }

  const publish = () => run(async () => {
    if (Object.keys(local).length) throw new Error("Revisá los campos marcados antes de publicar.");
    const data = await call("PUT", { ...c, expectedVersion: version });
    setVersion(data.version);
    setSaved(c);
    setHasDraft(false);
    setPreview(null);
    setNotice({ error: false, text: "Cambios publicados en la tienda." });
    router.refresh();
  });
  const showPreview = () => run(async () => {
    if (Object.keys(local).length) throw new Error("Revisá los campos marcados antes de ver la vista previa.");
    await call("POST", { action: "preview", content: c });
    setHasDraft(true);
    setPreview({ path: previewPath, stamp: Date.now() });
  });
  const discard = () => run(async () => {
    await call("POST", { action: "discard" });
    setC(saved);
    setErrors({});
    setHasDraft(false);
    setPreview(null);
    setNotice({ error: false, text: "Descartaste los cambios sin publicar. Volvió lo que está publicado." });
  });

  const productMatches = productSearch.trim().length < 2 ? [] : props.products.filter((p) => !c.featuredProducts.includes(p.id) && `${p.label} ${p.hint ?? ""}`.toLowerCase().includes(productSearch.trim().toLowerCase())).slice(0, 8);

  return (
    <section className="mt-10" aria-labelledby="contenido-titulo" data-testid="contenido-tienda">
      <h2 id="contenido-titulo" className="text-xl font-semibold sm:text-2xl">Textos, banners, destacados y contacto</h2>
      <p className="mt-1 max-w-3xl text-sm text-ink/75">Estos textos son informativos. Cambiar «medios de pago» o «envíos» acá no cambia cómo se calculan precios, descuentos, cobros ni stock: esas reglas siguen en Promociones, Productos y Ventas. Un campo vacío usa el texto actual de la tienda.</p>
      <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold" aria-label="Temas del contenido">
        {TOPICS.map((t) => <a key={t.id} href={`#${t.id}`} className="underline underline-offset-4">{t.label}</a>)}
      </nav>
      {hasDraft && !dirty && <p className="mt-3 rounded-lg border border-gold bg-gold/15 p-3 text-sm">Hay un borrador de vista previa guardado sin publicar. Solo lo ves vos.</p>}
      {props.draft && JSON.stringify(c) === JSON.stringify(saved) && JSON.stringify(props.draft) !== JSON.stringify(saved) && <button type="button" className="mt-2 text-sm font-semibold underline" onClick={() => setC(props.draft!)}>Retomar el borrador sin publicar</button>}

      <fieldset disabled={busy} className="mt-4 grid min-w-0 gap-5">
        <section className={card} aria-labelledby="contenido-aviso">
          <h3 id="contenido-aviso" className="scroll-mt-24 text-lg font-semibold">Aviso superior</h3>
          <label className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-5" checked={c.announcement.enabled} onChange={(e) => { const enabled = e.target.checked; update((o) => ({ ...o, announcement: { ...o.announcement, enabled } })); }} />
            Mostrar la franja superior
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Texto principal
              <input className={field} maxLength={80} value={c.announcement.primary} placeholder={props.defaults.announcementPrimary} onChange={(e) => { const primary = e.target.value; update((o) => ({ ...o, announcement: { ...o.announcement, primary } })); }} />
            </label>
            <label className="block text-sm font-semibold">Texto secundario
              <input className={field} maxLength={160} value={c.announcement.secondary} placeholder={props.defaults.announcementSecondary} onChange={(e) => { const secondary = e.target.value; update((o) => ({ ...o, announcement: { ...o.announcement, secondary } })); }} />
            </label>
            <label className="block text-sm font-semibold sm:col-span-2">Enlace del texto principal (opcional)
              <input className={field} maxLength={300} value={c.announcement.href} placeholder="/sellados o https://…" onChange={(e) => { const href = e.target.value.trim(); update((o) => ({ ...o, announcement: { ...o.announcement, href } })); }} />
              {err("announcement.href")}
            </label>
          </div>
        </section>

        <section className={card} aria-labelledby="contenido-banners">
          <h3 id="contenido-banners" className="scroll-mt-24 text-lg font-semibold">Textos e imagen de banners</h3>
          <p className="mt-1 text-sm text-ink/75">La visibilidad y el orden se eligen arriba, en «Banners de la portada». Acá cambiás título, subtítulo, imagen y botón principal de cada uno.</p>
          <label className="mt-3 block text-sm font-semibold">Banner
            <select className={`${field} max-w-md`} value={bannerId} onChange={(e) => setBannerId(e.target.value)}>
              {props.banners.map((b) => <option key={b.id} value={b.id}>{b.title} · {b.code}{c.banners[b.id] ? " (editado)" : ""}</option>)}
            </select>
          </label>
          {banner && <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Título
              <input className={field} maxLength={60} value={bo.title} placeholder={banner.title} onChange={(e) => setBanner({ title: e.target.value })} />
            </label>
            <label className="block text-sm font-semibold">Texto del botón principal
              <input className={field} maxLength={30} value={bo.ctaText} placeholder={props.defaults.ctaText} onChange={(e) => setBanner({ ctaText: e.target.value })} />
            </label>
            <label className="block text-sm font-semibold sm:col-span-2">Subtítulo
              <textarea className={`${field} py-2`} rows={2} maxLength={220} value={bo.tagline} placeholder={banner.tagline} onChange={(e) => setBanner({ tagline: e.target.value })} />
            </label>
            <label className="block text-sm font-semibold">Destino del botón
              <input className={field} maxLength={300} value={bo.ctaHref} placeholder="La colección (por defecto)" onChange={(e) => setBanner({ ctaHref: e.target.value.trim() })} />
              {err(`banners.${bannerId}.ctaHref`)}
            </label>
            <label className="block text-sm font-semibold">Imagen principal
              <select className={field} value={bo.image} onChange={(e) => setBanner({ image: e.target.value })}>
                <option value="">La actual ({banner.image.split("/").pop()})</option>
                {props.images.map((src) => <option key={src} value={src}>{src.replace("/images/", "")}</option>)}
              </select>
              {err(`banners.${bannerId}.image`)}
            </label>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={bo.image || banner.image} alt="" className="h-28 w-auto rounded border border-ink/15 object-contain sm:col-span-2" />
            {c.banners[bannerId] && <button type="button" className="justify-self-start text-sm font-semibold underline" onClick={() => setBanner({ title: "", tagline: "", image: "", ctaText: "", ctaHref: "" })}>Volver a los textos originales de este banner</button>}
          </div>}
        </section>

        <section className={card} aria-labelledby="contenido-destacados">
          <h3 id="contenido-destacados" className="scroll-mt-24 text-lg font-semibold">Productos y colecciones destacados</h3>
          <p className="mt-1 text-sm text-ink/75">Sin selección, la portada muestra los destacados automáticos de siempre. Un producto despublicado no aparece aunque esté elegido.</p>
          <div className="mt-3 grid gap-6 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold">Productos destacados ({c.featuredProducts.length}/8)</p>
              <ol className="mt-2 divide-y divide-ink/10 rounded-lg border border-ink/15 px-3" aria-label="Orden de productos destacados">
                {c.featuredProducts.map((id, i) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>{i + 1}. {productLabel.get(id)?.label ?? id}</span>
                  <span className="flex gap-1">
                    <button type="button" className={small} disabled={i === 0} aria-label={`Subir ${productLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredProducts: move(o.featuredProducts, i, i - 1) }))}>↑</button>
                    <button type="button" className={small} disabled={i === c.featuredProducts.length - 1} aria-label={`Bajar ${productLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredProducts: move(o.featuredProducts, i, i + 1) }))}>↓</button>
                    <button type="button" className={small} aria-label={`Quitar ${productLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredProducts: o.featuredProducts.filter((x) => x !== id) }))}>Quitar</button>
                  </span>
                </li>)}
                {!c.featuredProducts.length && <li className="py-3 text-sm text-ink/70">Automáticos (sin selección).</li>}
              </ol>
              <label className="mt-3 block text-sm font-semibold">Agregar producto (nombre o SKU)
                <input type="search" className={field} value={productSearch} disabled={c.featuredProducts.length >= 8} onChange={(e) => setProductSearch(e.target.value)} />
              </label>
              <ul className="mt-1 text-sm">{productMatches.map((p) => <li key={p.id}><button type="button" className="min-h-11 w-full text-left hover:underline" onClick={() => { update((o) => ({ ...o, featuredProducts: [...o.featuredProducts, p.id].slice(0, 8) })); setProductSearch(""); }}>+ {p.label} <span className="text-xs text-ink/70">{p.hint}</span></button></li>)}</ul>
            </div>
            <div>
              <p className="text-sm font-semibold">Colecciones de la portada</p>
              <ol className="mt-2 divide-y divide-ink/10 rounded-lg border border-ink/15 px-3" aria-label="Orden de colecciones">
                {c.featuredCollections.map((id, i) => <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>{i + 1}. {collectionLabel.get(id)?.label ?? id}</span>
                  <span className="flex gap-1">
                    <button type="button" className={small} disabled={i === 0} aria-label={`Subir ${collectionLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredCollections: move(o.featuredCollections, i, i - 1) }))}>↑</button>
                    <button type="button" className={small} disabled={i === c.featuredCollections.length - 1} aria-label={`Bajar ${collectionLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredCollections: move(o.featuredCollections, i, i + 1) }))}>↓</button>
                    <button type="button" className={small} aria-label={`Quitar ${collectionLabel.get(id)?.label ?? id}`} onClick={() => update((o) => ({ ...o, featuredCollections: o.featuredCollections.filter((x) => x !== id) }))}>Quitar</button>
                  </span>
                </li>)}
                {!c.featuredCollections.length && <li className="py-3 text-sm text-ink/70">Las de siempre (sin selección).</li>}
              </ol>
              <label className="mt-3 block text-sm font-semibold">Agregar colección
                <select className={field} value="" onChange={(e) => { const id = e.target.value; if (id) update((o) => ({ ...o, featuredCollections: [...o.featuredCollections, id].slice(0, 20) })); }}>
                  <option value="">Elegí una colección…</option>
                  {props.collections.filter((o) => !c.featuredCollections.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.label}{o.hint ? ` · ${o.hint}` : ""}</option>)}
                </select>
              </label>
            </div>
          </div>
        </section>

        <section className={card} aria-labelledby="contenido-contacto">
          <h3 id="contenido-contacto" className="scroll-mt-24 text-lg font-semibold">Contacto, retiro, envíos y medios de pago informados</h3>
          <p className="mt-1 text-sm text-ink/75">Cada dato se escribe una sola vez y se usa en el encabezado, el pie, la ficha, el carrito y «Cómo comprar».</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">WhatsApp de atención y pedidos
              <input className={field} inputMode="tel" maxLength={30} value={c.contact.whatsappNumber} placeholder={props.envWhatsapp ? `+${props.envWhatsapp} (configuración actual)` : "Sin número: modo demostración"} onChange={(e) => { const whatsappNumber = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, whatsappNumber } })); }} />
              <span className="mt-1 block text-xs font-normal text-ink/70">Vacío = el número configurado en el servidor{props.envWhatsapp ? "" : " (hoy no hay ninguno: la tienda funciona en modo demostración)"}.</span>
              {err("contact.whatsappNumber")}
            </label>
            <label className="block text-sm font-semibold">Horario de atención o retiro
              <input className={field} maxLength={160} value={c.contact.hours} placeholder="Ej.: lunes a viernes de 14 a 19 (vacío = se consulta por WhatsApp)" onChange={(e) => { const hours = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, hours } })); }} />
            </label>
            <div className="text-sm"><p className="font-semibold">Dirección de retiro</p><p className="mt-1 min-h-11 rounded-md border border-ink/15 bg-paper-2 px-3 py-2">{props.pickupAddress}</p><p className="mt-1 text-xs text-ink/70">Figura en los mensajes de pedido ya enviados y en los nuevos; no se edita desde acá.</p></div>
            <label className="block text-sm font-semibold">Aviso de retiro
              <textarea className={`${field} py-2`} rows={2} maxLength={240} value={c.contact.pickupNote} placeholder={props.defaults.pickupNote} onChange={(e) => { const pickupNote = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, pickupNote } })); }} />
            </label>
            <label className="block text-sm font-semibold">Texto de envíos
              <textarea className={`${field} py-2`} rows={2} maxLength={240} value={c.contact.shippingText} placeholder={props.defaults.shippingText} onChange={(e) => { const shippingText = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, shippingText } })); }} />
            </label>
            <label className="block text-sm font-semibold">Pago al recibir (zona)
              <textarea className={`${field} py-2`} rows={2} maxLength={160} value={c.contact.payOnDelivery} placeholder={props.defaults.payOnDelivery} onChange={(e) => { const payOnDelivery = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, payOnDelivery } })); }} />
            </label>
            <label className="block text-sm font-semibold sm:col-span-2">Medios de pago informados
              <textarea className={`${field} py-2`} rows={2} maxLength={240} value={c.contact.paymentMethodsText} placeholder={props.defaults.paymentMethodsText} onChange={(e) => { const paymentMethodsText = e.target.value; update((o) => ({ ...o, contact: { ...o.contact, paymentMethodsText } })); }} />
              <span className="mt-1 block text-xs font-normal text-ink/70">Solo informa. Los medios habilitados, las cuotas y el 10% por transferencia se calculan con las reglas de la tienda.</span>
            </label>
            <label className="block text-sm font-semibold">Facebook (opcional)
              <input className={field} maxLength={300} value={c.contact.facebook} placeholder="https://facebook.com/…" onChange={(e) => { const facebook = e.target.value.trim(); update((o) => ({ ...o, contact: { ...o.contact, facebook } })); }} />
              {err("contact.facebook")}
            </label>
            <label className="block text-sm font-semibold">TikTok (opcional)
              <input className={field} maxLength={300} value={c.contact.tiktok} placeholder="https://www.tiktok.com/@…" onChange={(e) => { const tiktok = e.target.value.trim(); update((o) => ({ ...o, contact: { ...o.contact, tiktok } })); }} />
              {err("contact.tiktok")}
            </label>
            <p className="text-xs text-ink/70 sm:col-span-2">Instagram y el grupo de WhatsApp se editan arriba, en «WhatsApp e Instagram».</p>
          </div>
        </section>

        <section className={card} aria-labelledby="contenido-preguntas">
          <h3 id="contenido-preguntas" className="scroll-mt-24 text-lg font-semibold">Preguntas frecuentes</h3>
          <p className="mt-1 text-sm text-ink/75">{c.faq.length ? `${c.faq.length} preguntas propias.` : "Sin preguntas propias: «Cómo comprar» muestra las preguntas actuales."}</p>
          {!c.faq.length && <button type="button" className={`${small} mt-2`} onClick={() => update((o) => ({ ...o, faq: props.defaultFaq.slice(0, 15) }))}>Cargar las preguntas actuales para editarlas</button>}
          <ol className="mt-3 space-y-3">
            {c.faq.map((f, i) => <li key={i} className="rounded-lg border border-ink/15 p-3">
              <label className="block text-sm font-semibold">Pregunta {i + 1}
                <input className={field} maxLength={160} value={f.q} onChange={(e) => { const q = e.target.value; update((o) => ({ ...o, faq: o.faq.map((x, j) => j === i ? { ...x, q } : x) })); }} />
              </label>
              <label className="mt-2 block text-sm font-semibold">Respuesta
                <textarea className={`${field} py-2`} rows={3} maxLength={800} value={f.a} onChange={(e) => { const a = e.target.value; update((o) => ({ ...o, faq: o.faq.map((x, j) => j === i ? { ...x, a } : x) })); }} />
              </label>
              {err(`faq.${i}`)}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={small} disabled={i === 0} onClick={() => update((o) => ({ ...o, faq: move(o.faq, i, i - 1) }))}>Subir</button>
                <button type="button" className={small} disabled={i === c.faq.length - 1} onClick={() => update((o) => ({ ...o, faq: move(o.faq, i, i + 1) }))}>Bajar</button>
                <button type="button" className={small} onClick={() => update((o) => ({ ...o, faq: o.faq.filter((_, j) => j !== i) }))}>Quitar</button>
              </div>
            </li>)}
          </ol>
          {c.faq.length < 15 && <button type="button" className={`${small} mt-3`} onClick={() => update((o) => ({ ...o, faq: [...o.faq, { q: "", a: "" }] }))}>Agregar pregunta</button>}
        </section>

        {preview && <section className={card} aria-labelledby="contenido-vista-previa" data-testid="vista-previa">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="contenido-vista-previa" className="text-lg font-semibold">Vista previa (solo la ves vos)</h3>
            <button type="button" className="text-sm font-semibold underline" onClick={() => setPreview(null)}>Cerrar vista previa</button>
          </div>
          <div className="mt-3 flex flex-wrap items-start gap-4 overflow-x-auto">
            <figure><figcaption className="mb-1 text-xs font-semibold">Celular · 390 px</figcaption>
              <iframe title="Vista previa en celular" src={`${preview.path}${preview.path.includes("?") ? "&" : "?"}vp=${preview.stamp}`} className="h-[640px] w-[390px] rounded-lg border border-ink/25 bg-white" />
            </figure>
            <figure className="min-w-0 flex-1"><figcaption className="mb-1 text-xs font-semibold">Escritorio · 1280 px (reducido)</figcaption>
              <div className="h-[640px] w-[640px] overflow-hidden rounded-lg border border-ink/25 bg-white">
                <iframe title="Vista previa en escritorio" src={`${preview.path}${preview.path.includes("?") ? "&" : "?"}vp=${preview.stamp}d`} className="h-[1280px] w-[1280px] origin-top-left scale-50" />
              </div>
            </figure>
          </div>
        </section>}

        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-t-xl border border-ink/15 bg-white p-3 shadow-sm sm:px-5">
          <span className={`text-sm font-semibold ${dirty ? "text-vermilion" : "text-ink/70"}`} data-testid="estado-contenido">{dirty ? "Cambios sin publicar" : "Todo publicado"}</span>
          <label className="text-sm">Ver
            <select className="ml-1 min-h-11 rounded-md border border-ink/40 bg-white px-2" value={previewPath} onChange={(e) => setPreviewPath(e.target.value)}>
              <option value="/">Portada</option>
              <option value="/como-comprar">Cómo comprar</option>
              <option value="/carrito">Carrito</option>
            </select>
          </label>
          <button type="button" onClick={showPreview} className="min-h-11 rounded-lg border border-ink px-4 text-sm font-semibold hover:bg-paper-2">Vista previa celular y escritorio</button>
          <button type="button" onClick={publish} disabled={!dirty && !hasDraft} className="min-h-11 rounded-lg bg-ink px-5 text-sm font-semibold text-paper hover:bg-emerald disabled:opacity-50">{busy ? "Guardando…" : "Publicar cambios"}</button>
          <button type="button" onClick={discard} disabled={!dirty && !hasDraft} className="min-h-11 px-2 text-sm font-semibold underline disabled:opacity-50">Descartar cambios sin publicar</button>
          <button type="button" onClick={() => update(() => props.empty)} className="min-h-11 px-2 text-sm underline">Restaurar valores iniciales</button>
          {notice && <p className={`w-full text-sm font-semibold ${notice.error ? "text-vermilion" : "text-emerald"}`} role={notice.error ? "alert" : "status"}>{notice.text}</p>}
        </div>
      </fieldset>
    </section>
  );
}
