import Link from "next/link";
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
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

export default async function StorefrontSettingsPage() {
  await requireAdmin("/admin/tienda");
  const db = getDb();
  const [{ config, version }, products, incoming, content, expansions] = await Promise.all([
    readStorefrontConfig(db), listProducts(), freeIncomingProducts(db), readStoreContent(db), listExpansions(),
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
      <AdminStorefrontSettings initial={config} version={version} options={options} bannerOptions={bannerOptions} />
      <AdminStorefrontContent initial={content.content} version={content.version} draft={content.draft} empty={emptyContent}
        defaults={CONTENT_DEFAULTS} defaultFaq={defaultFaq(CONTENT_DEFAULTS.payOnDelivery)} pickupAddress={PICKUP_ADDRESS} envWhatsapp={envWhatsappNumber()}
        products={products.filter((p) => !p.retired).map((p) => ({ id: p.id, label: p.title, hint: p.sku }))}
        collections={expansions.map((e) => ({ id: e.id, label: e.name, hint: [e.code, e.language.toUpperCase()].filter(Boolean).join(" · ") }))}
        banners={banners.map((b) => ({ id: b.expansionId, title: b.title, code: b.code, tagline: b.tagline, image: b.art.src }))} images={[...new Set([...bannerImageChoices, ...banners.map((b) => b.art.src)])].sort()} />
    </div>
  );
}
