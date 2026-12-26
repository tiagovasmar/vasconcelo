import { Sheet } from "@/components/admin-sheet";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { adminSearch, exactRef, type SearchHit } from "@/features/admin/buscar";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

const ORDER: SearchHit["kind"][] = ["Venta", "Pedido", "Cliente", "Producto", "Compra", "Despacho"];

export default async function Buscar({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  await requireAdmin("/admin/buscar");
  const raw = (await searchParams).q;
  const q = typeof raw === "string" ? raw.trim() : "";
  const db = getDb();
  const direct = q ? await exactRef(db, q) : null;
  if (direct) redirect(direct);
  const hits = await adminSearch(db, q);
  const groups = ORDER.map((kind) => ({ kind, items: hits.filter((h) => h.kind === kind) })).filter((g) => g.items.length);

  return <div className="mx-auto max-w-[1680px] px-4 py-6 sm:px-8 sm:py-8">
    <p className="eyebrow text-emerald">Buscar en el panel</p>
    <form action="/admin/buscar" className="mt-3 flex gap-2" role="search">
      <input type="search" name="q" defaultValue={q} autoFocus placeholder="Referencia (VT-…, CO-…), cliente, producto o proveedor" aria-label="Buscar en el panel" className="min-h-12 min-w-0 flex-1 rounded-lg border border-ink/40 bg-white px-3 text-base" />
      <button className="min-h-12 rounded-lg bg-ink px-5 font-semibold text-paper">Buscar</button>
    </form>
    <p className="mt-2 text-xs text-ink/65">Con una referencia exacta (por ejemplo VT-29Q7KAKG) vas directo a esa ficha.</p>
    {q.length > 0 && q.length < 2 && <p className="mt-6 text-sm">Escribí al menos 2 letras.</p>}
    {q.length >= 2 && hits.length === 0 && <p className="mt-6 text-sm" data-testid="buscar-sin-resultados">No encontré nada con «{q}».</p>}
    <div className="mt-6 grid gap-5" data-testid="buscar-resultados">{groups.map((g) => <section key={g.kind} aria-labelledby={`h-${g.kind}`}>
      <h2 id={`h-${g.kind}`} className="text-sm font-bold uppercase tracking-wide text-ink/70">{g.kind === "Compra" ? "Compras" : g.kind === "Despacho" ? "Despachos" : `${g.kind}s`} ({g.items.length})</h2>
      <Sheet label={g.kind} className="mt-2" head={["Resultado", "Detalle"]}><tbody>{g.items.map((h) => <tr key={`${h.kind}-${h.href}-${h.title}`}>
        <th scope="row"><Link href={h.href} prefetch={false} className="font-semibold underline max-lg:inline-flex max-lg:min-h-11 max-lg:items-center">{h.title}</Link></th><td data-label="Detalle" data-text="wide">{h.detail}</td>
      </tr>)}</tbody></Sheet>
    </section>)}</div>
  </div>;
}
