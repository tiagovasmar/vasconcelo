import { languageLabel } from "@/content/labels";
import { shoppingGuide } from "@/features/importaciones/shopping-guide";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { AdminBuyLink } from "@/components/admin-buy-link";
import { Sheet } from "@/components/admin-sheet";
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
  const bands = ["ja","zh","otros"];
  const nameCell = (id:string,title:string,size:number,sub?:string)=><th scope="row"><div className="flex items-center gap-2.5">
    <AdminOrderProductPhoto title={title} src={details.get(id)?.photo} size={size}/>
    <div className="min-w-0"><strong>{title}</strong>{sub && <small className="break-all font-mono">{sub}</small>}</div>
  </div></th>;
  const guideCells = (id:string,title:string)=>{
    const d = details.get(id);
    return <>
      <td data-label="Idioma" data-text data-idioma={bands[d?.group ?? 2]}><span>{d?.language && d.language!=="na" ? languageLabel[d.language] : "Otro"}</span></td>
      <td data-label="Proveedor habitual" data-text>{d?.supplier ? <span>{d.supplier}</span> : <span className="sheet-empty">Sin historial de compra</span>}</td>
      <td data-label="Link de compra" data-text><AdminBuyLink productId={id} title={title} url={d?.link}/></td>
    </>;
  };
  const orderList = (list:typeof pendingOrders,label:string) => <Sheet label={label} className="" head={["Producto","Idioma","Proveedor habitual","Link de compra","Falta comprar","Comprado sin asignar"]}>
    {list.map(o=><tbody key={o.inquiryId}>
      <tr className="sheet-band" data-band="pedido"><th scope="rowgroup" colSpan={6}>
        <label className="flex cursor-pointer items-center gap-3 max-lg:min-h-11">
          <input type="checkbox" name="pedido" value={o.inquiryId} defaultChecked={selected.includes(o.inquiryId)} className="size-5 shrink-0 accent-emerald" data-testid={`elegir-${o.inquiryId}`} />
          <span className="min-w-0 flex-1"><b>{o.name ?? "Sin nombre"}</b> · <span className="font-mono text-xs">{o.inquiryId}</span> · {o.kind === "mayorista" ? "Mayorista" : "Encargo"} · {dateOf(o.createdAt)}</span>
          <b className="shrink-0">{o.missing > 0 ? `Faltan ${o.missing} u.` : "Todo comprado"}</b>
        </label>
      </th></tr>
      {o.lines.filter(l=>l.missing>0 || l.inPurchase>0).sort(byLanguage).map(l=><tr key={l.lineId}>
        {nameCell(l.productId,l.title,36)}{guideCells(l.productId,l.title)}
        <td data-label="Falta comprar">{l.missing ? <strong>{l.missing}</strong> : <span className="sheet-empty">—</span>}</td>
        <td data-label="Comprado sin asignar">{l.inPurchase || <span className="sheet-empty">—</span>}</td>
      </tr>)}
    </tbody>)}
  </Sheet>;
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
          {recent.length>0 && orderList(recent,"Pedidos recientes")}
          {older.length>0 && <details key={selected.join(",")} open={older.some(o=>selected.includes(o.inquiryId))} className="rounded-lg border border-ink/20 bg-paper/50">
            <summary className="cursor-pointer px-3 py-3 text-sm font-semibold">Más de 7 días sin compras ({older.length}) <span className="text-xs font-normal text-ink/70">· Ver pedidos anteriores</span></summary>
            {orderList(older,"Pedidos con más de 7 días sin compras")}
          </details>}
          <button className="min-h-11 rounded-lg bg-ink px-4 text-sm font-semibold text-paper">Ver lista de compra</button>
        </form>}
      </section>

      {selected.length > 0 && <section className={card} aria-labelledby="lista-productos" data-testid="lista-compra">
        <h2 id="lista-productos" className="text-lg font-semibold">2. Lo que tenés que comprar</h2>
        {chosen.length < selected.length && <p className="mt-1 text-sm text-vermilion">Algunos pedidos elegidos ya se entregaron, se cancelaron o no tienen mercadería pendiente: no se incluyen.</p>}
        {products.length === 0 ? <p className="mt-2 text-sm">Los pedidos elegidos no tienen faltantes: lo que piden ya está asignado o comprado.</p> : <>
          <p className="mt-1 text-sm text-ink/75">Solo el faltante: si ya compraste o asignaste parte de una línea, se descuenta.</p>
          <Sheet label="Lo que tenés que comprar" head={["Producto","Idioma","Proveedor habitual","Link de compra","A comprar","Para qué pedido"]}>
            {[...sections].map(([group,items])=><tbody key={group}>
              <tr className="sheet-band" data-band={bands[group]}><th scope="rowgroup" colSpan={6}><span className="flex justify-between gap-3"><b>{labels[group]}</b><b>{items.reduce((n,p)=>n+p.total,0)} u.</b></span></th></tr>
              {items.map(p=><tr key={p.productId} data-testid="lista-renglon">
                {nameCell(p.productId,p.title,44,p.sku)}{guideCells(p.productId,p.title)}
                <td data-label="A comprar"><strong className="text-base">{p.total}</strong></td>
                <td data-label="Para qué pedido" data-text="wide"><ul>{p.orders.map((o) => <li key={o.lineId}>
                  <b className="tabular-nums">{o.missing}</b> · <Link href={`/admin/pedidos/${o.inquiryId}`} className="underline">{o.name ?? o.inquiryId}</Link> <span className="text-xs text-ink/70">({o.inquiryId}{o.covered + o.inPurchase > 0 ? ` · pidió ${o.quantity}, ya ${o.covered} asignadas${o.inPurchase ? ` y ${o.inPurchase} en compra sin asignar` : ""}` : ""})</span>
                </li>)}</ul></td>
              </tr>)}
            </tbody>)}
            <tfoot><tr><th scope="row">Total</th><td data-wide /><td data-wide /><td data-wide /><td data-label="A comprar"><strong className="text-base">{products.reduce((n,p)=>n+p.total,0)}</strong></td>
              <td data-label="Resumen" data-text><span>{products.length} {products.length === 1 ? "producto" : "productos"} · {chosen.length} {chosen.length === 1 ? "pedido" : "pedidos"}</span></td></tr></tfoot>
          </Sheet>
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
