import { AdminDispatchLinks } from "@/components/admin-dispatch-links";
import { currentRate } from "@/features/fx/service";
import { StockSources } from "@/components/stock-sources";
import { stockSources } from "@/features/importaciones/stock-sources";
import { importProgress } from "@/features/importaciones/service";
import { SHIPMENT_LABEL, SHIPMENT_STATUSES, shipmentRank } from "@/features/pedidos/etapas";
import Link from "next/link";
import { productTitles, purchaseProductOptions } from "@/features/importaciones/internal-articles";
import { purchaseNumberQuery } from "@/features/importaciones/purchase-number";
import { purchaseUnitSummary } from "@/features/importaciones/dispatch-lines";
import { AdminPurchasePreview } from "@/components/admin-purchase-preview";
import { loadGalleries, parseGallery } from "@/features/catalog/overrides";
import { catalog } from "@/content/catalog";
import { getDb } from "@/db/client";
import { listTaobaoSuppliers } from "@/features/admin/taobao-suppliers";
import { listPurchases } from "@/features/costos/service";
import { requireAdmin } from "@/server/admin";
import { PurchaseForm } from "@/components/purchase-form";
import { AdminPurchaseDelete } from "@/components/admin-purchase-delete";
import { purchaseArchiveModes, purchaseDependencies } from "@/features/importaciones/purchase-delete";
import { AdminDispatches } from "@/components/admin-dispatches";
import { redirect } from "next/navigation";
import { bpsText, getTaobaoFeeBps } from "@/features/importaciones/taobao-settings";

const field = "w-full min-w-0 rounded-lg border border-ink/40 bg-white p-2.5";
const dateOf = (date: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(date);

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/compras");
  const params = await searchParams;
  const get = (key: string) => typeof params[key] === "string" ? params[key] : "";
  if (get("vista") === "stock") {
    const sources = await stockSources(getDb());
    const tracking: Record<number, React.ReactNode> = {};
    for (const row of sources) if (row.tracking.length && !tracking[row.itemId])
      tracking[row.itemId] = <AdminDispatchLinks compact links={row.tracking} />;
    return <StockSources rows={sources} tracking={tracking} rate={(await currentRate(getDb())).rate10k} />;
  }
  if (get("vista") === "lista") {
    const raw = params.pedido;
    const selected = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id));
    // Pasó a Mayorista (24/12/2026): los enlaces viejos siguen funcionando.
    redirect(`/admin/mayoristas/lista-de-compra?${new URLSearchParams([...selected.map((id) => ["pedido", id]), ...(get("borrador") === "1" ? [["borrador", "1"]] : [])])}`);
  }
  if (get("vista") === "miami" || get("vista") === "despachos") {
    // «vista=miami» quedó en enlaces guardados: abre la parte de Miami. Cargar una compra o crear un despacho abre la parte que corresponde.
    const customers = get("clientes") === "1", creating = get("nuevo") === "1";
    const leg = get("vista") === "miami" || get("tramo") === "miami" ? "miami" : get("tramo") === "argentina" || get("compra") || customers || creating ? "argentina" : "todos";
    return <AdminDispatches leg={leg} selectedPurchase={get("compra")} showCustomerDispatches={customers} creating={creating} />;
  }
  const q = get("q").trim().toLowerCase();
  const supplier = get("proveedor").trim().toLowerCase();
  const from = get("desde");
  const to = get("hasta");
  const status = get("estado");
  const awaitingReceipt = get("recepcion") === "pendiente";
  const archived = get("eliminadas") === "1";
  const db = getDb();
  const labels = await productTitles(db);
  const numberQuery = purchaseNumberQuery(q);
  // El pool de producción usa una conexión por instancia. Leé en orden para evitar
  // que las consultas de esta página se encolen juntas y se cancelen por tiempo.
  const records = await listPurchases(db, undefined, { archived });
  const progress = await importProgress(db);
  const suppliers = await listTaobaoSuppliers(db);
  const supplierNames = [...new Set(suppliers.filter((supplier) => !supplier.archived).map((supplier) => supplier.name))];
  const stages: Record<string, string> = { registrada: "Compra registrada", comprada: "Comprada al proveedor", ...SHIPMENT_LABEL, finalizada: "Recepción revisada y finalizada" };
  const purchases = records.map((p) => {
    const parts = progress.get(p.id) ?? [];
    const total = p.items.reduce((n, i) => n + i.quantity, 0);
    const loaded = parts.reduce((n, r) => n + r.quantity, 0);
    const reviewed = parts.reduce((n, r) => n + r.reviewed, 0);
    const first = Math.min(...parts.filter((r) => r.quantity > 0).map((r) => shipmentRank(r.status)));
    const stage = !p.orderedAt ? "registrada" : reviewed === total ? "finalizada" : loaded === total && first > 0 ? SHIPMENT_STATUSES[first] : "comprada";
    return { ...p, total, stage, awaitingReceipt: parts.some((part) => part.status !== "preparando" && part.reviewed < part.quantity) };
  }).filter((p) =>
    (!q || (numberQuery !== null ? p.number === numberQuery || (!q.startsWith("#") && [p.reference, p.purchaseName].some((v) => v?.toLowerCase().includes(q)))
      : [p.id, p.purchaseName, p.reference, p.supplier, ...p.items.map((i) => labels.get(i.productId))].some((v) => v?.toLowerCase().includes(q)))) &&
    (!supplier || p.supplier.toLowerCase().includes(supplier)) && (!from || dateOf(p.purchasedAt) >= from) && (!to || dateOf(p.purchasedAt) <= to) &&
    (!status || (status === p.stage || status === p.status)) && (!awaitingReceipt || p.awaitingReceipt));
  const unitSummary = await purchaseUnitSummary(db, purchases.map((p) => p.id));
  const deps = await purchaseDependencies(db, purchases.map((p) => p.id));
  const galleries = await loadGalleries(db);
  const images = new Map(catalog.products.map((product) => [product.id, parseGallery(galleries.get(product.id))?.[0]?.src ?? product.images[0]?.src]));
  const modes = archived ? await purchaseArchiveModes(db, purchases.map((p) => p.id)) : new Map<string, string>();
  return (
    <div className="purchase-page mx-auto max-w-[1680px] space-y-4 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-semibold">Compras</h1>
        <div className="flex flex-wrap gap-2"><Link href="/admin/compras?nueva=1#cargar-con-ia" className="inline-flex min-h-11 items-center rounded-lg bg-emerald px-5 text-sm font-bold text-paper" data-testid="boton-cargar-con-ia">Cargar con IA</Link> <Link href="/admin/compras?nueva=1#compra-manual" className="inline-flex min-h-11 items-center rounded-lg border border-emerald px-4 text-sm font-bold">Carga manual</Link></div>
      </header>
      <details open={get("nueva") === "1" || undefined} className="rounded-xl border border-ink/20 bg-white p-4">
        <summary className="cursor-pointer font-semibold">+ Registrar compra</summary>
        <div className="mt-4">
          <Link href="/admin/proveedores" className="mb-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Ver proveedores guardados</Link>
          <PurchaseForm products={await purchaseProductOptions(db)} supplierNames={supplierNames} managed taobaoDefault={bpsText((await getTaobaoFeeBps(db)).bps)} />
        </div>
      </details>
      <section className="rounded-xl border border-ink/20 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{archived ? "Compras eliminadas" : "Compras registradas"}</h2>
          <Link href={archived ? "/admin/compras" : "/admin/compras?eliminadas=1"} className="min-h-11 content-center text-sm font-semibold underline">{archived ? "Volver a compras" : "Ver eliminadas"}</Link>
        </div>
        {archived && <p className="mt-2 text-sm text-ink/75">Compras eliminadas (sin movimientos) y archivadas (con movimientos conservados). Ninguna anula costos, pagos, ventas ni stock. Podés restaurarlas.</p>}
        {awaitingReceipt && <p className="mt-2 text-sm"><b>Compras por recibir</b> · <Link href="/admin/compras" className="underline">Quitar filtro</Link></p>}
        <form className="purchase-filters my-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          {archived && <input type="hidden" name="eliminadas" value="1" />}
          {awaitingReceipt && <input type="hidden" name="recepcion" value="pendiente" />}
          <label className="min-w-0 text-sm"><span className="sr-only">Buscar</span><input name="q" defaultValue={q} placeholder="Compra, producto o SKU" className={field} /></label>
          <input id="purchase-more" type="checkbox" className="peer sr-only" aria-controls="purchase-options" aria-label="Mostrar más filtros" defaultChecked={Boolean(supplier || status || from || to)} />
          <label htmlFor="purchase-more" className="cursor-pointer self-end rounded-lg border border-ink/30 px-4 py-2.5 text-sm font-semibold peer-focus-visible:ring-2 peer-checked:bg-paper-2">Filtros</label>
          <div id="purchase-options" className="order-last col-span-full hidden gap-3 peer-checked:grid lg:grid-cols-4">
          <label className="min-w-0 text-sm">Proveedor<input name="proveedor" defaultValue={supplier} className={field} /></label>
          <label className="min-w-0 text-sm">Estado<select name="estado" defaultValue={status} className={field}>
            <option value="">Todos</option><option value="borrador">Costos abiertos</option><option value="confirmada">Costos cerrados</option>{Object.entries(stages).filter(([stage]) => stage !== "preparando").map(([stage, label]) => <option value={stage} key={stage}>{label}</option>)}
          </select></label>
          <label className="min-w-0 text-sm">Desde<input type="date" name="desde" defaultValue={from} className={field} /></label>
          <label className="min-w-0 text-sm">Hasta<input type="date" name="hasta" defaultValue={to} className={field} /></label>
          </div>
          <button className="self-end rounded-lg bg-ink px-5 py-2.5 font-semibold text-paper">Filtrar</button>
        </form>
        {purchases.length === 0 && <p className="text-sm text-ink/70">No hay compras para estos filtros.</p>}
        <ul className="divide-y divide-ink/15">
          {purchases.map((p) => <AdminPurchasePreview key={p.id} p={p} titles={labels} images={images} stage={stages[p.stage]} costsClosed={p.status === "confirmada"}
            units={unitSummary.get(p.id) ?? { units: p.total, customers: 0, stock: 0, personal: 0, unassigned: p.total, dispatched: 0 }}
            main={p.managedImport && !archived && p.stage !== "finalizada" ? { href: `/admin/compras/${p.id}#operaciones`, label: "Recibir o reservar" } : { href: `/admin/compras/${p.id}`, label: "Ver compra" }}
            more={<>
              {p.managedImport && !archived && p.status === "borrador" && <Link href={`/admin/compras/${p.id}#stock-propio`} className="min-h-11 content-center font-semibold underline">Asignar stock</Link>}
              {!archived && <Link href={`/admin/singles?vista=crear-compras&compra=${encodeURIComponent(p.id)}`} prefetch={false} className="min-h-11 content-center font-semibold underline">Crear publicaciones con IA</Link>}
              <AdminPurchaseDelete purchaseId={p.id} archived={archived} mode={modes.get(p.id)} deps={deps.get(p.id) ?? []} />
            </>} />)}
        </ul>
      </section>
    </div>
  );
}
