import { resolvedContact, storeContentOnce } from "@/features/admin/storefront-content";
import type { Metadata } from "next";
import { paraCompartir } from "@/content/vistas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Price } from "@/components/price";
import { FxNote } from "@/components/fx-note";
import { SingleBuy } from "@/components/single-buy";
import { SingleZoom } from "@/components/single-zoom";
import { hasAsset } from "@/components/slot";
import { store } from "@/content/store";
import { buildDescriptions, buildSeo, verificationLink } from "@/features/singles/modelo";
import { publicSingles } from "@/features/singles/publico";

/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;
/** Ninguna ficha se arma al compilar: cada una se guarda con su primera visita. */
export const generateStaticParams = () => [];

async function find(slug: string) {
  return (await publicSingles()).find((i) => i.product.slug === slug) ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const item = await find((await params).slug);
  if (!item) return { title: "Carta no disponible" };
  const seo = buildSeo(item.product.title, item.product.description, store.name);
  return { title: { absolute: seo.title }, description: seo.description, ...paraCompartir("singles", item.product.images.find((i) => hasAsset(i.src) && i.status !== "demo")?.src, item.product.title) };
}

export default async function SinglePage({ params }: { params: Promise<{ slug: string }> }) {
  const item = await find((await params).slug);
  if (!item) notFound();
  const { product: p, card: c } = item;
  const available = c.display === "publicado" && p.active && (p.stockQuantity ?? 0) > 0;
  const photos = p.images.filter((i) => i.status !== "demo" && hasAsset(i.src));
  const reference = photos.some((i) => i.source === "supplier");
  // La ficha pública se arma SOLO con los datos públicos (los dudosos ya vienen vacíos).
  const desc = buildDescriptions({
    franchise: c.franchise, characterName: c.character, cardName: c.cardName, setName: c.setName, setCode: c.setCode, cardNumber: c.cardNumber, rarity: c.rarity,
    year: c.year, language: c.language, variant: c.variant, illustrationType: c.illustrationType, grader: c.grader, grade: c.grade, gradeLabel: c.gradeLabel,
    labelType: null, certNumber: c.certNumber, conditionNote: c.conditionNote,
  }, {}, { photoIsReference: reference });
  const verify = verificationLink(c.grader, c.certNumber);
  const contact = resolvedContact(await storeContentOnce());

  return (
    <div className="paper-texture">
      <nav aria-label="Ruta" className="mx-auto max-w-[1440px] px-4 pt-4 text-sm sm:px-8"><Link href="/singles" className="underline underline-offset-4">Singles</Link> <span aria-hidden="true">/</span> <span className="text-ink/70">{c.cardName}</span></nav>
      <section className="mx-auto grid max-w-[1440px] gap-6 px-4 py-4 sm:px-8 sm:py-8 lg:grid-cols-[1.1fr_.9fr] lg:gap-12" aria-labelledby="single-title">
        <div className="lg:col-start-2 lg:row-start-1">
          <p className="eyebrow text-vermilion">Carta individual{c.gradeText ? ` · ${c.gradeText}` : " · sin gradear"}</p>
          <h1 id="single-title" className="display mt-2 text-[clamp(1.8rem,5vw,3.6rem)] normal-case leading-[.98]">{p.title}</h1>
        </div>
        <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {photos.length ? (
            <SingleZoom shots={photos.map((i) => ({ src: i.src, alt: i.alt, width: i.width, height: i.height, label: i.source === "supplier" ? "Foto de referencia del proveedor, con uso confirmado por la tienda: pedinos fotos del ejemplar si las necesitás." : "Foto del ejemplar que se vende." }))} />
          ) : (
            <p className="flex aspect-[3/4] items-center justify-center border border-dashed border-ink/30 bg-white/60 p-6 text-center text-sm text-ink/70">Foto del ejemplar pendiente. Consultanos por WhatsApp y te la mandamos.</p>
          )}
        </div>
        <div className="lg:col-start-2 lg:row-start-2">
          <Price product={p} size="page" />
          <FxNote className="mt-1" />
          <p className={`mt-2 text-sm font-semibold ${available ? "text-emerald" : "text-ink/80"}`} data-testid="single-disponibilidad">
            {available ? "Disponible · 1 unidad (ejemplar único)" : c.display === "proximamente" ? "Próximamente: la carta todavía no llegó. Consultanos por WhatsApp." : "No disponible"}
          </p>
          <SingleBuy productId={p.id} title={p.title} imageSrc={photos[0]?.src ?? null} priceMinor={p.priceMinor} available={available} size="page" />
          <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-ink/15 pt-4 text-sm" data-testid="single-datos">
            {desc.features.map(([k, v]) => <div key={k} className="contents"><dt className="text-ink/65">{k}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
          {c.graded && (
            <p className="mt-3 text-sm text-ink/80">
              {verify ? <><a href={verify.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">{verify.label} ↗</a>. </> : c.certNumber ? "Podés verificar el número de certificación en el sitio de la empresa. " : null}
              La certificación la emite la empresa de grading; la tienda no la modifica.
            </p>
          )}
          <section className="mt-4 space-y-1 border border-ink/15 bg-white p-3 text-sm text-ink/80" aria-label="Entrega y retiro">
            <p><b>Retiro coordinado.</b> Retiro en {contact.pickupAddress}. {contact.pickupNote}</p>
            <p><b>Envíos.</b> {contact.shippingText}</p>
          </section>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 pb-16 sm:px-8" aria-labelledby="h-desc">
        <h2 id="h-desc" className="display text-3xl normal-case">Qué estás comprando</h2>
        <p className="mt-3 text-base leading-relaxed">{p.description !== desc.short ? p.description : desc.long}</p>
      </section>
    </div>
  );
}
