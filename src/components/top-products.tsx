import { hasAsset } from "@/components/slot";
import Link from "next/link";
import { COVER_DAYS, type TopProduct } from "@/features/ventas/mas-vendidos";

const SHOWN = 8;
const SHOWN_MOBILE = 6;

/** Las fotos subidas ya tienen una versión chica; las del catálogo se piden reducidas. */
const thumbOf = (src: string) => src.startsWith("/images/uploads/") ? src.replace(/\.webp$/, "-t.webp") : `/_next/image?url=${encodeURIComponent(src)}&w=256&q=60`;

/** Inicio del panel: productos más vendidos (minorista + mayorista) y cuántas unidades conviene comprar. */
export function TopProducts({ rows }: { rows: TopProduct[] }) {
  return <section className="mt-5 rounded-xl border border-ink/15 bg-white p-3 sm:p-4" aria-labelledby="h-mas-vendidos" data-testid="mas-vendidos">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="h-mas-vendidos" className="text-lg font-bold tracking-tight">Más vendidos y cuánto comprar</h2>
      {rows.length > 0 && <Link href="/admin/ventas/unidades" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline">Ver todos ({rows.length})</Link>}
    </div>
    {!rows.length ? <p className="text-sm">Todavía no hay ventas.</p> : <>
      <ol className="mt-1 grid grid-cols-2 gap-2 lg:grid-cols-4">{rows.slice(0, SHOWN).map((p, i) => <li key={p.productId} className={i >= SHOWN_MOBILE ? "max-lg:hidden" : undefined}>
        <Link href={p.productId.startsWith("interno-") ? "/admin/ventas/unidades" : `/admin/productos/${p.productId}`} prefetch={false} className="flex h-full min-w-0 flex-col gap-2 rounded-lg border border-ink/15 p-2 hover:border-emerald sm:flex-row sm:items-center">
          <span className="relative flex h-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-paper-2 p-1 sm:h-20 sm:w-20">
            {p.image && hasAsset(p.image)
              // eslint-disable-next-line @next/next/no-img-element -- miniatura chica del panel, ya reducida
              ? <img src={thumbOf(p.image)} alt="" width={80} height={80} loading="lazy" className="h-full w-full object-contain" />
              : <span className="text-center text-[0.65rem] text-ink/70">Sin foto</span>}
            <span className="absolute left-0 top-0 rounded-br-md bg-emerald px-1.5 text-xs font-bold text-gold">{i + 1}</span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="line-clamp-2 text-xs font-semibold leading-tight" title={p.title}>{p.title}</span>
            <span className="text-xs text-ink/75"><b className="text-base tabular-nums text-ink">{p.units}</b> {p.units === 1 ? "vendida" : "vendidas"}</span>
            <span className={`mt-auto self-start rounded-md px-1.5 py-0.5 text-xs font-bold ${p.buy ? "bg-gold/35" : "bg-paper-2 font-medium text-ink/75"}`}>{p.buy ? `Comprar ${p.buy}` : "Stock alcanza"}</span>
          </span>
        </Link>
      </li>)}</ol>
      <p className="mt-2 text-xs text-ink/70">Comprar = lo que falta para tus pedidos + lo vendido en los últimos {COVER_DAYS} días − tu stock − lo que viene en camino sin dueño. Es una guía al ritmo actual.</p>
    </>}
  </section>;
}
