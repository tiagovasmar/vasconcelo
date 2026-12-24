import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { catalog } from "@/content/catalog";
import { listAudit } from "@/features/catalog/overrides";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { requireAdmin } from "@/server/admin";

export const dynamic = "force-dynamic";

const FIELDS: Record<string, string> = { price_ars_minor: "Precio fijo (ARS)", promo_combo: "Promoción caja + sobres", price_usd_minor: "Precio base (USD)", order_only: "Por encargo", title: "Título", description: "Descripción", gallery: "Fotos", gallery_reset: "Fotos restablecidas al código", price_minor: "Precio (ARS, anterior)", stock_quantity: "Stock", max_per_order: "Máx. por pedido", visible: "Visibilidad", reset: "Restablecido al código" };
const when = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));

function value(field: string, raw: string, priceOnly = false, fixedArs = false): string {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return raw;
  }
  if (field === "reset") {
    const o = v as { priceUsdMinor?: number | null; priceArsMinor?: number | null; legacyPriceMinor?: number | null; priceMinor?: number | null; stockQuantity: number | null; maxPerOrder: number | null; visible: boolean } | null;
    if (!o) return "pendiente";
    const fallbackArs = o.legacyPriceMinor ?? o.priceMinor;
    const price = o.priceArsMinor != null ? formatARS(o.priceArsMinor)
      : fixedArs ? "Precio del catálogo"
        : o.priceUsdMinor != null ? formatUSD(o.priceUsdMinor)
          : fallbackArs != null ? formatARS(fallbackArs) : "pendiente";
    return priceOnly ? price : `precio ${price}, stock ${o.stockQuantity ?? "pendiente"}, máx. ${o.maxPerOrder ?? "sin tope"}, ${o.visible ? "visible" : "oculto"}`;
  }
  if (field === "price_usd_minor") return v === null ? "pendiente" : formatUSD(v as number);
  if (field === "price_ars_minor") return v === null ? "el inicial del catálogo" : formatARS(v as number);
  if (field === "store_offer") {
    const o = v as { currency: "usd" | "ars"; priceMinor: number; until: string } | null;
    return o ? `${o.currency === "usd" ? formatUSD(o.priceMinor) : formatARS(o.priceMinor)} hasta el ${o.until.slice(8, 10)}/${o.until.slice(5, 7)}` : "sin oferta";
  }
  if (field === "promo_combo") {
    const c = v as { enabled?: boolean; boxIds?: string[]; boosterIds?: string[] };
    return `${c.enabled ? "activada" : "desactivada"} · ${c.boxIds?.length ?? 0} cajas · ${c.boosterIds?.length ?? 0} sobres`;
  }
  if (field === "order_only") return v ? "sí" : "no";
  if (field === "title" || field === "description") return v === null ? "(el del catálogo)" : String(v).slice(0, 140);
  if (field === "gallery" || field === "gallery_reset") return Array.isArray(v) ? `${v.length} foto${v.length === 1 ? "" : "s"}: ${(v as Array<{ src: string }>).map((x) => x.src.split("/").pop()).join(", ")}`.slice(0, 220) : String(v);
  if (field === "price_minor") return v === null ? "pendiente" : formatARS(v as number);
  if (field === "stock_quantity") return v === null ? "pendiente" : String(v);
  if (field === "max_per_order") return v === null ? "sin tope" : String(v);
  if (field === "visible") return v ? "visible" : "oculto";
  return String(v);
}

export default async function Historial({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/historial");
  const sp = await searchParams;
  const pricesOnly = sp.tipo === "precios";
  const productId = typeof sp.producto === "string" ? sp.producto.slice(0, 80) : undefined;
  const product = productId ? catalog.products.find((p) => p.id === productId) : undefined;
  if (pricesOnly && !product) notFound();
  const page = pricesOnly && typeof sp.pagina === "string" && /^\d{1,5}$/.test(sp.pagina) ? Math.max(1, Number(sp.pagina)) : 1;
  const pageSize = pricesOnly ? 60 : 300;
  const logged = await listAudit(getDb(), { productId: product?.id, pricesOnly, limit: pageSize + Number(pricesOnly), offset: (page - 1) * pageSize });
  const rows = logged.slice(0, pageSize);
  const pricePage = (number: number) => "/admin/historial?" + new URLSearchParams({ producto: product?.id ?? "", tipo: "precios", pagina: String(number) });
  const title = new Map<string, string>([...catalog.products.map((p): [string, string] => [p.id, p.title]), ["promo-combo", "Promoción caja + sobres"]]);
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{pricesOnly ? "Historial de precios" : "Historial de cambios"}</h1>
      <p className="mt-2 text-sm text-ink/75">
        {pricesOnly && product ? <><b>{product.title}</b> · <span className="font-mono">{product.sku}</span></> : product ? <>Cambios de <b>{product.title}</b>. <Link href="/admin/historial" className="underline">Ver todos</Link></> : "Los últimos 300 cambios de precio, stock, máximo por pedido y visibilidad: quién, cuándo, valor anterior y valor nuevo."}
      </p>
      {pricesOnly && product && <div className="mt-2 flex flex-wrap gap-x-4 text-sm font-semibold">
        <Link href={"/admin/productos?q=" + encodeURIComponent(product.sku)} className="inline-flex min-h-10 items-center underline">Volver a precios y stock</Link>
        <Link href={"/admin/historial?producto=" + encodeURIComponent(product.id)} className="inline-flex min-h-10 items-center underline">Ver todos los cambios del producto</Link>
      </div>}
      {rows.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70" data-testid="historial-vacio">{page > 1 ? "No hay cambios en esta página." : pricesOnly ? "Todavía no hay cambios de precio registrados para este producto." : "Todavía no hay cambios registrados."}</p>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-xl border border-ink/15 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="historial">
            <thead className="bg-paper text-xs uppercase tracking-wide text-ink/70">
              <tr><th scope="col" className="px-3 py-2">Cuándo</th><th scope="col" className="px-3 py-2">Quién</th>{!pricesOnly && <th scope="col" className="px-3 py-2">Producto</th>}<th scope="col" className="px-3 py-2">Dato</th><th scope="col" className="px-3 py-2">Antes</th><th scope="col" className="px-3 py-2">Ahora</th></tr>
            </thead>
            <tbody className="divide-y divide-ink/10">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2">{when(r.createdAt)}</td>
                  <td className="px-3 py-2">{r.userEmail}</td>
                  {!pricesOnly && <td className="px-3 py-2"><span className="block font-medium">{title.get(r.productId) ?? r.productId}</span><span className="font-mono text-xs text-ink/60">{r.sku}</span></td>}
                  <td className="px-3 py-2">{FIELDS[r.field] ?? r.field}</td>
                  <td className="px-3 py-2">{value(r.field, r.oldValue, pricesOnly, product?.priceBase === "ars")}</td>
                  <td className="px-3 py-2 font-medium">{value(r.field, r.newValue, pricesOnly, product?.priceBase === "ars")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pricesOnly && (page > 1 || logged.length > pageSize) && <nav aria-label="Páginas del historial de precios" className="mt-4 flex items-center gap-4 text-sm">
        {page > 1 && <Link className="py-2 font-semibold underline" href={pricePage(page - 1)}>Más recientes</Link>}
        <span>Página {page}</span>
        {logged.length > pageSize && <Link className="py-2 font-semibold underline" href={pricePage(page + 1)}>Más antiguos</Link>}
      </nav>}
    </div>
  );
}
