import { paraCompartir } from "@/content/vistas";
import { Price } from "@/components/price";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductImage } from "@/components/product-image";
import { storefrontOnce } from "@/features/admin/storefront";
import { listProducts } from "@/features/catalog/data";
import { publicUpcoming, upcomingArrivalLabel } from "@/features/importaciones/public-upcoming";

/** Página guardada ya armada: se rehace al cambiar algo en el panel, con cada venta y con el dólar del día (src/server/paginas.ts). 24 h es el tope de seguridad. */
export const revalidate = 86400;
export const metadata = { title: "Próximamente", description: "Productos que están por llegar a la tienda.", ...paraCompartir("proximamente") };

export default async function UpcomingPage() {
  if (!(await storefrontOnce()).upcomingEnabled) notFound();
  const [products, quantities] = await Promise.all([listProducts(), publicUpcoming()]);
  const upcoming = products.filter((p) => quantities.has(p.id));
  return <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-8">
    <p className="eyebrow text-emerald">Vasconcelo</p>
    <h1 className="mt-2 text-4xl font-semibold">Próximamente</h1>
    <p className="mt-2 max-w-xl text-sm text-ink/75">Conocé los próximos ingresos de la tienda.</p>
    {!upcoming.length && <p className="mt-6 rounded-xl border border-ink/20 bg-white p-4">Todavía no hay ingresos anunciados.</p>}
    <ul className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {upcoming.map((p) => <li className="min-w-0 overflow-hidden rounded-xl border border-ink/20 bg-white" key={p.id}>
        <Link prefetch={false} href={`/productos/${p.slug}#reservar`} className="flex h-full flex-col">
          <div className="relative aspect-[4/3] bg-paper-2"><ProductImage product={p} sizes="(min-width:768px) 270px, 45vw" /></div>
          <div className="flex flex-1 flex-col p-3">
            {quantities.get(p.id)?.low && <span className="mb-2 self-start rounded-full bg-gold px-2 py-1 text-xs font-bold">Bajo stock</span>}
            <p className="text-xs font-bold uppercase tracking-wide text-emerald">{quantities.get(p.id)?.traveling ? "En camino" : "Próximamente"}</p>
            <h2 className="mt-1 break-words text-base font-semibold">{p.title}</h2>
            {quantities.get(p.id)?.fromPurchase && <p className="mt-1 text-sm">{upcomingArrivalLabel(p.id, quantities.get(p.id)?.availableAt)}</p>}
            <Price className="mt-auto pt-3" product={p}/>
            <span className="mt-3 rounded-lg bg-emerald py-3 text-center text-sm font-bold text-white">Reservar →</span>
          </div>
        </Link>
      </li>)}
    </ul>
  </div>;
}
