import { languageLabel } from "@/content/labels";
import { shoppingGuide } from "@/features/importaciones/shopping-guide";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import Link from "next/link";
import { getDb } from "@/db/client";
import { groupShoppingList, shoppingListOrders } from "@/features/importaciones/shopping-list";
import { listTaobaoSuppliers } from "@/features/admin/taobao-suppliers";
import { PurchaseForm } from "@/components/purchase-form";
import { purchaseProductOptions } from "@/features/importaciones/internal-articles";

const card = "rounded-xl border border-ink/20 bg-white p-4 sm:p-5";
const dateOf = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(ms);

/**
 * Armar lista de compra: se eligen pedidos con mercadería pendiente y se ve el faltante agrupado por producto y SKU, con el desglose por pedido.
 * Con la lista se abre un borrador de compra precargado. Nada de esto marca artículos como comprados ni asigna unidades.
 */
export async function AdminShoppingList({ selected, draft }: { selected: string[]; draft: boolean }) {
  const db = getDb();
  const orders = await shoppingListOrders(db);
  const pendingOrders = orders.filter((o) => o.missing > 0 || o.lines.some((l) => l.inPurchase > 0));
  const chosen = orders.filter((o) => selected.includes(o.inquiryId));
  const {ages,details} = await shoppingGuide(db, orders);
  const older = pendingOrders.filter(o=>(ages.get(o.inquiryId) ?? 0)>7);
  const recent = pendingOrders.filter(o=>(ages.get(o.inquiryId) ?? 0)<=7);
  const groupOf = (p:{productId:string})=>details.get(p.productId)?.group ?? 2;
  const byLanguage = (a:{productId:string},b:{productId:string})=>groupOf(a)-groupOf(b);
  const products = groupShoppingList(chosen).sort(byLanguage);
  const sections = Map.groupBy(products,groupOf);
  const labels = ["Japonés","Chino","Otros"];
  const colors = ["bg-indigo-50 text-indigo-900","bg-amber-100 text-amber-950","bg-ink/5 text-ink"];
  const info = (id:string)=>{
    const d = details.get(id);
    return <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
      <span className={`rounded px-1.5 py-0.5 font-semibold ${colors[d?.group ?? 2]}`}>{d?.language && d.language!=="na" ? languageLabel[d.language] : "Otro"}</span>
      <span className="text-ink/75">{d?.supplier ? "Proveedor · " + d.supplier : "Sin historial de compra"}</span>
    </span>;
  };
  const orderList = (list:typeof pendingOrders) => (
          <ul className="divide-y divide-ink/10 rounded-lg border border-ink/15">
            {list.map((o) => <li key={o.inquiryId} className="p-3">
              <label className="flex min-h-11 cursor-pointer items-start gap-3">
                <input type="checkbox" name="pedido" value={o.inquiryId} defaultChecked={selected.includes(o.inquiryId)} className="mt-1 size-5 accent-emerald" data-testid={`elegir-${o.inquiryId}`} />
                <span className="min-w-0 flex-1 text-sm">
                  <b>{o.name ?? "Sin nombre"}</b> · <span className="font-mono text-xs">{o.inquiryId}</span> · {o.kind === "mayorista" ? "Mayorista" : "Encargo"} · {dateOf(o.createdAt)}
                  <span className="block text-ink/75">{o.missing > 0 ? `Faltan comprar ${o.missing} u.` : "Todo comprado"}{o.lines.some((l) => l.inPurchase > 0) && ` · ${o.lines.reduce((n, l) => n + l.inPurchase, 0)} u. en compras sin asignar`}
                  </span>
                  <span className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {o.lines.filter(l=>l.missing>0 || l.inPurchase>0).sort(byLanguage).map(l=><span key={l.lineId} className="flex items-center gap-2 rounded-lg border border-ink/10 p-1.5">
                      <AdminOrderProductPhoto title={l.title} src={details.get(l.productId)?.photo} size={44}/>
                      <span className="min-w-0"><strong className="text-xs">{l.missing || l.inPurchase} × {l.title}{!l.missing && " · Ya comprado"}</strong>{info(l.productId)}</span>
                    </span>)}
                  </span>
                </span>
              </label>
            </li>)}
          </ul>
  );
  const suppliers = draft && products.length ? await listTaobaoSuppliers(db) : [];
  const qs = (extra: string) => `/admin/mayoristas/lista-de-compra?${selected.map((id) => `pedido=${encodeURIComponent(id)}`).join("&")}${extra}`;
  return (
    <div className="mx-auto max-w-[1680px] space-y-6 px-4 py-8 sm:px-8">
      <header>
        <p className="eyebrow text-emerald">Panel del dueño · privado</p>
        <h1 className="mt-2 text-3xl font-semibold">Lista de compra</h1>
        <p className="mt-2 text-sm text-ink/75">Elegí los pedidos y te armamos lo que falta comprar, agrupado por producto. Armar la lista o abrir el borrador no marca nada como comprado.</p>
      </header>

      <section className={card} aria-labelledby="lista-pedidos">
        <h2 id="lista-pedidos" className="text-lg font-semibold">1. Elegí los pedidos</h2>
        <p className="mt-1 text-sm text-ink/75">Se muestran los últimos 7 días desde el pedido o su última compra. Los anteriores se pueden desplegar. El proveedor es el más frecuente para cada producto.</p>
        {pendingOrders.length === 0 ? <p className="mt-3 text-sm">No hay pedidos con artículos pendientes de compra.</p> : <form method="get" action="/admin/mayoristas/lista-de-compra" className="mt-3 space-y-3">
          {recent.length>0 && orderList(recent)}
          {older.length>0 && <details key={selected.join(",")} open={older.some(o=>selected.includes(o.inquiryId))} className="rounded-lg border border-ink/20 bg-paper/50">
            <summary className="cursor-pointer px-3 py-3 text-sm font-semibold">Más de 7 días sin compras ({older.length}) <span className="text-xs font-normal text-ink/70">· Ver pedidos anteriores</span></summary>
            {orderList(older)}
          </details>}
          <button className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper">Ver lista de compra</button>
        </form>}
      </section>

      {selected.length > 0 && <section className={card} aria-labelledby="lista-productos" data-testid="lista-compra">
        <h2 id="lista-productos" className="text-lg font-semibold">2. Lo que tenés que comprar</h2>
        {chosen.length < selected.length && <p className="mt-1 text-sm text-vermilion">Algunos pedidos elegidos ya se entregaron, se cancelaron o no tienen mercadería pendiente: no se incluyen.</p>}
        {products.length === 0 ? <p className="mt-2 text-sm">Los pedidos elegidos no tienen faltantes: lo que piden ya está asignado o comprado.</p> : <>
          <p className="mt-1 text-sm text-ink/75">Solo el faltante: si ya compraste o asignaste parte de una línea, se descuenta.</p>
          {[...sections].map(([group,items])=><section key={group} className="mt-4 overflow-hidden rounded-lg border border-ink/15">
            <h3 className={`flex justify-between px-3 py-2 text-sm font-bold ${colors[group]}`}>
              <span>{labels[group]}</span><span>{items.reduce((n,p)=>n+p.total,0)} u.</span>
            </h3>
            <ul className="divide-y divide-ink/10">{items.map(p=><li key={p.productId} data-testid="lista-renglon" className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 p-3 text-sm lg:grid-cols-[auto_minmax(0,1.2fr)_auto_minmax(0,1fr)]">
              <AdminOrderProductPhoto src={details.get(p.productId)?.photo} title={p.title} size={60}/>
              <div><strong>{p.title}</strong><div className="break-all font-mono text-xs text-ink/70">{p.sku}</div>{info(p.productId)}</div>
              <div className="text-right"><span className="block text-xs text-ink/70">A comprar</span><b className="text-lg tabular-nums">{p.total}</b></div>
              <div className="col-span-3 text-xs lg:col-span-1 lg:pl-4"><ul className="space-y-0.5">{p.orders.map((o) => <li key={o.lineId}>
                <b className="tabular-nums">{o.missing}</b> · <Link href={`/admin/pedidos/${o.inquiryId}`} className="underline">{o.name ?? o.inquiryId}</Link> <span className="text-xs text-ink/70">({o.inquiryId}{o.covered + o.inPurchase > 0 ? ` · pidió ${o.quantity}, ya ${o.covered} asignadas${o.inPurchase ? ` y ${o.inPurchase} en compra sin asignar` : ""}` : ""})</span>
              </li>)}</ul></div>
            </li>)}</ul>
          </section>)}
          <p className="mt-3 text-sm font-semibold">Total · {products.reduce((n,p)=>n+p.total,0)} unidades · {products.length} productos · {chosen.length} pedidos</p>
          {!draft && <Link href={qs("&borrador=1#borrador")} className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-emerald px-4 text-sm font-semibold text-paper" data-testid="crear-borrador">Ya compré: crear la compra con esta lista</Link>}
        </>}
      </section>}

      {draft && products.length > 0 && <section className={card} id="borrador" aria-labelledby="borrador-titulo">
        <h2 id="borrador-titulo" className="text-lg font-semibold">3. Compra al proveedor</h2>
        <p className="mt-1 text-sm text-ink/75">Una sola compra para todo. Ajustá cantidades si compraste distinto y sumá mercadería para stock propio.</p>
        <div className="mt-3">
          <PurchaseForm managed products={await purchaseProductOptions(db)} supplierNames={[...new Set(suppliers.filter((s) => !s.archived).map((s) => s.name))]}
            prefill={{ items: products.map((p) => ({ productId: p.productId, quantity: p.total })), orders: chosen.map((o) => o.inquiryId),
              suggestions: products.flatMap((p) => p.orders.map((o) => ({ productId: p.productId, orderLineId: o.lineId, quantity: o.missing }))) }} />
        </div>
      </section>}
    </div>
  );
}
