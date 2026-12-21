import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Marketing y contenido" };

const CARDS = [
  { href: "/admin/marketing/ofertas", title: "Ofertas para WhatsApp", text: "Elegí un producto y el precio de oferta. Claude puede ayudarte con el título y el mensaje. Descargá la placa con el precio anterior tachado." },
  { href: "/admin/marketing/historias", title: "Generar historias", text: "Elegí singles o productos, generá una campaña de historias con fotos, nombres y precios, revisala y descargala en PNG." },
  { href: "/admin/marketing/plantillas", title: "Plantillas", text: "Single Premium, Personaje destacado, Catálogo 2×2, Nuevos ingresos, Precio accesible, Vendido y las interactivas." },
  { href: "/admin/marketing/campanas", title: "Campañas guardadas", text: "Borradores con productos, orden, plantillas, cotización y precios usados. Abrir, duplicar o archivar." },
  { href: "/admin/marketing/historial", title: "Historial de diseños", text: "Cada descarga o «compartir»: fecha, archivos, productos y plantillas." },
];

export default async function MarketingPage() {
  await requireAdmin("/admin/marketing");
  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-8">
      <p className="eyebrow text-emerald">Marketing y contenido</p>
      <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">Historias y ofertas</h1>
      <p className="mt-2 max-w-2xl text-sm text-ink/75">Creá piezas para Instagram y WhatsApp sin modificar los precios del catálogo. La ayuda de Claude es opcional.</p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2">
        {CARDS.map((c) => (
          <li key={c.href}><Link href={c.href} prefetch={false} className="block h-full rounded-xl border border-ink/15 bg-white p-5 hover:border-emerald/60"><span className="text-lg font-semibold text-emerald">{c.title}</span><p className="mt-2 text-sm text-ink/75">{c.text}</p></Link></li>
        ))}
      </ul>
    </div>
  );
}
