import Link from "next/link";
import { COVER_DAYS, type TopProduct } from "@/features/ventas/mas-vendidos";

const SHOWN = 8;

/** Inicio del panel: productos más vendidos (minorista + mayorista) y cuántas unidades conviene comprar. */
export function TopProducts({ rows }: { rows: TopProduct[] }) {
  return <section className="mt-5 rounded-xl border border-ink/15 bg-white p-3 sm:p-4" aria-labelledby="h-mas-vendidos" data-testid="mas-vendidos">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="h-mas-vendidos" className="text-lg font-bold tracking-tight">Más vendidos y cuánto comprar</h2>
      {rows.length > 0 && <Link href="/admin/ventas/unidades" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald underline">Ver todos ({rows.length})</Link>}
    </div>
    {!rows.length ? <p className="text-sm">Todavía no hay ventas.</p> : <>
      <ol className="divide-y divide-ink/10">{rows.slice(0, SHOWN).map((p, i) => <li key={p.productId} className="grid grid-cols-[1.25rem_minmax(0,1fr)_3.5rem_4rem] items-center gap-2 py-2.5 text-sm sm:grid-cols-[1.5rem_minmax(0,1fr)_6rem_6rem] sm:gap-4">
        <span className="text-ink/60 tabular-nums">{i + 1}</span>
        <div className="min-w-0"><p className="break-words font-semibold">{p.title}</p>
          <p className="text-xs text-ink/70">{p.retail} por menor · {p.wholesale} por mayor · Stock: {p.stock ?? "sin cargar"}{p.incoming > 0 && ` · En camino: ${p.incoming}`}{p.owed > 0 && ` · Falta en pedidos: ${p.owed}`}</p></div>
        <p className="text-right"><b className="block text-lg leading-tight tabular-nums">{p.units}</b><span className="text-xs text-ink/70">vendidas</span></p>
        <p className={`rounded-lg px-1 py-1 text-center ${p.buy ? "bg-gold/25" : "bg-paper-2"}`}><b className="block text-lg leading-tight tabular-nums">{p.buy || "—"}</b><span className="text-xs text-ink/75">{p.buy ? "comprar" : "alcanza"}</span></p>
      </li>)}</ol>
      <p className="mt-2 text-xs text-ink/70">Comprar = lo que falta para tus pedidos + lo vendido en los últimos {COVER_DAYS} días − tu stock − lo que viene en camino sin dueño. Es una guía al ritmo actual.</p>
    </>}
  </section>;
}
