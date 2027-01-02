import { activeGroup, groupActiveOrders, taskTone } from "@/features/pedidos/grupos-activos";
import { Fragment } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { catalog } from "@/content/catalog";
import { inquiries, inquiryLines, lineDeliveries, orderPayments } from "@/db/schema";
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
import { wholesaleLineOrderStatus } from "@/features/pedidos/wholesale-line-checks";
import { loadGalleries, parseGallery } from "@/features/catalog/overrides";
import { formatWholesaleLinePrice, wholesaleLinePrice, wholesaleRequestQuote } from "@/features/pedidos/wholesale-line-prices";
import { fullyPaidAt, isFullyPaid, LOGISTICS_LABEL, preparedAndPaid, preparedAndPaidText, logisticsLabel, SECTION_HINT, SECTION_LABEL, SECTION_ORDER, wholesaleOrderTotal, wholesaleSection, type LogisticsLabel, type WholesaleSection } from "@/features/pedidos/estado-mayorista";
import { orderDispatchLinks } from "@/features/importaciones/order-dispatches";
import { AdminDispatchLinks } from "@/components/admin-dispatch-links";
import { AdminOrderPrepared } from "@/components/admin-order-prepared";
import { AdminCollapsibleRows } from "@/components/admin-collapsible-rows";
import "@/components/admin-sheet.css";
import { AdminSheetRow } from "@/components/admin-sheet-row";
import { AdminWholesaleReview } from "@/components/admin-wholesale-review";
import { boughtProgress } from "@/features/pedidos/wholesale-line-checks";

export const dynamic = "force-dynamic";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const logisticsTone: Record<LogisticsLabel, string> = {
  proxima_entrega: "bg-emerald text-paper",
  en_camino: "border border-emerald/40 bg-emerald/15 text-emerald",
  sin_despachar: "bg-gold/50 text-ink",
  sin_pedir: "border border-ink/30 bg-paper-2 text-ink",
};
const kindName = { stock: "Compra de stock", encargo: "Encargo", mayorista: "Mayorista" } as const;
const deliveredOn = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short" }).format(ms);

/** Pedidos con seguimiento (compras confirmadas, encargos y mayoristas). La etapa logística y el estado del pago son cosas separadas. */
export default async function AdminPedidos({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin("/admin/pedidos");
  const sp = await searchParams;
  if (one(sp.tipo) !== "mayorista") redirect(sp.pendiente === "comprobantes" ? "/admin/facturacion#comprobantes" : "/admin/consultas");
  const kind = ["stock", "encargo", "mayorista"].includes(one(sp.tipo)) ? one(sp.tipo) : undefined;
  const stageOptions = stagesFor("mayorista");
  const search = kind === "mayorista" ? one(sp.q).trim().slice(0, 100) : "";
  const requestedStage = one(sp.etapa) as Stage;
  const stage = kind === "mayorista" && stageOptions.includes(requestedStage) ? requestedStage : undefined;
  const pending = sp.pendiente === "comprobantes" || sp.pendiente === "retiro" ? sp.pendiente : undefined;
  const archived = one(sp.eliminados) === "1";
  if (kind === "mayorista" && one(sp.vista) === "solicitudes") {
    const query = new URLSearchParams();
    if (one(sp.estado) === "rechazadas") query.set("estado", "rechazadas");
    if (search) query.set("q", search);
    redirect(`/admin/mayoristas/solicitud-de-pedido${query.size ? `?${query}` : ""}`);
  }
  const db = getDb();
  const allRows = await listOrders(db, { kind, search, stage, pending, archived });
  const wholesaleList = kind === "mayorista";
  // Secciones: Activos (falta pago o entrega) · Finalizados (pagado y entregado) · Cancelados. «saldo=pendientes/finalizados» de enlaces viejos sigue funcionando.
  const requestedBalance = one(sp.saldo) === "pendientes" ? "activos" : one(sp.saldo);
  const selectedBalance: WholesaleSection | null = wholesaleList && (SECTION_ORDER as readonly string[]).includes(requestedBalance) ? requestedBalance as WholesaleSection : null;
  const byBalance: Record<WholesaleSection, typeof allRows> = { activos: [], finalizados: [], cancelados: [] };
  if (wholesaleList) for (const row of allRows) byBalance[wholesaleSection(row)].push(row);
  const groups = wholesaleList
    ? (selectedBalance ? [selectedBalance] : SECTION_ORDER.filter((section) => section !== "cancelados" || byBalance.cancelados.length > 0)).map((balance) => ({ balance, rows: byBalance[balance] }))
    : [{ balance: null, rows: allRows }];
  // Sin aprobar: van arriba de los activos, con otro color. No tienen importe acordado, así que no suman en ninguna cuenta hasta que el dueño los aprueba.
  const unapproved = wholesaleList && (!selectedBalance || selectedBalance === "activos") ? await listOrders(db, { kind, search, stage, pending, archived, review: "unapproved" }) : [];
  const unapprovedIds = unapproved.map(row => row.reference);
  const rowCount = selectedBalance ? byBalance[selectedBalance].length : allRows.length;
  const wholesaleIds = groups.flatMap(group => group.rows.filter(row => row.kind === "mayorista").map(row => row.reference));
  const listedIds = [...unapprovedIds, ...wholesaleIds];
  // Lo que no depende entre sí va junto: la pantalla espera la consulta más lenta, no la suma de todas.
  // Pagos confirmados (para la fecha en que se completó el saldo) y unidades entregadas por pedido (entregas parciales).
  const [[previewLines, lineChecks], galleries, paidRows, deliveredRows, dispatches] = listedIds.length > 0 ? await Promise.all([
    db.select({ id: inquiryLines.id, inquiryId: inquiryLines.inquiryId, title: inquiryLines.title, quantity: inquiryLines.quantity, productId: inquiryLines.productId,
      unitPriceUsdMinor: inquiryLines.unitPriceUsdMinor, unitPriceMinor: inquiryLines.unitPriceMinor, lineSubtotalMinor: inquiryLines.lineSubtotalMinor })
      .from(inquiryLines).where(inArray(inquiryLines.inquiryId, listedIds)).orderBy(inquiryLines.id)
      .then(async (lines) => [lines, await wholesaleLineOrderStatus(db, lines.map(line => ({ id: line.id, quantity: line.quantity })))] as const),
    loadGalleries(db),
    db.select({ inquiryId: orderPayments.inquiryId, amountMinor: orderPayments.amountMinor, paidAt: orderPayments.paidAt, createdAt: orderPayments.createdAt })
      .from(orderPayments).where(and(inArray(orderPayments.inquiryId, listedIds), eq(orderPayments.status, "confirmado"))),
    db.select({ inquiryId: lineDeliveries.inquiryId, n: sql<number>`sum(${lineDeliveries.quantity})::int` }).from(lineDeliveries)
      .where(inArray(lineDeliveries.inquiryId, listedIds)).groupBy(lineDeliveries.inquiryId),
    orderDispatchLinks(db, listedIds),
  ]) : [[[], new Map()], new Map(), [], [], new Map()] as const;
  const paymentsByOrder = Map.groupBy(paidRows, p => p.inquiryId);
  const deliveredByOrder = new Map(deliveredRows.map(r => [r.inquiryId, Number(r.n)]));
  const linesByOrder = Map.groupBy(previewLines, line => line.inquiryId);
  const active = groupActiveOrders(groups.find(g=>g.balance==="activos")?.rows ?? [], r=>
    activeGroup(r, (linesByOrder.get(r.reference) ?? []).map(l=>{
      const check = lineChecks.get(l.id);
      return {id:l.id,quantity:l.quantity,bought:check?.bought ?? 0,fromStock:check?.fromStock ?? false};
    }), dispatches.get(r.reference) ?? [], deliveredByOrder.get(r.reference) ?? 0));
  const taskById = new Map(active.flatMap(g=>g.rows.map(r=>[r.reference,g] as const)));
  const requests = new Map((unapprovedIds.length ? await db.select({ id: inquiries.id, customerId: inquiries.customerId, subtotalMinor: inquiries.subtotalMinor, discountMinor: inquiries.discountMinor,
    comboDiscountMinor: inquiries.comboDiscountMinor, promotionDiscountMinor: inquiries.promotionDiscountMinor }).from(inquiries).where(inArray(inquiries.id, unapprovedIds)) : []).map(row => [row.id, row]));
  const productImages = new Map(catalog.products.map(product => [product.id, product.images[0]?.src]));
  const allBalancesHref = () => {
    const params = new URLSearchParams({ tipo: "mayorista", ...(search ? { q: search } : {}), ...(stage ? { etapa: stage } : {}), ...(pending ? { pendiente: pending } : {}), ...(archived ? { eliminados: "1" } : {}) });
    return `/admin/pedidos?${params}`;
  };
  const productPreview = (preview: typeof previewLines) => (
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
  );
  const renderUnapproved = (r: (typeof allRows)[number]) => {
    const order = requests.get(r.reference);
    if (!order) return null;
    const preview = linesByOrder.get(r.reference) ?? [];
    const quote = wholesaleRequestQuote(order, preview);
    const asked = quote.usdQuoted ? formatUSD(quote.productsUsd) : quote.quotedArs > 0 ? formatARS(quote.quotedArs) : null;
    const products = preview.map(line => `${line.quantity}× ${line.title}`).join(" · ");
    // Fila compacta: dos renglones en la compu. Las fotos y el precio de cada producto están en la ficha.
    return <AdminSheetRow key={r.reference} name={`${r.name ?? "Sin nombre"}, ${r.reference}`} columns={6} headSpan={3} testId="pedido-fila" data={{ "data-sin-aprobar": r.awaitingWhatsapp ? "whatsapp" : "pendiente" }}
      openLabel={archived ? undefined : r.awaitingWhatsapp ? "Confirmar WhatsApp" : "Revisar y aprobar"}
      head={<>
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <span data-testid="sin-aprobar" className="rounded-full bg-vermilion px-2 text-xs font-bold text-white">Sin aprobar</span>
          <Link href={`/admin/pedidos/${r.reference}`} className="font-mono font-semibold underline">{r.reference}</Link>
          <span>{r.name ?? "Sin nombre"}</span>
          <span className="text-xs text-ink/75">{[r.phone, when(r.createdAt)].filter(Boolean).join(" · ")}</span>
        </div>
        {products && <p className="truncate text-xs text-ink/75" title={products} data-testid="pedido-productos-preview">{products}</p>}
        {asked && <p className="text-xs font-semibold tabular-nums lg:hidden">Pidió por {asked}</p>}
      </>}
      cells={<>
        <td data-heading="Acordado" className="p-2 text-right" data-testid="importe-pedido">{asked && <b className="block tabular-nums">{asked}</b>}<span className="text-xs text-ink/75">A confirmar</span></td>
        <td data-heading="Cobrado" className="p-2 text-right text-ink/75">—</td>
        <td data-final={archived ? "restaurar" : "ficha"} className="p-2 text-xs">{archived ? <AdminRecordDelete kind="wholesale" recordId={r.reference} archived /> : <Link href={`/admin/pedidos/${r.reference}`} className="font-semibold underline">Ver ficha</Link>}</td>
      </>}
      detail={archived ? <p className="text-sm">Restauralo para poder aprobarlo.</p> : <div data-testid="revision-en-lista"><AdminWholesaleReview id={r.reference} quote={quote} rate={r.rate10k} awaitingWhatsapp={r.awaitingWhatsapp} customerId={order.customerId} /></div>} />;
  };
  const renderRow = (r: (typeof allRows)[number]) => {
                const wholesale = r.kind === "mayorista";
                const preview = linesByOrder.get(r.reference) ?? [];
                const bought = boughtProgress(preview.flatMap(line => lineChecks.get(line.id) ?? []));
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
                      {productPreview(preview)}
                      <Link href={`/admin/pedidos/${r.reference}#productos`} className="mt-1 inline-block text-xs font-semibold text-ink/75 underline">
                        {preview.length > 3 ? `+${preview.length - 3} más · ` : ""}{bought.bought}/{bought.total} u. compradas ({bought.percent}%)
                      </Link>
                    </div>}
                    {!r.cancelled && <div><AdminOrderPrepared endpoint={`/api/admin/pedidos/${r.reference}`} preparedAt={r.preparedAt} editable={!archived} compact /></div>}
                    {wholesale && !r.cancelled && (() => {
                      const fullyPaid = isFullyPaid(r);
                      const lapse = preparedAndPaid({ createdAt: r.createdAt, preparedAt: r.preparedAt, deliveredAt: r.deliveredAt, fullyPaid,
                        paidAt: fullyPaid ? fullyPaidAt(paymentsByOrder.get(r.reference) ?? [], wholesaleOrderTotal(r)) : null });
                      if (!lapse) return null;
                      return <span data-testid="plazo-preparado-pagado" data-dias={lapse.kind === "dias" ? lapse.days : undefined}
                        title={lapse.kind === "dias" ? `Desde el pedido (${deliveredOn(r.createdAt)}) hasta ${deliveredOn(lapse.completedAt)}, cuando quedó preparado y pagado por completo.` : "El pedido no tiene registrada la fecha en que quedó preparado o pagado por completo."}
                        className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${lapse.kind === "dias" ? "border-emerald/40 text-emerald" : "border-ink/20 text-ink/65"}`}>{preparedAndPaidText(lapse)}</span>;
                    })()}
                  </td>
                  <td data-heading={kind === "mayorista" ? "Seguimiento" : "Tipo"} className="max-w-80 p-2 align-top">{kind === "mayorista" ? <>
                    {wholesale && <AdminDispatchLinks links={dispatches.get(r.reference) ?? []} compact />}
                    {r.tracking && <p className="mt-1 border-t border-ink/10 pt-1 text-xs"><span className="text-ink/70">Guía al cliente:</span> {r.carrier} <span className="break-all font-mono">{r.tracking}</span></p>}
                  </> : kindName[r.kind]}</td>
                  <td data-heading={wholesaleList ? "Logística" : "Etapa"} className="p-2 align-top">{wholesaleList ? (() => {
                    const trips = dispatches.get(r.reference) ?? [];
                    // Un flete por kilo se puede presupuestar antes de que salga el bolso.
                    const task = taskById.get(r.reference);
                    const label = logisticsLabel(r.logistics, trips);
                    const needsQuote = r.shippingRequired && r.shippingCostMinor === null;
                    const status = task?.id === "cobrar" && needsQuote ? "Revisar envío" : task?.title ?? LOGISTICS_LABEL[label];
                    const units = preview.reduce((n, line) => n + line.quantity, 0);
                    const deliveredUnits = deliveredByOrder.get(r.reference) ?? 0;
                    const partial = !r.cancelled && !r.deliveredAt && deliveredUnits > 0 && deliveredUnits < units
                      ? <span data-testid="entrega-parcial" className="mb-1 block w-fit rounded-full bg-gold/40 px-2 py-0.5 text-xs font-semibold text-ink">Entrega parcial · {deliveredUnits}/{units} u.</span> : null;
                    // Solo queda finalizado al completar el cobro y la entrega.
                    if (!r.cancelled && isFullyPaid(r) && r.deliveredAt != null) return <>
                      {partial}
                      <span data-testid="finalizado" className="inline-block whitespace-nowrap rounded-full bg-emerald px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-paper">FINALIZADO</span>
                      <span data-testid="entrega" data-entrega={r.deliveredAt ? "entregado" : "pendiente"} className={`mt-1 block text-xs font-semibold ${r.deliveredAt ? "text-emerald" : "text-ink/80"}`}>{r.deliveredAt ? `Entregado ${deliveredOn(r.deliveredAt)}` : "Pendiente de entrega"}</span>
                    </>;
                    return <>
                      {partial}
                      <span data-testid="logistica" data-logistica={task?.id ?? label} className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${logisticsTone[task ? taskTone[task.id] : label]}`}>{status}</span>
                      {!r.cancelled && !r.deliveredAt && isFullyPaid(r) && <span className="block text-xs font-semibold text-emerald">Pagado · pendiente de entrega</span>}
                      {r.cancelled && <b className="mt-1 block text-xs text-vermilion">Cancelado</b>}
                      {!r.cancelled && r.deliveredAt && <span data-testid="entrega" data-entrega="entregado" className="mt-1 block text-xs font-semibold text-emerald">Entregado {deliveredOn(r.deliveredAt)} · {needsQuote ? "envío sin cotizar" : r.agreedMinor === null ? "total sin definir" : "saldo pendiente"}</span>}
                    </>;
                  })() : r.cancelled ? <b className="text-vermilion">Cancelado</b> : STAGE_LABEL[r.stage as Stage] ?? r.stage}</td>
                  <td data-heading="Acordado" className="p-2 text-right">{r.agreedMinor === null ? <span className="text-ink/75">A confirmar</span> : r.agreedUsdMinor === null ? formatARS(r.agreedMinor) : formatUSD(r.agreedUsdMinor)}{wholesale && r.rate10k && <span className="block text-xs text-ink/75">{formatRate(r.rate10k)} por USD</span>}</td>
                  <td data-heading="Cobrado" className="p-2 text-right">{amount(r.confirmedMinor)}
                    {depositText !== null && <span className="block text-xs text-ink/75">Seña cubierta: {depositText}</span>}
                    {wholesale && !r.cancelled && (() => {
                      const total = wholesaleOrderTotal(r);
                      if (total === null) return <span className="block text-xs text-ink/75" data-testid="saldo-pendiente">{r.agreedMinor === null ? "Falta definir el importe" : "Falta cotizar el envío"}</span>;
                      return <span className="block text-xs text-ink/75" data-testid="saldo-pendiente">Queda por pagar: {amount(remainingOrderBalance(total, r.confirmedMinor)!)}{r.shippingRequired && r.shippingCostMinor !== null && r.shippingCostMinor > 0 ? <> (incluye envío {formatARS(r.shippingCostMinor)})</> : null}</span>;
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
  };
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{kind === "mayorista" ? "Pedidos mayoristas" : "Pedidos y encargos"}</h1>
        {kind === "mayorista" && <div className="flex flex-wrap gap-2">
          {!archived && <Link href="/admin/mayoristas/solicitud-de-pedido" className="inline-flex min-h-11 items-center rounded-md border border-emerald px-4 text-sm font-bold text-emerald">Solicitud de pedido</Link>}
          <Link href="/admin/pedidos/nuevo-mayorista" className="inline-flex min-h-11 items-center rounded-md bg-emerald px-4 text-sm font-semibold text-paper">Nuevo pedido mayorista</Link>
          <Link href="/admin/precios-mayoristas" className="inline-flex min-h-11 items-center rounded-md border border-ink/25 bg-white px-4 text-sm font-semibold">Precios mayoristas</Link>
          {!archived && <Link href="/admin/compras?vista=despachos&clientes=1#despacho-mayorista" className="inline-flex min-h-11 items-center rounded-md border border-ink/30 px-4 text-sm font-semibold">Agrupar en un despacho</Link>}
        </div>}
      </div>
      <p className="mt-2 max-w-3xl text-sm text-ink/75">{kind === "mayorista" ? "Gestioná los pedidos aprobados y los que cargaste manualmente. Los que llegaron y todavía no aprobaste están arriba de los activos, marcados «Sin aprobar»." : "Un pedido es una consulta con seguimiento: se abre al confirmar una venta, al aprobar una solicitud mayorista o desde el detalle de cualquier consulta."}</p>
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
      {wholesaleList && (selectedBalance || rowCount > 0 || unapproved.length > 0) && (
        <nav className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Saldo del cliente">
          {selectedBalance ? <Link href={allBalancesHref()} className="font-semibold underline">Ver activos y finalizados</Link>
            : groups.map(({balance:value})=>value && <Fragment key={value}>
              <a href={`#saldo-${value}`} data-testid={`saldo-${value}`} className="font-semibold underline">{SECTION_LABEL[value]} ({byBalance[value].length})</a>
              {value==="activos" && active.map(g=><a key={g.id} href={`#saldo-${g.id}`} data-testid={`saldo-${g.id}`} className="underline">{g.title} ({g.rows.length})</a>)}
            </Fragment>)}
        </nav>
      )}
      <p role="status" className="mt-4 text-sm text-ink/70" data-testid="pedidos-cantidad">{rowCount} {rowCount === 1 ? "pedido" : "pedidos"}{unapproved.length > 0 && <> · <b className="text-vermilion" data-testid="sin-aprobar-cantidad">{unapproved.length} sin aprobar</b></>}</p>
      {rowCount + unapproved.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-ink/40 bg-white/60 p-8 text-center text-ink/70">{search || stage || pending ? "No encontramos pedidos con esos filtros." : archived ? "No hay pedidos mayoristas eliminados." : kind === "mayorista" ? "Todavía no hay pedidos mayoristas. Podés cargar el primero con «Nuevo pedido mayorista»." : <>Todavía no hay pedidos con seguimiento. Abrí uno desde <Link href="/admin/consultas" className="underline">Consultas</Link>.</>}</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-ink/15 bg-white">
          <table className="order-grid w-full min-w-[820px] text-sm">
            <thead><tr className="bg-paper-2 text-left text-xs uppercase tracking-wide"><th className="p-2">Pedido</th><th className="p-2">{kind === "mayorista" ? "Seguimiento" : "Tipo"}</th><th className="p-2">{wholesaleList ? "Logística" : "Etapa"}</th><th className="p-2 text-right">Acordado</th><th className="p-2 text-right">Cobrado</th><th className="p-2">Pendientes</th></tr></thead>
            {groups.map(({ balance, rows }) => balance === "activos" ? <Fragment key={balance}>
              <tbody><tr><th colSpan={6} id="saldo-activos" data-testid="grupo-activos" className="scroll-mt-4 bg-paper-2 px-3 py-3 text-left font-semibold">
                Activos ({rows.length}){unapproved.length > 0 && <span className="text-vermilion"> + {unapproved.length} sin aprobar</span>} <span className="ml-2 text-xs font-normal">Por tarea pendiente · Los más antiguos primero en cada grupo</span>
              </th></tr>{unapproved.map(renderUnapproved)}{!rows.length && !unapproved.length && <tr><td colSpan={6} className="p-3 text-sm">No hay pedidos activos.</td></tr>}</tbody>
              {active.map(g=><AdminCollapsibleRows key={`${g.id}|${search}|${stage}|${pending}|${selectedBalance}`} id={`saldo-${g.id}`} testId={`grupo-${g.id}`} title={g.title} hint={g.hint} count={g.rows.length} colSpan={6}
                defaultOpen={g.id==="sin_pedir" || g.id==="sin_despachar" || Boolean(search || stage || pending || selectedBalance)}
                className={g.id==="sin_pedir"?"border-vermilion/40 bg-vermilion/5":g.id==="sin_despachar"?"border-gold bg-gold/20":"border-emerald/40 bg-emerald/10 text-emerald"}>
                {g.rows.map(renderRow)}
              </AdminCollapsibleRows>)}
            </Fragment> : balance === "finalizados" && rows.length > 0 ? <Fragment key={balance}>
              <tbody aria-hidden><tr><td colSpan={6} className="h-6 border-t border-ink/15 bg-paper" /></tr></tbody>
              {/* Cerrado de entrada; abierto si se buscó, se filtró o se pidió esta sección, para no esconder el resultado. */}
              <AdminCollapsibleRows key={`${search}|${stage ?? ""}|${pending ?? ""}|${selectedBalance ?? ""}`} id="saldo-finalizados" testId="grupo-finalizados" title={SECTION_LABEL.finalizados} hint={SECTION_HINT.finalizados} count={rows.length} colSpan={6}
                defaultOpen={Boolean(search || stage || pending || selectedBalance)} className="border-emerald bg-emerald/15 uppercase tracking-wide text-emerald">{rows.map(renderRow)}</AdminCollapsibleRows>
            </Fragment> : <tbody key={balance ?? "todos"} aria-labelledby={balance ? `saldo-${balance}` : undefined}>
              {balance && <tr aria-hidden><td colSpan={6} className="h-6 border-t border-ink/15 bg-paper" /></tr>}
              {balance && <tr><th scope="rowgroup" colSpan={6} id={`saldo-${balance}`} data-testid={`grupo-${balance}`} className={`scroll-mt-4 border-t-2 px-3 py-3 text-left font-semibold ${balance === "finalizados" ? "border-emerald bg-emerald/15 uppercase tracking-wide text-emerald" : balance === "cancelados" ? "border-vermilion/40 bg-vermilion/5" : "border-ink/25 bg-paper-2"}`}>
                {SECTION_LABEL[balance]} ({rows.length})
                <span className="ml-2 text-xs font-normal normal-case tracking-normal text-ink/75">{SECTION_HINT[balance]}</span>
              </th></tr>}
              {balance && rows.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-sm text-ink/70">No hay pedidos en este grupo.</td></tr>}
              {rows.map(renderRow)}
            </tbody>)}
          </table>
        </div>
      )}
    </div>
  );
}
