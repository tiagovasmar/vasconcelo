import Link from "next/link";
import { getDb } from "@/db/client";
import { groupShoppingList, shoppingListOrders } from "@/features/importaciones/shopping-list";
import { listTaobaoSuppliers } from "@/features/admin/taobao-suppliers";
import { PurchaseForm } from "@/components/purchase-form";
import { purchaseProducts } from "@/app/admin/compras/products";

const card = "rounded-xl border border-ink/20 bg-white p-4 sm:p-5";
const dateOf = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(ms);

export function ComprasNav({ current }: { current: "compras" | "lista" | "despachos" }) {
  const links = [["compras", "/admin/compras", "Compras"], ["lista", "/admin/compras?vista=lista", "Armar lista de compra"], ["despachos", "/admin/compras?vista=despachos", "Despachos agrupados"]] as const;
  return <nav aria-label="Compras e importaciones" className="mt-2 flex flex-wrap gap-4 text-sm font-semibold">
    {links.map(([key, href, label]) => key === current
      ? <span key={key} aria-current="page" className="min-h-11 content-center">{label}</span>
      : <Link key={key} href={href} className="min-h-11 content-center underline">{label}</Link>)}
  </nav>;
}

/**
 * Armar lista de compra: se eligen pedidos con mercadería pendiente y se ve el faltante agrupado por producto y SKU, con el desglose por pedido.
 * Con la lista se abre un borrador de compra precargado. Nada de esto marca artículos como comprados ni asigna unidades.
 */
export async function AdminShoppingList({ selected, draft }: { selected: string[]; draft: boolean }) {
  const db = getDb();
  const orders = await shoppingListOrders(db);
  const pendingOrders = orders.filter((o) => o.missing > 0 || o.lines.some((l) => l.inPurchase > 0));
  const chosen = orders.filter((o) => selected.includes(o.inquiryId));
  const products = groupShoppingList(chosen);
  const suppliers = draft && products.length ? await listTaobaoSuppliers(db) : [];
  const qs = (extra: string) => `/admin/compras?vista=lista&${selected.map((id) => `pedido=${encodeURIComponent(id)}`).join("&")}${extra}`;
  return (
    <div className="mx-auto max-w-[1080px] space-y-6 px-4 py-8 sm:px-8">
      <header>
        <p className="eyebrow text-emerald">Panel del dueño · privado</p>
        <h1 className="mt-2 text-3xl font-semibold">Compras e importaciones</h1>
        <ComprasNav current="lista" />
        <p className="mt-2 text-sm text-ink/75">Elegí los pedidos y te armamos lo que falta comprar, agrupado por producto. Armar la lista o abrir el borrador no marca nada como comprado.</p>
      </header>

      <section className={card} aria-labelledby="lista-pedidos">
        <h2 id="lista-pedidos" className="text-lg font-semibold">1. Pedidos con mercadería pendiente</h2>
        <p className="mt-1 text-sm text-ink/75">Pedidos mayoristas aprobados y encargos. No aparecen los cancelados, rechazados, eliminados ni las solicitudes sin aprobar.</p>
        {pendingOrders.length === 0 ? <p className="mt-3 text-sm">No hay pedidos con artículos pendientes de compra.</p> : <form method="get" action="/admin/compras" className="mt-3 space-y-3">
          <input type="hidden" name="vista" value="lista" />
          <ul className="divide-y divide-ink/10 rounded-lg border border-ink/15">
            {pendingOrders.map((o) => <li key={o.inquiryId} className="p-3">
              <label className="flex min-h-11 cursor-pointer items-start gap-3">
                <input type="checkbox" name="pedido" value={o.inquiryId} defaultChecked={selected.includes(o.inquiryId)} className="mt-1 size-5 accent-emerald" data-testid={`elegir-${o.inquiryId}`} />
                <span className="min-w-0 text-sm">
                  <b>{o.name ?? "Sin nombre"}</b> · <span className="font-mono text-xs">{o.inquiryId}</span> · {o.kind === "mayorista" ? "Mayorista" : "Encargo"} · {dateOf(o.createdAt)}
                  <span className="block text-ink/75">{o.missing > 0 ? `Faltan comprar ${o.missing} u.` : "Todo comprado"}{o.lines.some((l) => l.inPurchase > 0) && ` · ${o.lines.reduce((n, l) => n + l.inPurchase, 0)} u. en compras sin asignar`}
                    {" · "}{o.lines.filter((l) => l.missing > 0).map((l) => `${l.missing} × ${l.title}`).join(", ")}</span>
                </span>
              </label>
            </li>)}
          </ul>
          <button className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper">Ver lista de compra</button>
        </form>}
      </section>

      {selected.length > 0 && <section className={card} aria-labelledby="lista-productos" data-testid="lista-compra">
        <h2 id="lista-productos" className="text-lg font-semibold">2. Lo que tenés que comprar</h2>
        {chosen.length < selected.length && <p className="mt-1 text-sm text-vermilion">Algunos pedidos elegidos ya no tienen mercadería pendiente o fueron cancelados: no se incluyen.</p>}
        {products.length === 0 ? <p className="mt-2 text-sm">Los pedidos elegidos no tienen faltantes: lo que piden ya está asignado o comprado.</p> : <>
          <p className="mt-1 text-sm text-ink/75">Solo el faltante: si ya compraste o asignaste parte de una línea, se descuenta.</p>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Producto</th><th className="py-1">SKU</th><th className="py-1 text-right">A comprar</th><th className="py-1 pl-4">Por pedido</th></tr></thead>
            <tbody className="divide-y divide-ink/10">{products.map((p) => <tr key={p.productId} className="align-top" data-testid="lista-renglon">
              <td className="py-2 pr-2 font-semibold">{p.title}</td>
              <td className="py-2 pr-2 font-mono text-xs">{p.sku}</td>
              <td className="py-2 text-right text-base font-bold tabular-nums">{p.total}</td>
              <td className="py-2 pl-4"><ul className="space-y-0.5">{p.orders.map((o) => <li key={o.lineId}>
                <b className="tabular-nums">{o.missing}</b> · <Link href={`/admin/pedidos/${o.inquiryId}`} className="underline">{o.name ?? o.inquiryId}</Link> <span className="text-xs text-ink/70">({o.inquiryId}{o.covered + o.inPurchase > 0 ? ` · pidió ${o.quantity}, ya ${o.covered} asignadas${o.inPurchase ? ` y ${o.inPurchase} en compra sin asignar` : ""}` : ""})</span>
              </li>)}</ul></td>
            </tr>)}</tbody>
            <tfoot><tr className="border-t border-ink/20 font-semibold"><td className="py-2" colSpan={2}>Total</td><td className="py-2 text-right tabular-nums">{products.reduce((n, p) => n + p.total, 0)}</td><td className="py-2 pl-4 text-xs text-ink/70">{products.length} {products.length === 1 ? "producto" : "productos"} · {chosen.length} {chosen.length === 1 ? "pedido" : "pedidos"}</td></tr></tfoot>
          </table>
          {!draft && <Link href={qs("&borrador=1#borrador")} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-semibold text-paper" data-testid="crear-borrador">Ya compré: crear la compra con esta lista</Link>}
        </>}
      </section>}

      {draft && products.length > 0 && <section className={card} id="borrador" aria-labelledby="borrador-titulo">
        <h2 id="borrador-titulo" className="text-lg font-semibold">3. Compra al proveedor</h2>
        <p className="mt-1 text-sm text-ink/75">Una sola compra para todo. Ajustá cantidades si compraste distinto y sumá mercadería para stock propio.</p>
        <div className="mt-3">
          <PurchaseForm managed products={purchaseProducts()} supplierNames={[...new Set(suppliers.filter((s) => !s.archived).map((s) => s.name))]}
            prefill={{ items: products.map((p) => ({ productId: p.productId, quantity: p.total })), orders: chosen.map((o) => o.inquiryId),
              suggestions: products.flatMap((p) => p.orders.map((o) => ({ productId: p.productId, orderLineId: o.lineId, quantity: o.missing }))) }} />
        </div>
      </section>}
    </div>
  );
}
