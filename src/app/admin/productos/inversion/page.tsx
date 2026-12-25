import Image from "next/image";
import Link from "next/link";
import { getDb } from "@/db/client";
import { currentRate } from "@/features/fx/service";
import { investRanking } from "@/features/ventas/inversion";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";
import { InvestBoard } from "./board";

const day = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
const Photo = ({ src }: { src: string | null }) => <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-paper-2">
  {src && <Image src={src} alt="" width={56} height={56} className="size-full object-contain" />}</span>;

export default async function InvestPage() {
  await requireAdmin("/admin/productos/inversion");
  const db = getDb();
  const { since, rows, pending } = await investRanking(db);
  const { rate10k } = await currentRate(db);
  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-6">
    <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">En qué invertir</h1>
    <p className="max-w-2xl text-sm text-ink/75">Poné un monto y mirá cuánto ganarías con cada producto. Tocá «+» para probar otros precios. {since !== null && <>Usa solo costos de compras asignadas a pedidos por mayor, desde el {day.format(since)}. La velocidad suma ventas por mayor y por menor.</>}</p>
    {since === null ? <p className="mt-6 rounded-xl border border-ink/15 bg-white p-5 text-sm">Todavía no hay pedidos por mayor con compras asignadas. Asigná las unidades de una compra desde el pedido y aparecen acá.</p> : <>
      {rows.length ? <InvestBoard rows={rows} rate={rate10k} />
        : <p className="mt-4 rounded-xl border border-ink/15 bg-white p-4 text-sm">Ningún producto tiene el costo completo todavía. Abajo está lo que falta cargar.</p>}
      {pending.length > 0 && <section className="mt-6" aria-labelledby="faltan">
        <h2 id="faltan" className="text-lg font-semibold">Falta un dato para sumarlos ({pending.length})</h2>
        <ul className="mt-2 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white">{pending.map((p) => <li key={p.productId} className="flex items-start gap-3 p-3" data-testid="inversion-pendiente"><Photo src={p.image} />
          <div className="min-w-0 text-sm"><h3 className="font-semibold">{p.title}</h3>
            {p.beforeTaxMinor !== null && <p className="text-ink/75">Antes de impuestos te deja <b className="text-ink">{formatARS(p.beforeTaxMinor)}</b> por unidad.</p>}
            <ul>{p.missing.map((m) => <li key={m.what + m.href}><Link href={m.href} prefetch={false} className="inline-flex min-h-8 items-center text-emerald underline underline-offset-2">{m.what === "despacho" ? `Sin despachar en la ${m.where}` : `Falta ${m.what === "precio" ? "el precio" : m.what} en ${m.where}`}</Link></li>)}</ul></div></li>)}</ul>
      </section>}
    </>}
  </div>;
}
