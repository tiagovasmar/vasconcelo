import Link from "next/link";
import { inArray } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import { inquiryLines } from "@/db/schema";
import { getDb } from "@/db/client";
import { remainingOrderBalance, senaFor, senaUsdFor, STAGE_LABEL, stagesFor, type Stage } from "@/features/pedidos/etapas";
import { orderUsdEquivalent } from "@/features/pedidos/mayorista-costos";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { listOrders } from "@/features/pedidos/service";
import { when } from "@/features/consultas/ui";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";
import { AdminRecordDelete } from "@/components/admin-record-delete";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { listWholesaleLineChecks } from "@/features/pedidos/wholesale-line-checks";
import { loadGalleries, parseGallery } from "@/features/catalog/overrides";
import { formatWholesaleLinePrice, wholesaleLinePrice } from "@/features/pedidos/wholesale-line-prices";
import { BALANCE_TAB_LABEL, balanceTab, LOGISTICS_LABEL, logisticsLabel, wholesaleOrderTotal, type BalanceTab, type LogisticsLabel } from "@/features/pedidos/estado-mayorista";

export const dynamic = "force-dynamic";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const logisticsTone: Record<LogisticsLabel, string> = {
  proxima_entrega: "bg-emerald text-paper",
  en_camino: "border border-emerald/40 bg-emerald/15 text-emerald",
  sin_despachar: "bg-gold/50 text-ink",
  sin_pedir: "border border-ink/30 bg-paper-2 text-ink",
};
const kindName = { stock: "Compra de stock", encargo: "Encargo", mayorista: "Mayorista" } as const;
const balanceOrder = ["pendientes", "finalizados"] as const;

/** Pedidos con seguimiento (compras confirmadas, encargos y mayoristas). La etapa logística y el estado del pago son cosas separadas. */
export default async function AdminPedidos({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/pedidos");
  const sp = await searchParams;
  const kind = ["stock", "encargo", "mayorista"].includes(one(sp.tipo)) ? one(sp.tipo) : undefined;
  const stageOptions = stagesFor("mayorista");
  const search = kind === "mayorista" ? one(sp.q).trim().slice(0, 100) : "";
  const requestedStage = one(sp.etapa) as Stage;
  const stage = kind === "mayorista" && stageOptions.includes(requestedStage) ? requestedStage : undefined;
  const pending = sp.pendiente === "comprobantes" || sp.pendiente === "retiro" ? sp.pendiente : undefined;
  const archived = one(sp.eliminados) === "1";
  const db = getDb();
  const reviewing = kind === "mayorista" && one(sp.vista) === "solicitudes";
  const review = reviewing ? one(sp.estado) === "rechazadas" ? "rejected" : "pending" : undefined;
  const allRows = await listOrders(db, { kind, search, stage, pending, archived, review });
  const requestsHref = "/admin/pedidos?tipo=mayorista&vista=solicitudes";
  if (reviewing) return (
    <div className="mx-auto max-w-[1000px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="text-sm"><Link href="/admin/pedidos?tipo=mayorista" className="underline underline-offset-4">← Pedidos mayoristas</Link></p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Solicitudes mayoristas</h1>
      <p className="mt-2 text-sm text-ink/75">Revisá la disponibilidad y el total de cada solicitud antes de aprobarla.</p>
      <nav className="mt-4 flex gap-4 text-sm font-semibold" aria-label="Estado de las solicitudes">
        <Link className="underline" aria-current={review === "pending" ? "page" : undefined} href={requestsHref}>Por aprobar</Link>
        <Link className="underline" aria-current={review === "rejected" ? "page" : undefined} href={requestsHref + "&estado=rechazadas"}>Rechazadas</Link>
      </nav>
      {allRows.length ? <ul className="mt-4 divide-y divide-ink/10 rounded-xl border border-ink/15 bg-white" data-testid="solicitudes-mayoristas">
        {allRows.map(row => <li key={row.reference}>
          <Link href={`/admin/pedidos/${row.reference}`} className="flex flex-wrap items-center justify-between gap-3 rounded-md p-4 hover:bg-paper-2">
            <span><b className="block">{row.name ?? "Sin nombre"}</b><span className="text-sm text-ink/75">{row.reference} · {row.phone ?? "Sin teléfono"} · {when(row.createdAt)}</span></span>
            <span className="text-sm font-semibold underline">{review === "pending" ? "Revisar solicitud" : "Ver solicitud"}</span>
          </Link>
        </li>)}
      </ul> : <p className="mt-4 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70">{review === "pending" ? "No hay solicitudes por aprobar." : "No hay solicitudes rechazadas."}</p>}
    </div>
  );
  const wholesaleList = kind === "mayorista";
  const requestedBalance = one(sp.saldo);
  const selectedBalance: BalanceTab | null = wholesaleList && (requestedBalance === "pendientes" || requestedBalance === "finalizados") ? requestedBalance : null;
  const byBalance: Record<BalanceTab, typeof allRows> = { pendientes: [], finalizados: [] };
  if (wholesaleList) for (const row of allRows) byBalance[balanceTab(row)].push(row);
  const groups = wholesaleList
    ? (selectedBalance ? [selectedBalance] : balanceOrder).map((balance) => ({ balance, rows: byBalance[balance] }))
    : [{ balance: null, rows: allRows }];
  const rowCount = selectedBalance ? byBalance[selectedBalance].length : allRows.length;
  const wholesaleIds = groups.flatMap(group => group.rows.filter(row => row.kind === "mayorista").map(row => row.reference));
  const [previewLines, galleries] = wholesaleIds.length > 0 ? await Promise.all([
    db.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId, title: inquiryLines.title, quantity: inquiryLines.quantity, productId: inquiryLines.productId,
      unitPriceUsdMinor: inquiryLines.unitPriceUsdMinor, unitPriceMinor: inquiryLines.unitPriceMinor, lineSubtotalMinor: inquiryLines.lineSubtotalMinor })
      .from(inquiryLines).where(inArray(inquiryLines.inquiryId, wholesaleIds)).orderBy(inquiryLines.id),
    loadGalleries(db),
  ]) : [[], new Map()] as const;
  const lineChecks = await listWholesaleLineChecks(db, previewLines.map(line => line.id));
  const linesByOrder = Map.groupBy(previewLines, line => line.inquiryId);
  const productImages = new Map(catalog.products.map(product => [product.id, product.images[0]?.src]));
  const kindHref = (value?: string) => {
    const params = new URLSearchParams({ ...(value ? { tipo: value } : {}), ...(pending ? { pendiente: pending } : {}), ...(archived ? { eliminados: "1" } : {}) });
    return `/admin/pedidos${params.size ? `?${params}` : ""}`;
  };
  const allBalancesHref = () => {
    const params = new URLSearchParams({ tipo: "mayorista", ...(search ? { q: search } : {}), ...(stage ? { etapa: stage } : {}), ...(pending ? { pendiente: pending } : {}), ...(archived ? { eliminados: "1" } : {}) });
    return `/admin/pedidos?${params}`;
  };
  const tab = (k: string | undefined, label: string) => <Link key={label} href={kindHref(k)} aria-current={kind === k ? "page" : undefined} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${kind === k ? "border-ink bg-ink text-paper" : "border-ink/30 hover:bg-white"}`}>{label}</Link>;
  return (
    <div className="mx-auto max-w-[1240px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{kind === "mayorista" ? "Pedidos mayoristas" : "Pedidos y encargos"}</h1>
        {kind === "mayorista" && <div className="flex flex-wrap gap-2">
          {!archived && <Link href={requestsHref} className="inline-flex min-h-11 items-center rounded-md border border-emerald px-4 text-sm font-bold text-emerald">Solicitudes por aprobar</Link>}
          <Link href="/admin/pedidos/nuevo-mayorista" className="inline-flex min-h-11 items-center rounded-md bg-emerald px-4 text-sm font-semibold text-paper">Nuevo pedido mayorista</Link>
          {!archived && <Link href="/admin/envios#despacho-mayorista" className="inline-flex min-h-11 items-center rounded-md border border-ink/30 px-4 text-sm font-semibold">Agrupar en un despacho</Link>}
        </div>}
      </div>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">{kind === "mayorista" ? "Gestioná los pedidos aprobados y los que cargaste manualmente." : "Un pedido es una consulta con seguimiento: se abre al confirmar una venta, al aprobar una solicitud mayorista o desde el detalle de cualquier consulta."}</p>
      <div className="mt-4 flex flex-wrap gap-2">{tab(undefined, "Todos")}{tab("stock", "Compras de stock")}{tab("encargo", "Encargos")}{tab("mayorista", "Mayoristas")}</div>
      <p className="mt-3 text-sm"><Link href={archived ? "/admin/pedidos?tipo=mayorista" : "/admin/pedidos?tipo=mayorista&eliminados=1"} className="font-semibold underline">{archived ? "Volver a pedidos mayoristas" : "Ver pedidos mayoristas eliminados"}</Link></p>
      {archived && <p className="mt-2 text-sm text-ink/75">Eliminados de la lista principal. Se conservan sus pagos, ventas y seguimiento. Podés restaurarlos.</p>}
      {pending && <p className="mt-3 text-sm"><strong>{pending === "retiro" ? "Listos para retirar" : "Comprobantes por revisar"}</strong> · <Link href={kind ? `/admin/pedidos?tipo=${kind}` : "/admin/pedidos"} className="underline">Quitar filtro</Link></p>}
      {kind === "mayorista" && (
        <form className="mt-4 flex flex-wrap items-end gap-3" action="/admin/pedidos">
          <input type="hidden" name="tipo" value="mayorista" />
          {archived && <input type="hidden" name="eliminados" value="1" />}
          {pending && <input type="hidden" name="pendiente" value={pending} />}
          {selectedBalance && <input type="hidden" name="saldo" value={selectedBalance} />}
          <label className="grid min-w-0 max-w-full gap-1 text-sm">Cliente, teléfono, referencia o guía
            <input name="q" defaultValue={search} maxLength={100} className="min-h-11 min-w-0 rounded-md border border-ink/40 bg-white px-3" />
          </label>
          <button className="min-h-11 rounded-md bg-ink px-4 text-sm font-semibold text-paper">Filtrar</button>
          {(search || stage) && <Link href={archived ? "/admin/pedidos?tipo=mayorista&eliminados=1" : "/admin/pedidos?tipo=mayorista"} className="self-center text-sm underline">Limpiar filtros</Link>}
        </form>
      )}
      {wholesaleList && (selectedBalance || rowCount > 0) && (
        <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Saldo del cliente">
          {selectedBalance ? <Link href={allBalancesHref()} className="font-semibold underline">Ver pendientes y finalizados</Link>
            : balanceOrder.map((value) => (
              <a key={value} href={`#saldo-${value}`} data-testid={`saldo-${value}`} className="font-semibold underline">{BALANCE_TAB_LABEL[value]} ({byBalance[value].length})</a>
            ))}
        </nav>
      )}
      <p role="status" className="mt-4 text-sm text-ink/70" data-testid="pedidos-cantidad">{rowCount} {rowCount === 1 ? "pedido" : "pedidos"}</p>
      {rowCount === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70">{search || stage || pending ? "No encontramos pedidos con esos filtros." : archived ? "No hay pedidos mayoristas eliminados." : kind === "mayorista" ? "Todavía no hay pedidos mayoristas. Podés cargar el primero con «Nuevo pedido mayorista»." : <>Todavía no hay pedidos con seguimiento. Abrí uno desde <Link href="/admin/consultas" className="underline">Consultas</Link>.</>}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-ink/15 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="bg-paper-2 text-left text-xs uppercase tracking-wide"><th className="p-2">Pedido</th><th className="p-2">{kind === "mayorista" ? "Seguimiento" : "Tipo"}</th><th className="p-2">{wholesaleList ? "Logística" : "Etapa"}</th><th className="p-2 text-right">Acordado</th><th className="p-2 text-right">Cobrado</th><th className="p-2">Pendientes</th></tr></thead>
            {groups.map(({ balance, rows }) => <tbody key={balance ?? "todos"} aria-labelledby={balance ? `saldo-${balance}` : undefined}>
              {balance && <tr><th scope="rowgroup" colSpan={6} id={`saldo-${balance}`} data-testid={`grupo-${balance}`} className={`scroll-mt-4 border-t-2 px-3 py-3 text-left font-semibold ${balance === "finalizados" ? "border-emerald/40 bg-emerald/10" : "border-ink/25 bg-paper-2"}`}>
                {BALANCE_TAB_LABEL[balance]} ({rows.length})
                <span className="ml-2 text-xs font-normal text-ink/75">{balance === "finalizados" ? "Saldo cubierto" : "Con saldo o importe pendiente"}</span>
              </th></tr>}
              {balance && rows.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-sm text-ink/70">No hay pedidos en este grupo.</td></tr>}
              {rows.map((r) => {
                const wholesale = r.kind === "mayorista";
                const preview = linesByOrder.get(r.reference) ?? [];
                const orderedCount = preview.filter(line => lineChecks.get(line.id)?.ordered).length;
                const amount = (minor: number) => {
                  const usd = wholesale && r.agreedUsdMinor && r.agreedMinor ? Math.round(minor * r.agreedUsdMinor / r.agreedMinor)
                    : wholesale && r.rate10k ? orderUsdEquivalent(minor, r.rate10k) : null;
                  return usd === null ? formatARS(minor) : formatUSD(usd);
                };
                const deposit = wholesale ? senaFor(r.agreedMinor, "mayorista", r.agreedUsdMinor) : null;
                const depositUsd = senaUsdFor(r.agreedUsdMinor, "mayorista");
                const depositText = deposit === null ? null : depositUsd !== null && r.confirmedMinor >= deposit ? formatUSD(depositUsd) : amount(Math.min(deposit, r.confirmedMinor));
                return (
                <tr key={r.reference} className="border-t border-ink/10" data-testid="pedido-fila">
                  <td className="p-2 align-top">
                    <Link href={`/admin/pedidos/${r.reference}`} className="font-mono font-semibold underline">{r.reference}</Link>
                    <span className="block text-xs text-ink/75">{r.name ?? "Sin nombre"} · {when(r.createdAt)}</span>
                    {wholesale && r.phone && <span className="block text-xs text-ink/75">{r.phone}</span>}
                    {preview.length > 0 && <div className="mt-2 max-w-64" data-testid="pedido-productos-preview">
                      <ul className="space-y-1" aria-label="Productos del pedido">
                        {preview.slice(0, 3).map(line => {
                          const price = wholesaleLinePrice(line);
                          const gallery = parseGallery(galleries.get(line.productId));
                          return <li key={line.id} className="flex items-center gap-2 text-xs">
                            <AdminOrderProductPhoto src={gallery ? gallery[0]?.src : productImages.get(line.productId)} title={line.title} size={28} />
                            <span className="min-w-0">
                              <span className="line-clamp-2" title={line.title}><b>{line.quantity}×</b> {line.title}</span>
                              {price && <b className="block tabular-nums">{formatWholesaleLinePrice(price.subtotal, price.currency)}</b>}
                            </span>
                          </li>;
                        })}
                      </ul>
                      <Link href={`/admin/pedidos/${r.reference}#productos`} className="mt-1 inline-block text-xs font-semibold text-ink/75 underline">
                        {preview.length > 3 ? `+${preview.length - 3} más · ` : ""}{orderedCount}/{preview.length} marcados
                      </Link>
                    </div>}
                  </td>
                  <td className="p-2">{kind === "mayorista" ? r.tracking ? <><span className="block text-xs">{r.carrier}</span><span className="break-all font-mono">{r.tracking}</span></> : "Sin guía" : kindName[r.kind]}</td>
                  <td className="p-2">{wholesaleList ? (() => { const label = logisticsLabel(r.logistics); return <>
                    <span data-testid="logistica" data-logistica={label} className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${logisticsTone[label]}`}>{LOGISTICS_LABEL[label]}</span>
                    {r.cancelled && <b className="mt-1 block text-xs text-vermilion">Cancelado</b>}
                  </>; })() : r.cancelled ? <b className="text-vermilion">Cancelado</b> : STAGE_LABEL[r.stage as Stage] ?? r.stage}</td>
                  <td className="p-2 text-right">{r.agreedMinor === null ? <span className="text-ink/75">A confirmar</span> : r.agreedUsdMinor === null ? formatARS(r.agreedMinor) : formatUSD(r.agreedUsdMinor)}{wholesale && r.rate10k && <span className="block text-xs text-ink/75">{formatRate(r.rate10k)} por USD</span>}</td>
                  <td className="p-2 text-right">{amount(r.confirmedMinor)}
                    {depositText !== null && <span className="block text-xs text-ink/75">Seña cubierta: {depositText}</span>}
                    {wholesale && !r.cancelled && (() => {
                      const total = wholesaleOrderTotal(r);
                      if (total === null) return <span className="block text-xs text-ink/75" data-testid="saldo-pendiente">{r.agreedMinor === null ? "Falta definir el importe" : "Falta cotizar el envío"}</span>;
                      return <span className="block text-xs text-ink/75" data-testid="saldo-pendiente">Queda por pagar: {amount(remainingOrderBalance(total, r.confirmedMinor)!)}{r.shippingRequired && r.shippingCostMinor ? <> (incluye envío {formatARS(r.shippingCostMinor)})</> : null}</span>;
                    })()}
                  </td>
                  <td className="p-2 text-xs">
                    {r.pendingReceipts === 0 && !r.cancelled && r.stage === "listo_retiro" && <Link href={`/admin/pedidos/${r.reference}#entrega`} className="mr-2 font-semibold underline">Gestionar entrega</Link>}
                    {r.pendingReceipts > 0 && <Link href={`/admin/pedidos/${r.reference}#comprobantes`} className="mr-1 rounded bg-gold/40 px-1.5 py-0.5 font-semibold underline">{r.pendingReceipts} comprobante{r.pendingReceipts === 1 ? "" : "s"} por revisar</Link>}
                    {r.openIncidents > 0 && <span className="mr-1 rounded bg-vermilion/15 px-1.5 py-0.5 font-semibold text-vermilion">{r.openIncidents} incidente{r.openIncidents === 1 ? "" : "s"}</span>}
                    {r.failedNotices > 0 && <span className="rounded bg-ink/10 px-1.5 py-0.5 font-semibold">{r.failedNotices} aviso{r.failedNotices === 1 ? "" : "s"} sin enviar</span>}
                    {wholesale && <div className="mt-2"><AdminRecordDelete kind="wholesale" recordId={r.reference} archived={archived} /></div>}
                  </td>
                </tr>
                );
              })}
            </tbody>)}
          </table>
        </div>
      )}
    </div>
  );
}
