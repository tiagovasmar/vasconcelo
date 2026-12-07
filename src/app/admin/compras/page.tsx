import { importProgress } from "@/features/importaciones/service";
import { SHIPMENT_LABEL, SHIPMENT_STATUSES, shipmentRank } from "@/features/pedidos/etapas";
import Link from "next/link";
import { purchaseProducts } from "./products";
import { getDb } from "@/db/client";
import { listTaobaoSuppliers } from "@/features/admin/taobao-suppliers";
import { listPurchases } from "@/features/costos/service";
import { quoteAmount } from "@/lib/taobao-quote";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";
import { PurchaseForm } from "@/components/purchase-form";
import { AdminPurchaseDelete } from "@/components/admin-purchase-delete";
import { purchaseArchiveModes, purchaseDependencies } from "@/features/importaciones/purchase-delete";
import { AdminPurchaseDispatches } from "@/components/admin-purchase-dispatches";
import { AdminMiamiLegs } from "@/components/admin-miami-legs";
import { AdminShoppingList } from "@/components/admin-shopping-list";

const field = "w-full min-w-0 rounded-lg border border-ink/40 bg-white p-2.5";
const dateOf = (date: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).format(date);

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/compras");
  const params = await searchParams;
  const get = (key: string) => typeof params[key] === "string" ? params[key] : "";
  if (get("vista") === "lista") {
    const raw = params.pedido;
    const selected = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((id) => /^[A-Za-z0-9_-]{1,80}$/.test(id));
    return <AdminShoppingList selected={[...new Set(selected)]} draft={get("borrador") === "1"} />;
  }
  if (get("vista") === "miami") return <AdminMiamiLegs selectedPurchase={get("compra")} />;
  if (get("vista") === "despachos") return <AdminPurchaseDispatches selectedPurchase={get("compra")} showCustomerDispatches={get("clientes") === "1"} />;
  const q = get("q").trim().toLowerCase();
  const supplier = get("proveedor").trim().toLowerCase();
  const from = get("desde");
  const to = get("hasta");
  const status = get("estado");
  const awaitingReceipt = get("recepcion") === "pendiente";
  const archived = get("eliminadas") === "1";
  const labels = new Map(purchaseProducts().map((p) => [p.value, p.label]));
  const db = getDb();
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
    (!q || [p.id, p.reference, p.supplier, ...p.items.map((i) => labels.get(i.productId))].some((v) => v?.toLowerCase().includes(q))) &&
    (!supplier || p.supplier.toLowerCase().includes(supplier)) && (!from || dateOf(p.purchasedAt) >= from) && (!to || dateOf(p.purchasedAt) <= to) &&
    (!status || (status === p.stage || status === p.status)) && (!awaitingReceipt || p.awaitingReceipt));
  const deps = await purchaseDependencies(db, purchases.map((p) => p.id));
  const modes = archived ? await purchaseArchiveModes(db, purchases.map((p) => p.id)) : new Map<string, string>();
  return (
    <div className="mx-auto max-w-[1080px] space-y-6 px-4 py-8 sm:px-8">
      <header>
        <p className="eyebrow text-emerald">Panel del dueño · privado</p>
        <h1 className="mt-2 text-3xl font-semibold">Compras e importaciones</h1>
        <p className="mt-2 text-sm text-ink/75">Desde una compra podés recibir mercadería y apartar unidades para clientes. Cada compra puede ir primero a Miami («Despacho a Miami») o directo a Argentina («Despacho a Argentina»); en el despacho a Argentina podés juntar varias compras y lo que llegó a Miami.</p>
      </header>
      <details open={get("nueva") === "1" || undefined} className="rounded-xl border border-ink/20 bg-white p-4">
        <summary className="cursor-pointer font-semibold">+ Registrar compra</summary>
        <div className="mt-4">
          <Link href="/admin/proveedores" className="mb-3 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Ver proveedores guardados</Link>
          <PurchaseForm products={purchaseProducts()} supplierNames={supplierNames} managed />
        </div>
      </details>
      <section className="rounded-xl border border-ink/20 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{archived ? "Compras eliminadas" : "Compras registradas"}</h2>
          <Link href={archived ? "/admin/compras" : "/admin/compras?eliminadas=1"} className="min-h-11 content-center text-sm font-semibold underline">{archived ? "Volver a compras" : "Ver eliminadas"}</Link>
        </div>
        {archived && <p className="mt-2 text-sm text-ink/75">Compras eliminadas (sin movimientos) y archivadas (con movimientos conservados). Ninguna anula costos, pagos, ventas ni stock. Podés restaurarlas.</p>}
        {awaitingReceipt && <p className="mt-2 text-sm"><b>Compras por recibir</b> · <Link href="/admin/compras" className="underline">Quitar filtro</Link></p>}
        <form className="my-4 grid gap-3 sm:grid-cols-3">
          {archived && <input type="hidden" name="eliminadas" value="1" />}
          {awaitingReceipt && <input type="hidden" name="recepcion" value="pendiente" />}
          <label className="min-w-0 text-sm">Buscar<input name="q" defaultValue={q} placeholder="Referencia, producto o SKU" className={field} /></label>
          <label className="min-w-0 text-sm">Proveedor<input name="proveedor" defaultValue={supplier} className={field} /></label>
          <label className="min-w-0 text-sm">Estado<select name="estado" defaultValue={status} className={field}>
            <option value="">Todos</option><option value="borrador">Costos abiertos</option><option value="confirmada">Costos cerrados</option>{Object.entries(stages).filter(([stage]) => stage !== "preparando").map(([stage, label]) => <option value={stage} key={stage}>{label}</option>)}
          </select></label>
          <label className="min-w-0 text-sm">Desde<input type="date" name="desde" defaultValue={from} className={field} /></label>
          <label className="min-w-0 text-sm">Hasta<input type="date" name="hasta" defaultValue={to} className={field} /></label>
          <button className="self-end rounded-lg bg-ink p-2.5 font-semibold text-paper">Filtrar</button>
        </form>
        {purchases.length === 0 && <p className="text-sm text-ink/70">No hay compras para estos filtros.</p>}
        <ul className="divide-y divide-ink/15">
          {purchases.map((p) => {
            const subtotal = p.items.reduce((sum, i) => sum + i.unitPriceOriginalMinor * i.quantity, 0);
            return <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
            <div className="min-w-0 break-words">
              <Link href={`/admin/compras/${p.id}`} className="font-semibold underline underline-offset-4">{p.supplier}{p.reference && ` · ${p.reference}`}</Link>
              <p className="mt-1 text-xs text-ink/70">{p.id} · {dateOf(p.purchasedAt)} · {p.total} unidades</p>
              <p className="mt-1 text-sm">Subtotal de productos <b>{p.currency === "ARS" ? formatARS(subtotal) : quoteAmount(subtotal, p.currency === "USD" || p.currency === "JPY" ? p.currency : "RMB")}</b></p>
              {(() => {
                // Cargos de la compra (envío, impuestos, comisiones): en su moneda si todos comparten la de la compra, si no en pesos.
                const known = p.expenses.filter((e) => e.amountMinor !== null);
                if (!known.length) return null;
                const sameCur = known.every((e) => e.currency === p.currency && e.amountOriginalMinor !== null);
                const fmt = (n: number) => p.currency === "ARS" ? formatARS(n) : quoteAmount(n, p.currency === "USD" || p.currency === "JPY" ? p.currency : "RMB");
                const charges = sameCur ? known.reduce((n, e) => n + e.amountOriginalMinor!, 0) : known.reduce((n, e) => n + e.amountMinor!, 0);
                return <p className="mt-0.5 text-sm" data-testid="cargos-compra">Envío, impuestos y cargos <b>{sameCur ? fmt(charges) : formatARS(charges)}</b>{sameCur && <> · Total <b>{fmt(subtotal + charges)}</b></>}</p>;
              })()}
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer underline">Ver productos ({p.items.length})</summary>
                <ul className="mt-1 space-y-1">{p.items.map((item) => <li key={item.id}>{item.quantity} × {labels.get(item.productId) ?? item.productId}</li>)}</ul>
              </details>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className="rounded-full bg-paper-2 px-3 py-1 text-xs">{stages[p.stage]} · {p.status === "confirmada" ? "Costos cerrados" : "Costos abiertos"}</span>
              {p.managedImport && !archived && p.stage !== "finalizada" && <Link href={`/admin/compras/${p.id}#operaciones`} className="min-h-10 content-center text-sm font-semibold underline">Recibir o reservar</Link>}
              <AdminPurchaseDelete purchaseId={p.id} archived={archived} mode={modes.get(p.id)} deps={deps.get(p.id) ?? []} compact />
            </div>
          </li>;
          })}
        </ul>
      </section>
    </div>
  );
}
