import Link from "next/link";
import { when } from "@/features/consultas/ui";
import { AdminStorefrontSettings } from "@/components/admin-storefront-settings";
import { AdminStorefrontContent } from "@/components/admin-storefront-content";
import { defaultFaq } from "@/content/faq";
import { PICKUP_ADDRESS } from "@/content/checkout-options";
import { bannerImageChoices, CONTENT_DEFAULTS, emptyContent, readStoreContent } from "@/features/admin/storefront-content";
import { envWhatsappNumber } from "@/features/inquiries/config";
import { listExpansions } from "@/features/catalog/data";
import { banners } from "@/content/banners";
import { getDb } from "@/db/client";
import { readStorefrontConfig } from "@/features/admin/storefront";
import { listProducts } from "@/features/catalog/data";
import { freeIncomingProducts } from "@/features/importaciones/free-incoming";
import { AdminForm } from "@/components/admin-form";
import { getShippingRates } from "@/features/inquiries/envio-tarifas";
import { requireAdmin } from "@/server/admin";

const pesos = (minor: number) => String(minor / 100).replace(".", ",");

export const dynamic = "force-dynamic";

export default async function StorefrontSettingsPage() {
  await requireAdmin("/admin/tienda");
  const db = getDb();
  const [{ config, version }, products, incoming, content, expansions, shipping] = await Promise.all([
    readStorefrontConfig(db), listProducts(), freeIncomingProducts(db), readStoreContent(db), listExpansions(), getShippingRates(db),
  ]);
  const options = products.filter((p) => !p.retired).map(({ id, title, sku }) => ({ id, title, sku, automatic: incoming.has(id) }))
    .sort((a, b) => Number(b.automatic || Boolean(config.products[b.id])) - Number(a.automatic || Boolean(config.products[a.id])) || a.title.localeCompare(b.title, "es"));
  const bannerOptions = banners.map(({ expansionId, title, code }) => ({ id: expansionId, title, code }));

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Configuración</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Configuración de la tienda</h1>
      <nav className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold" aria-label="Ajustes de esta página">
        <a href="#config-inicio" className="underline underline-offset-4">Secciones de la portada</a>
        <a href="#config-carrusel" className="underline underline-offset-4">Banners</a>
        <a href="#config-correo" className="underline underline-offset-4">Costo del correo</a>
        <a href="#config-social" className="underline underline-offset-4">WhatsApp e Instagram</a>
        <a href="#config-proximamente" className="underline underline-offset-4">Próximamente</a>
        <a href="#contenido-titulo" className="underline underline-offset-4">Textos, banners, destacados y contacto</a>
        <Link href="/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">Abrir portada <span className="sr-only">(en otra pestaña)</span></Link>
      </nav>
      <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold" aria-label="Otros ajustes de la tienda">
        <Link href="/admin/mayoristas#condiciones-mayoristas" className="underline underline-offset-4">Condiciones mayoristas</Link>
        <Link href="/admin/mayoristas#whatsapp-pedidos" className="underline underline-offset-4">WhatsApp de pedidos mayoristas</Link>
        <Link href="/admin/promociones" className="underline underline-offset-4">Promociones</Link>
      </nav>
      <section id="config-correo" aria-labelledby="config-correo-titulo" className="mt-6 scroll-mt-4 rounded-xl border border-ink/15 bg-white p-4 sm:p-5">
        <h2 id="config-correo-titulo" className="text-lg font-semibold">Costo del correo</h2>
        <p className="mt-1 text-sm text-ink/75">Costo aproximado de un envío a domicilio. El cliente paga la mitad en el checkout y la otra mitad la ponés vos. {shipping.updatedAt === null ? "Son las tarifas de lista de Correo Argentino para hasta 1 kg, vigentes desde el 1/12/2026." : `Última edición: ${when(shipping.updatedAt)}.`}</p>
        <div className="mt-3"><AdminForm key={shipping.updatedAt} endpoint="/api/admin/tienda/correo" method="PATCH" idempotent={false} resetAfterSave={false} testId="tarifas-correo" fields={[
          { name: "zone1Minor", label: "CABA, Buenos Aires, Córdoba, Entre Ríos, La Pampa y Santa Fe", type: "pesos", required: true, defaultValue: pesos(shipping.rates.zone1Minor) },
          { name: "zone2Minor", label: "Resto del país", help: "Cuyo, NEA, Catamarca, La Rioja, Neuquén, Río Negro, Santiago del Estero y Tucumán.", type: "pesos", required: true, defaultValue: pesos(shipping.rates.zone2Minor) },
          { name: "zone3Minor", label: "Salta, Jujuy, Chubut, Santa Cruz y Tierra del Fuego", type: "pesos", required: true, defaultValue: pesos(shipping.rates.zone3Minor) },
        ]} submit="Guardar costos" ok="Guardado. Vale para las compras nuevas." /></div>
      </section>
      <AdminStorefrontSettings initial={config} version={version} options={options} bannerOptions={bannerOptions} />
      <AdminStorefrontContent initial={content.content} version={content.version} draft={content.draft} empty={emptyContent}
        defaults={CONTENT_DEFAULTS} defaultFaq={defaultFaq(CONTENT_DEFAULTS.payOnDelivery)} pickupAddress={PICKUP_ADDRESS} envWhatsapp={envWhatsappNumber()}
        products={products.filter((p) => !p.retired).map((p) => ({ id: p.id, label: p.title, hint: p.sku }))}
        collections={expansions.map((e) => ({ id: e.id, label: e.name, hint: [e.code, e.language.toUpperCase()].filter(Boolean).join(" · ") }))}
        banners={banners.map((b) => ({ id: b.expansionId, title: b.title, code: b.code, tagline: b.tagline, image: b.art.src }))} images={[...new Set([...bannerImageChoices, ...banners.map((b) => b.art.src)])].sort()} />
    </div>
  );
}
