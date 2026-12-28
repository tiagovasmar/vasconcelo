import { Sheet } from "@/components/admin-sheet";
import { deliveryText } from "@/features/consultas/ui";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { inquiryLines } from "@/db/schema";
import { awaitingWholesaleWhatsapp } from "@/features/mayorista/whatsapp-order-status";
import { AdminOrderCustomer } from "@/components/admin-order-customer";
import { AdminOrderProductPhoto } from "@/components/admin-order-product-photo";
import { AdminWholesaleLineCheck } from "@/components/admin-wholesale-line-check";
import { listOrderLosses } from "@/features/customers/losses";
import { catalog } from "@/content/catalog";
import { AdminWholesaleAdditions } from "@/components/admin-wholesale-additions";
import { listWholesaleAdditions, stockAdditionBlock, wholesaleAdditionBlock } from "@/features/pedidos/wholesale-additions";
import { COST_LABELS } from "@/features/pedidos/mayorista-costos";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { AccessLinkButton } from "@/components/access-link-button";
import { AdminWholesaleOrder, AdminWholesaleTracking } from "@/components/admin-wholesale-order";
import { AdminOrderAssignments, travelState } from "@/components/admin-order-assignments";
import { effectiveWholesaleCosts, orderAssignmentView, reconciledCategories } from "@/features/importaciones/order-assignments";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { getDb } from "@/db/client";
import { when } from "@/features/consultas/ui";
import { shipmentProgressLabel, STAGE_LABEL, stagesFor, type Stage, type TrackKind } from "@/features/pedidos/etapas";
import { adminOrderDetail, INCIDENT_KIND_LABEL, isWholesaleOrderRequest, wholesaleOrderLogistics } from "@/features/pedidos/service";
import { logisticsLabel } from "@/features/pedidos/estado-mayorista";
import { linkedSaleCommission, listWholesaleOrderCosts, orderUsdEquivalent } from "@/features/pedidos/mayorista-admin";
import { amountWithQuotedShipping, depositPercent, PAYMENT_STATUS_LABEL, remainingOrderBalance, senaUsdFor, summarizePayments } from "@/features/pedidos/etapas";
import { averageCosts } from "@/features/costos/service";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { requireAdmin } from "@/server/admin";
import { AdminRecordDelete } from "@/components/admin-record-delete";
import { AdminOrderPayment } from "@/components/admin-order-payment";
import { isRecordArchived } from "@/features/admin/record-archives";
import { attributionFor, describeDirectDelivery, directTrackingPath } from "@/features/mayorista/directo";
import { paymentLabelOf } from "@/features/sales/service";
import { CopyButton } from "@/components/copy-button";
import { WALLET_REVIEW } from "@/features/pedidos/pago-mercadopago";
import { stockStateFor } from "@/features/pedidos/stock-comprobante";
import { orderCoverage } from "@/features/pedidos/stock-cover";
import { isStockCover } from "@/features/pedidos/stock-cover-id";
import { AdminStockCover, AdminStockRelease } from "@/components/admin-stock-cover";
import { isOwnStockLine, ownStockCosts } from "@/features/pedidos/stock-lines";
import { boughtProgress, emptyWholesaleLineCheck, wholesaleLineOrderStatus } from "@/features/pedidos/wholesale-line-checks";
import { AdminWholesaleDelivery } from "@/components/admin-wholesale-delivery";
import { AdminWholesalePartialDelivery } from "@/components/admin-wholesale-partial-delivery";
import { wholesaleDeliveryHistory } from "@/features/pedidos/entrega-mayorista";
import { AdminOrderPrepared } from "@/components/admin-order-prepared";
import { AdminOrderFix } from "@/components/admin-order-fix";
import { orderFixBlock, orderLineLimits } from "@/features/pedidos/correcciones";
import { AdminDispatchLinks } from "@/components/admin-dispatch-links";
import { orderDispatchLinks } from "@/features/importaciones/order-dispatches";
import { isFullyPaid } from "@/features/pedidos/estado-mayorista";
import { listAllProducts } from "@/features/catalog/data";
import { loadGalleries, parseGallery } from "@/features/catalog/overrides";
import { formatWholesaleLinePrice, wholesaleLinePrice } from "@/features/pedidos/wholesale-line-prices";

export const dynamic = "force-dynamic";

const kindName = { stock: "Compra de stock", encargo: "Encargo", mayorista: "Pedido mayorista" } as const;
const noticeState: Record<string, string> = { pendiente: "Pendiente", enviando: "Enviando", enviado: "Enviado", fallido: "Falló" };
const card = "mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5";
const h2 = "text-base font-semibold";
const paymentKind = { sena: "Seña", saldo: "Saldo", pago_total: "Pago total", otro: "Otro pago" };

export default async function AdminPedidoDetalle({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin(`/admin/pedidos/${id}`);
  const db = getDb();
  const d = await adminOrderDetail(db, id);
  if (!d) notFound();
  const { inquiry: i, track, events, payments, receipts, incidents, refunds, items, totals, notices, deliveries } = d;
  const ep = `/api/admin/pedidos/${id}`;
  const kind = (track?.kind ?? "stock") as TrackKind;
  const requestsHref = "/admin/mayoristas/solicitud-de-pedido";
  const quotedArs = i.subtotalMinor - i.discountMinor - i.comboDiscountMinor - i.promotionDiscountMinor;
  const wholesale = kind === "mayorista";
  // Las consultas que no dependen entre sí van juntas: la pantalla espera la más lenta, no la suma.
  const [archived, lossRecords, attribution, avg, reconciledById, ownStockById] = await Promise.all([
    wholesale && isRecordArchived(db, "wholesale", id), wholesale ? listOrderLosses(db, id) : [], attributionFor(db, id),
    averageCosts(db, [...new Set(items.map((x) => x.productId))]), wholesale ? reconciledCategories(db, [id]) : null, wholesale ? ownStockCosts(db, [id]) : null,
  ]);
  const reconciled = reconciledById?.get(id) ?? [];
  const review = isWholesaleOrderRequest(i, track, attribution?.intent === "consulta");
  const awaitingWhatsapp = review && awaitingWholesaleWhatsapp(i.status);
  const hdr = await headers();
  const origin = `${hdr.get("x-forwarded-proto")?.split(",")[0] ?? (process.env.NODE_ENV === "production" ? "https" : "http")}://${hdr.get("x-forwarded-host")?.split(",")[0] ?? hdr.get("host") ?? "localhost"}`;
  const directOrder = attribution?.channel === "mayorista-directo" && attribution.intent === "pedido";
  const directDelivery = (() => { try { return JSON.parse(i.deliveryJson) as { method?: string; zone?: string; street?: string; number?: string; unit?: string | null; locality?: string; province?: string; postalCode?: string }; } catch { return {}; } })();
  const lostWhole = lossRecords.some((l) => l.fullOrder && l.voidedAt === null);
  const agreedWithShipping = amountWithQuotedShipping(track?.agreedMinor ?? null, kind === "mayorista" ? track?.shippingCostMinor : null);
  const shippingPending = directOrder && directDelivery.method === "envio" && track?.shippingCostMinor == null;
  const pay = summarizePayments({ agreedMinor: shippingPending ? null : agreedWithShipping, ...totals });
  const stageOptions = stagesFor(kind).map((s) => ({ value: s, label: STAGE_LABEL[s] }));
  const pendingReceipts = receipts.filter((r) => r.status === "pendiente_revision");
  const [stockState, [wholesaleCosts, saleCommission, wholesaleLogistics], assignmentView, [additions, additionBlock, stockBlock, storeProducts], coverage, [productChecks, galleries, savedPrices], [fixBlock, fixLimits], dispatchById, deliveryHistory] = await Promise.all([
    i.orderKind !== "mayorista" && i.paymentPreference === "transferencia" && (receipts.length > 0 || payments.some((p) => p.method === "mercadopago")) ? stockStateFor(getDb(), id) : null,
    track?.kind === "mayorista"
    ? Promise.all([listWholesaleOrderCosts(db, id), linkedSaleCommission(db, id), wholesaleOrderLogistics(db, id, track.stage)])
    : [[], 0, null] as const,
    !review && track && kind !== "stock" && !track.cancelledAt ? orderAssignmentView(db, id) : null,
    kind === "mayorista" ? Promise.all([listWholesaleAdditions(db, id), wholesaleAdditionBlock(db, id), stockAdditionBlock(db, id), listAllProducts()]) : [[], null, null, []] as const,
    kind === "mayorista" && !review ? orderCoverage(db, id) : new Map<number, number>(),
    kind === "mayorista" ? Promise.all([
    wholesaleLineOrderStatus(db, items.map(item => ({ id: item.lineId, quantity: item.quantity }))), loadGalleries(db),
    db.select({ id: inquiryLines.id, quantity: inquiryLines.quantity, unitPriceMinor: inquiryLines.unitPriceMinor,
      unitPriceUsdMinor: inquiryLines.unitPriceUsdMinor, lineSubtotalMinor: inquiryLines.lineSubtotalMinor,
      discount: inquiryLines.promotionDiscountMinor }).from(inquiryLines).where(eq(inquiryLines.inquiryId, id)),
  ]) : [new Map(), new Map(), []] as const,
    kind === "mayorista" && !review && track && !track.cancelledAt
    ? Promise.all([orderFixBlock(db, id), orderLineLimits(db, items.map((item) => item.lineId))]) : [null, null] as const,
    kind === "mayorista" && !review ? orderDispatchLinks(db, [id]) : null,
    kind === "mayorista" && !review && track ? wholesaleDeliveryHistory(db, id) : [],
  ]);
  const dispatchLinks = dispatchById?.get(id) ?? [];
  const allRejected = receipts.length > 0 && receipts.every((r) => r.status === "rechazado");
  const refunded = refunds.reduce((n, r) => n + r.amountMinor, 0);
  const combined = effectiveWholesaleCosts(wholesaleCosts, assignmentView?.costs, reconciled, id);
  const effective = { ...combined, costs: [...combined.costs, ...(ownStockById?.get(id) ?? [])] };
  const stockByProduct = new Map(storeProducts.map((p) => [p.id, p.stockQuantity ?? 0]));
  const additionsById = new Map(additions.map((a) => [a.id, a]));
  const linePrices = new Map(savedPrices.map(line => [line.id, wholesaleLinePrice(line)]));
  const fixCurrency: "USD" | "ARS" = track?.agreedUsdMinor != null ? "USD" : "ARS";
  const fixLines = fixLimits ? items.map((item) => {
    const saved = savedPrices.find((line) => line.id === item.lineId);
    const unit = fixCurrency === "USD" ? saved?.unitPriceUsdMinor ?? null : saved && saved.unitPriceMinor > 0 ? saved.unitPriceMinor : null;
    const limit = fixLimits.get(item.lineId) ?? { min: 0, removable: true, reasons: [] };
    return { lineId: item.lineId, productId: item.productId, title: item.title, sku: item.sku, quantity: item.quantity, unit, fromStock: isOwnStockLine({ fulfillment: item.fulfillment, additionId: item.additionId ?? null }), ...limit };
  }) : [];
  const progressBought = boughtProgress(productChecks.values());
  const deliveryUnits = items.reduce((acc, l) => ({ total: acc.total + l.quantity - (l.lost ?? 0), delivered: acc.delivered + Math.min(l.delivered, l.quantity - (l.lost ?? 0)) }), { total: 0, delivered: 0 });
  const productSubtotal = { USD: 0, ARS: 0 };
  let unpricedLines = 0;
  for (const price of linePrices.values()) {
    if (price) productSubtotal[price.currency] += price.subtotal;
    else unpricedLines++;
  }
  /** Solicitud cotizada en dólares (lista mayorista en USD, sin líneas en pesos): se aprueba en USD y los pesos quedan como referencia. */
  const usdQuoted = productSubtotal.USD > 0 && productSubtotal.ARS === 0;
  const productSubtotalLabel = [
    productSubtotal.USD && formatWholesaleLinePrice(productSubtotal.USD, "USD"),
    productSubtotal.ARS && formatWholesaleLinePrice(productSubtotal.ARS, "ARS"),
  ].filter(Boolean).join(" + ");
  const productPromotions = savedPrices.reduce((sum, line) => sum + line.discount, 0);
  const productImages = new Map(catalog.products.map(product => [product.id, product.images[0]?.src]));
  const history = [
    ...events.map((e) => ({ ...e, id: `event:${e.id}` })),
    ...wholesaleCosts.flatMap((c) => [
      { id: `cost:${c.id}`, kind: `Pago de ${COST_LABELS[c.category as keyof typeof COST_LABELS] ?? c.category}`, occurredAt: c.paidAt, createdAt: c.createdAt, publicText: null, internalText: `${c.currency} ${(c.amountMinor / 100).toFixed(2)}${c.note ? ` · ${c.note}` : ""}${c.voidedAt !== null ? " · ANULADO" : ""}`, actorEmail: c.createdByEmail },
      ...(c.voidedAt !== null ? [{ id: `cost-void:${c.id}`, kind: "Pago de costo anulado", occurredAt: c.voidedAt, createdAt: c.voidedAt, publicText: null, internalText: c.voidReason, actorEmail: c.voidedByEmail }] : []),
    ]),
  ].sort((a, b) => b.occurredAt - a.occurredAt || b.createdAt - a.createdAt);
  const paidRefunds = refunds.filter((r) => r.status === "reintegrado").reduce((sum, r) => sum + r.amountMinor, 0);
  const wholesaleRate = kind === "mayorista" ? i.fxRate10k : null;
  const confirmedUsd = kind === "mayorista" && track?.agreedUsdMinor && track.agreedMinor
    ? Math.round(totals.confirmedMinor * track.agreedUsdMinor / track.agreedMinor)
    : wholesaleRate ? orderUsdEquivalent(totals.confirmedMinor, wholesaleRate) : null;
  const depositUsd = wholesaleRate && d.senaMinor !== null ? senaUsdFor(track?.agreedUsdMinor ?? null, kind) ?? orderUsdEquivalent(d.senaMinor, wholesaleRate) : null;
  const balance = remainingOrderBalance(agreedWithShipping, totals.confirmedMinor);
  const agreedUsd = track?.agreedUsdMinor ?? null;
  const useUsd = agreedUsd !== null;
  const paidUsd = balance === 0 && totals.confirmedMinor === track?.agreedMinor ? track?.agreedUsdMinor ?? confirmedUsd
    : totals.confirmedMinor === d.senaMinor ? depositUsd : confirmedUsd;
  const remainingDeposit = remainingOrderBalance(d.senaMinor, totals.confirmedMinor);
  const needsWholesaleDeposit = kind === "mayorista" && !track?.cancelledAt && track?.stage !== "entregado"
    && remainingDeposit !== null && remainingDeposit > 0;
  const amountForSummary = (ars: number, usd: number | null = null) => useUsd && usd !== null ? formatUSD(usd) : formatARS(ars);
  const shippingUsd = agreedUsd !== null && track?.agreedMinor
    ? Math.round((track.shippingCostMinor ?? 0) * agreedUsd / track.agreedMinor)
    : 0;
  const summaryTotalUsd = agreedUsd === null ? null : agreedUsd + shippingUsd;
  const summaryBalanceUsd = summaryTotalUsd === null || paidUsd === null ? null
    : balance === 0 ? 0 : Math.max(0, summaryTotalUsd - paidUsd);
  const summaryMoney = (ars: number, usd: number | null) => <>
    {amountForSummary(ars, usd)}
    {useUsd && usd !== null && <span className="block text-sm font-medium text-ink/75">{formatARS(ars)} ARS</span>}
  </>;
  const canEditRate = kind === "mayorista" && i.source === "manual" && totals.confirmedMinor === 0;
  const excess = agreedWithShipping === null ? 0 : Math.max(0, totals.confirmedMinor - paidRefunds - agreedWithShipping);
  const adjustmentFields = totals.confirmedMinor > 0 ? [{ name: "adjustmentReason", label: "Motivo de la corrección", required: true, maxLength: 300 }] : [];
  const agreedInPesosForm = <AdminForm endpoint={ep} compact fixed={{ action: "agreed" }} fields={[{
    name: "agreedMinor", label: "Importe acordado", type: "pesos", required: true,
    defaultValue: track?.agreedMinor ? String(track.agreedMinor / 100) : "",
  }, ...adjustmentFields]} submit="Guardar importe" ok="Importe guardado." idempotent={false} testId="form-importe" />;

  const stageSection = track && kind !== "mayorista" && (
          <section className={card} id="entrega" data-testid="admin-etapa">
            <h2 className={h2}>Etapa del pedido</h2>
            <p className="mt-1 text-lg font-bold" data-testid="admin-etapa-actual">{track.cancelledAt ? lostWhole ? "Pedido completo perdido" : "Cancelado" : STAGE_LABEL[track.stage as Stage]}</p>
            <details className="mt-2" open><summary className="cursor-pointer text-sm font-semibold underline">Ver etapas del pedido</summary>
            <ol className="mt-2 flex flex-wrap gap-2 text-xs" aria-label="Etapas">
              {stagesFor(kind).map((s) => { const done = events.some((e) => e.kind === "stage" && e.stage === s); return <li key={s} className={`rounded-full px-2.5 py-1 ring-1 ${s === track.stage ? "bg-emerald text-paper ring-emerald" : done ? "bg-emerald/10 ring-emerald/40" : "ring-ink/20 text-ink/75"}`}>{STAGE_LABEL[s]}</li>; })}
            </ol></details>
            {!track.cancelledAt && (
              <div className="mt-4">
                <p className="mb-2 text-xs text-ink/70">Cargá la etapa con su fecha real. El transporte internacional se actualiza desde <Link href="/admin/compras?vista=despachos&clientes=1" className="underline">Envíos</Link>.</p>
                <AdminForm endpoint={ep} fields={[
                  { name: "stage", label: "Nueva etapa", type: "select", options: stageOptions, required: true, defaultValue: track.stage },
                  { name: "occurredAt", label: "Fecha real", type: "date", required: true },
                  { name: "publicNote", label: "Nota para la cliente (opcional)", optional: true, maxLength: 300 },
                  { name: "internalNote", label: "Nota interna (opcional)", optional: true, maxLength: 500 },
                  { name: "correction", label: "Corregir una etapa cargada por error (retroceder)", type: "checkbox" },
                ]} fixed={{ action: "stage" }} submit="Guardar etapa" ok="Etapa guardada." testId="form-etapa" />
              </div>
            )}
          </section>
  );
  const paymentSection = track ? (() => {
    const editTotal = <>
            {!track.cancelledAt && track.stage !== "entregado" && (
              <details className="mt-3" open={kind !== "mayorista" || track.agreedMinor === null}>
                <summary className="cursor-pointer text-sm font-semibold underline">{track.agreedMinor === null ? "Cargar total acordado" : "Editar total y cotización"}</summary>
                <p className="my-2 text-xs text-ink/70">{kind === "mayorista" ? "Si cambió el precio final, corregí el total y dejá el motivo. Los ingresos ya registrados se conservan y el saldo se recalcula." : "Podés corregirlo hasta confirmar el primer pago."}</p>
                {wholesaleRate || canEditRate ? <>
                  <AdminForm endpoint={ep} compact fixed={{ action: "agreed" }} fields={[{
                    name: "agreedUsdMinor", label: "Importe acordado en USD", type: "usd", required: true,
                    defaultValue: track.agreedUsdMinor === null ? "" : String(track.agreedUsdMinor / 100),
                    help: wholesaleRate ? `Se usa la cotización guardada de ${formatRate(wholesaleRate)} por USD.` : "Ingresá la cotización para calcular el equivalente en pesos.",
                  }, ...(canEditRate ? [{
                    name: "rateMinor", label: "Nueva cotización (ARS por USD)", type: "pesos" as const, optional: true,
                    help: "Dejá el campo vacío para conservar la cotización guardada.",
                  }] : []), ...adjustmentFields]} submit="Guardar importe en USD" ok="Importe guardado." idempotent={false} testId="form-importe-usd" />
                  <details className="mt-3">
                    <summary className="mb-2 cursor-pointer text-sm font-semibold underline">Acordé el importe en pesos</summary>
                    {agreedInPesosForm}
                  </details>
                </> : agreedInPesosForm}
              </details>
            )}
    </>;
    const paymentForm = <>
            {!track.cancelledAt && (kind !== "mayorista" || balance !== null) && (
              <div id="form-pago" className={`scroll-mt-24 ${kind === "mayorista" ? "mt-3" : "mt-4 border-t border-ink/10 pt-4"}`}>
                {!needsWholesaleDeposit && <h3 className="text-sm font-semibold">Registrar pago recibido</h3>}
                <p className="mb-2 text-xs text-ink/75 sm:text-sm">Cargá únicamente lo que recibiste en este pago, sin volver a sumar la seña. {balance !== null && <>Saldo pendiente: <b>{amountForSummary(balance, track.agreedUsdMinor !== null && track.agreedMinor ? Math.round(balance * track.agreedUsdMinor / track.agreedMinor) : null)}</b>. </>}{kind === "mayorista" && "Si recibiste más, se guarda el ingreso real y la diferencia queda como excedente a revisar."}</p>
                <AdminOrderPayment endpoint={ep} wholesale={kind === "mayorista"} preferPesos={i.source === "web" && needsWholesaleDeposit} agreedMinor={track.agreedMinor} agreedUsdMinor={track.agreedUsdMinor}
                  rate10k={wholesaleRate} confirmedMinor={totals.confirmedMinor} balance={balance} depositDue={remainingDeposit}
                  defaultKind={kind === "stock" ? "pago_total" : kind === "mayorista" && remainingDeposit === 0 ? "saldo" : "sena"}
                  receipts={pendingReceipts.map((r) => ({ value: r.id, label: `${r.id} · ${when(r.createdAt)}${r.declaredAmountMinor ? ` · dice ${formatARS(r.declaredAmountMinor)}` : ""}` }))} />
              </div>
            )}
    </>;
    // Mayorista (11/12/2026): primero el formulario (importe y «Confirmar ingreso» a la vista, rápido desde el celular); historial, correcciones y total, debajo.
    return (
          <section className={`${card} scroll-mt-32`} id="admin-pago" data-testid="admin-pago">
            <h2 className={h2}>{needsWholesaleDeposit ? "Registrar seña del 10%" : kind === "mayorista" ? "Pagos" : "Pago"}</h2>
            {kind === "mayorista" && d.senaMinor !== null && !track.cancelledAt && <p className="mt-2 text-sm text-ink/75">
              {balance === 0 ? "Pago completo confirmado." : remainingDeposit ? <>Falta confirmar {formatARS(remainingDeposit)} de la seña del {depositPercent(kind)}%.</> : "Seña confirmada. El saldo se paga cuando el pedido llega a Argentina, antes del despacho o al retirar."}
            </p>}
            {kind !== "mayorista" && <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-ink/75">Importe acordado</dt><dd className="font-extrabold">{track.agreedMinor === null ? "A confirmar" : track.agreedUsdMinor === null ? formatARS(track.agreedMinor) : <>{formatUSD(track.agreedUsdMinor)} <span className="block text-xs font-normal">Equivalente {formatARS(track.agreedMinor)}</span></>}</dd></div>
              <div><dt className="text-xs text-ink/75">Confirmado</dt><dd className="font-extrabold">{formatARS(totals.confirmedMinor)}{confirmedUsd !== null && <span className="block text-xs font-normal">Equivale a {formatUSD(confirmedUsd)}</span>}</dd></div>
              <div><dt className="text-xs text-ink/75">Estado</dt><dd className="font-semibold">{PAYMENT_STATUS_LABEL[pay.status]}</dd></div>
            </dl>}
            {d.senaMinor !== null && kind === "encargo" && <p className="mt-1 text-xs text-ink/70">Seña del 20% {formatARS(d.senaMinor)}. Los pagos confirmados se descuentan del total.</p>}
            {kind === "mayorista" ? <>
              {paymentForm}
              {payments.length > 0 && <details className="mt-4 border-t border-ink/10 pt-3" data-testid="historial-pagos">
                <summary className="cursor-pointer text-sm font-semibold underline">Historial y correcciones de pagos ({payments.length})</summary>
            <ul className="mt-2 divide-y divide-ink/10 text-sm" aria-label="Pagos">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="pago-fila">
                  <span><b>{p.currency === "USD" && p.amountUsdMinor !== null ? formatUSD(p.amountUsdMinor) : formatARS(p.amountMinor)}</b>{p.currency === "USD" && <span className="ml-1 text-xs text-ink/70">(equivalente {formatARS(p.amountMinor)})</span>} · {paymentKind[p.kind as keyof typeof paymentKind] ?? "Pago"} · {p.method} · {when(p.paidAt)}{p.status === "anulado" && <b className="ml-2 text-vermilion">ANULADO ({p.voidReason})</b>}</span>
                  {p.status === "confirmado" && <details className="w-full" open={kind !== "mayorista"}>
                    <summary className="cursor-pointer text-xs underline">Corregir pago</summary>
                    <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "void_payment", paymentId: p.id }} fields={[{ name: "reason", label: "Motivo de la anulación", required: true }]} submit="Anular pago" ok="Pago anulado." confirmText="¿Anular este pago? Queda registrado como anulado." idempotent={false} /></div>
                  </details>}
                </li>
              ))}
            </ul>
              </details>}
              {editTotal}
            </> : <>{editTotal}
            <ul className="mt-4 divide-y divide-ink/10 text-sm" aria-label="Pagos">
              {payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="pago-fila">
                  <span><b>{p.currency === "USD" && p.amountUsdMinor !== null ? formatUSD(p.amountUsdMinor) : formatARS(p.amountMinor)}</b>{p.currency === "USD" && <span className="ml-1 text-xs text-ink/70">(equivalente {formatARS(p.amountMinor)})</span>} · {paymentKind[p.kind as keyof typeof paymentKind] ?? "Pago"} · {p.method} · {when(p.paidAt)}{p.status === "anulado" && <b className="ml-2 text-vermilion">ANULADO ({p.voidReason})</b>}</span>
                  {p.status === "confirmado" && <details className="w-full" open>
                    <summary className="cursor-pointer text-xs underline">Corregir pago</summary>
                    <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "void_payment", paymentId: p.id }} fields={[{ name: "reason", label: "Motivo de la anulación", required: true }]} submit="Anular pago" ok="Pago anulado." confirmText="¿Anular este pago? Queda registrado como anulado." idempotent={false} /></div>
                  </details>}
                </li>
              ))}
            </ul>
              {paymentForm}</>}
          </section>
    );
  })() : null;
  return (
    <div className="mx-auto max-w-[1680px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="text-sm"><Link href={review ? requestsHref + (track?.cancelledAt ? "?estado=rechazadas" : awaitingWhatsapp ? "?estado=whatsapp" : "") : kind === "mayorista" ? "/admin/pedidos?tipo=mayorista" : "/admin/consultas"} className="underline underline-offset-4">← {review ? "Solicitud de pedido" : kind === "mayorista" ? "Pedidos mayoristas" : "Consultas"}</Link> · <Link href={`/admin/consultas/${id}`} className="underline underline-offset-4">Ver la consulta original</Link></p>
      <p className="eyebrow mt-3 text-emerald">{review ? "Solicitud mayorista" : kindName[kind]} <span className="font-mono">{id}</span></p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{i.contactName ?? "Sin nombre"}</h1>
      <p className="mt-1 text-sm text-ink/75">{i.userId ? "Con cuenta" : "Invitado"} · {i.contactPhone ?? "sin teléfono"} · {when(i.createdAt)}</p>
      {!review && track && kind === "mayorista" && <section className={card} aria-labelledby="mayorista-resumen">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="mayorista-resumen" className="text-lg font-semibold">Resumen del pedido</h2>
          <AdminRecordDelete kind="wholesale" recordId={id} archived={archived} />
        </div>
        {archived && <p className="mt-3 rounded-lg bg-gold/20 p-3 text-sm font-semibold">Este pedido está en Eliminados. Sus pagos, ventas y seguimiento se conservan.</p>}
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
          <div><dt className="text-ink/75">Total acordado{track.shippingCostMinor != null ? " con envío" : ""}</dt><dd className="text-lg font-bold" data-testid="mayorista-total">{agreedWithShipping === null ? "A confirmar" : summaryMoney(agreedWithShipping, summaryTotalUsd)}</dd></div>
          <div><dt className="text-ink/75">Pagos confirmados</dt><dd className="text-lg font-bold" data-testid="mayorista-pagado">{summaryMoney(totals.confirmedMinor, paidUsd)}</dd></div>
          <div className="rounded-lg bg-emerald/10 px-3 py-2 sm:-my-2"><dt className="font-semibold text-emerald">Queda por pagar</dt><dd className="text-lg font-bold" data-testid="mayorista-saldo">{track.cancelledAt ? lostWhole ? "Cerrado por pérdida · ver saldo del cliente" : "Pedido cancelado" : balance === null ? "A confirmar" : summaryMoney(balance, summaryBalanceUsd)}</dd>
            {/* Celular: acceso directo al formulario de pago (en escritorio el formulario ya queda a la vista, debajo del resumen). */}
            {!track.cancelledAt && !archived && balance !== null && balance > 0 && <dd className="mt-2 sm:hidden"><a href="#form-pago" data-testid="ir-a-pago" className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-emerald px-4 text-sm font-bold text-paper">Registrar pago</a></dd>}
          </div>
        </dl>
        {shippingPending && !track.cancelledAt && <p className="mt-2 text-sm text-ink/75">Envío a domicilio pendiente de cotizar.</p>}
        {!track.cancelledAt && <AdminOrderPrepared endpoint={ep} preparedAt={track.preparedAt} editable={!archived} />}
        {!track.cancelledAt && <AdminWholesaleDelivery endpoint={ep} deliveredAt={track.customerDeliveredAt} version={track.updatedAt} editable={!archived}
          paid={isFullyPaid({ agreedMinor: track.agreedMinor, shippingRequired: directOrder && directDelivery.method === "envio", shippingCostMinor: track.shippingCostMinor, confirmedMinor: totals.confirmedMinor })} />}
        {!track.cancelledAt && deliveryUnits.delivered > 0 && deliveryUnits.delivered < deliveryUnits.total && <p className="mt-2 text-sm" data-testid="resumen-entrega-parcial">
          <b className="rounded-full bg-gold/40 px-2 py-0.5">Entrega parcial</b> {deliveryUnits.delivered} de {deliveryUnits.total} u. entregadas · <a href="#entrega" className="font-semibold underline">ver entregas</a></p>}
        {excess > 0 && <p className="mt-3 rounded-lg border border-amber-500/40 bg-amber-50 p-3 text-sm" data-testid="mayorista-excedente"><b>Excedente recibido: {formatARS(excess)}.</b> Está incluido en lo cobrado. Revisá si corresponde corregir el total acordado o devolver la diferencia; no se suma automáticamente a la venta ni a la ganancia.</p>}
        {wholesaleRate && <p className="mt-1 text-xs text-ink/75">Cotización acordada: {formatRate(wholesaleRate)} por USD.</p>}
        {needsWholesaleDeposit && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald/30 bg-emerald/10 p-4" data-testid="deposito-mayorista">
          <div><p className="text-sm font-semibold">Seña del {depositPercent(kind)}% {totals.confirmedMinor > 0 ? "pendiente" : ""}</p><p className="text-xl font-extrabold tabular-nums">{formatARS(remainingDeposit)}</p></div>
          <a className="inline-flex min-h-11 items-center rounded-md bg-emerald px-4 text-sm font-semibold text-white" href="#admin-pago">Registrar seña del {depositPercent(kind)}%</a>
        </div>}
        <nav aria-label="Gestión del pedido mayorista" className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
          <a className="underline" href="#productos">Productos</a>
          <a className="underline" href="#admin-pago">Pagos</a>
          <a className="underline" href="#entrega">Entregas</a>
          <a className="underline" href="#despachos">Seguimiento ({dispatchLinks.length})</a>
          <a className="underline" href="#admin-mayorista-guia">Guía del cliente</a>
          <a className="underline" href="#admin-mayorista-costos">Costos y ganancia</a>
        </nav>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold underline">Editar contacto</summary>
          <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "wholesale_contact" }} fields={[
            { name: "contactName", label: "Cliente o comercio", required: true, defaultValue: i.contactName ?? "", maxLength: 100 },
            { name: "contactPhone", label: "Teléfono / WhatsApp", defaultValue: i.contactPhone ?? "", maxLength: 24 },
          ]} submit="Guardar contacto" ok="Contacto guardado." idempotent={false} resetAfterSave={false} /></div>
        </details>
      </section>}
      {!review && kind === "mayorista" && paymentSection}
      {!review && track && kind === "mayorista" && <section id="despachos" className={`${card} scroll-mt-8`} aria-labelledby="despachos-titulo" data-testid="seccion-despachos">
        <h2 id="despachos-titulo" className={h2}>Seguimiento · Despachos vinculados</h2>
        <p className="mt-1 text-xs text-ink/75">Seguimiento interno de la importación: sale de las compras asignadas a este pedido y de los despachos donde viajan esas unidades. Si cambiás el tracking en Despachos, se actualiza acá.</p>
        <AdminDispatchLinks links={dispatchLinks} />
        <AdminWholesaleTracking id={id} carrier={track.customerCarrier} trackingNumber={track.customerTrackingNumber} />
      </section>}
      {assignmentView && <AdminOrderAssignments id={id} stockCover={Object.fromEntries(items.filter((x) => coverage.has(x.lineId)).map((x) => [x.lineId, { room: coverage.get(x.lineId)!, stock: stockByProduct.get(x.productId) ?? 0 }]))} view={assignmentView} progress={items} conflicts={effective.conflicts} replaced={effective.replaced}
        manualCategories={[...new Set(wholesaleCosts.filter((c) => c.voidedAt === null).map((c) => c.category))]} chargedShippingMinor={kind === "mayorista" ? track?.shippingCostMinor ?? null : null} />}
      {!review && track && kind === "mayorista" && <AdminWholesaleOrder id={id} resultCosts={effective.costs}
        costs={wholesaleCosts} agreed={track.agreedMinor} agreedUsd={track.agreedUsdMinor} received={totals.confirmedMinor}
        refunded={paidRefunds} rate={wholesaleRate} cancelled={track.cancelledAt !== null} saleCommission={saleCommission}
        logistics={wholesaleLogistics ? logisticsLabel(wholesaleLogistics, dispatchLinks) : null} travel={travelState(items)} />}
      {kind === "mayorista" && <section id="productos" className={`${card} scroll-mt-8`} aria-labelledby="productos-mayoristas">
        <h2 id="productos-mayoristas" className={h2}>{review ? "Productos solicitados" : "Productos del pedido"}</h2>
        {!review && <p className="mt-1 text-xs text-ink/75">Cada producto se marca solo con las unidades que le asignás desde compras (pueden venir de varias): ✅ comprado y tachado, 🟡 parcial, ⬜ sin comprar. Las notas son internas.</p>}
        {!review && items.length > 0 && <div className="mt-3" data-testid="progreso-compra">
          <p className="text-sm font-semibold">{progressBought.bought} de {progressBought.total} {progressBought.total === 1 ? "unidad comprada" : "unidades compradas"} — {progressBought.percent}%</p>
          <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuemin={0} aria-valuemax={progressBought.total} aria-valuenow={progressBought.bought} aria-label="Unidades compradas">
            <div className="h-full rounded-full bg-emerald" style={{ width: `${progressBought.percent}%` }} />
          </div>
        </div>}
        {items.length ? <>
          <dl className="mt-3 grid gap-3 rounded-lg bg-emerald/10 p-3 sm:grid-cols-2" data-testid="subtotal-productos">
            <div><dt className="text-sm font-semibold">{unpricedLines && productSubtotalLabel ? "Subtotal de productos con precio" : "Subtotal de productos"}</dt>
              <dd className="text-xl font-extrabold tabular-nums">{productSubtotalLabel || "A cotizar"}</dd>
              {usdQuoted && quotedArs > 0 && <dd className="text-sm font-semibold text-ink/75" data-testid="subtotal-pesos">≈ {formatARS(quotedArs)}{wholesaleRate ? ` con la cotización del pedido (${formatRate(wholesaleRate)} por USD)` : ""}</dd>}
              {unpricedLines > 0 && <dd className="text-xs text-ink/75">{unpricedLines === 1 ? "1 línea sin precio unitario" : `${unpricedLines} líneas sin precio unitario`}</dd>}
              {productPromotions > 0 && <dd className="text-xs text-ink/75">Descuento registrado: {formatWholesaleLinePrice(productPromotions, "ARS")}</dd>}
            </div>
            <div><dt className="text-sm font-semibold">Total acordado{track?.shippingCostMinor ? " con envío" : ""}</dt>
              <dd className="text-xl font-extrabold tabular-nums">{agreedWithShipping === null || shippingPending ? "A confirmar" : amountForSummary(agreedWithShipping, track?.shippingCostMinor ? null : track?.agreedUsdMinor)}</dd>
              {agreedWithShipping !== null && !shippingPending && !track?.shippingCostMinor && useUsd && track?.agreedUsdMinor ? <dd className="text-sm font-semibold text-ink/75" data-testid="acordado-pesos">≈ {formatARS(agreedWithShipping)}</dd> : null}
              {track?.shippingCostMinor ? <dd className="text-xs text-ink/75">Envío cotizado: {formatARS(track.shippingCostMinor)}</dd> : null}
            </div>
          </dl>
          <Sheet label="Productos del pedido" head={["Producto", "Cantidad", "Precio unitario", "Subtotal", "Estado"]}><tbody>
            {items.map(item => {
              const price = linePrices.get(item.lineId);
              const gallery = parseGallery(galleries.get(item.productId));
              const check = productChecks.get(item.lineId);
              const done = !review && check?.ordered === true;
              return <tr key={item.lineId} data-testid="mayorista-control-producto">
                <th scope="row"><div className="sheet-head">
                  <AdminOrderProductPhoto src={gallery ? gallery[0]?.src : productImages.get(item.productId)} title={item.title} size={40} />
                  <div><span className={`font-semibold ${done ? "text-ink/55 line-through decoration-2" : ""}`} data-testid={done ? "producto-pedido-proveedor" : undefined}>{item.title}</span>
                    <small className={done ? "line-through" : ""}>{item.sku}{item.additionId && !isStockCover(item.additionId) ? " · Agregado posterior" : ""}{done && !check?.fromStock && <span className="sr-only"> · ya pedido al proveedor</span>}</small></div>
                </div></th>
                <td data-label="Cantidad"><strong>{item.quantity}</strong></td>
                <td data-label="Precio unitario">{price ? formatWholesaleLinePrice(price.unit, price.currency) : <em>Pendiente</em>}</td>
                <td data-label="Subtotal">{price ? <strong>{formatWholesaleLinePrice(price.subtotal, price.currency)}</strong> : <span className="sheet-empty">—</span>}</td>
                <td data-label="Estado" data-text="wide">{review ? <span className="sheet-empty">Por revisar</span> : <div>
                  <AdminWholesaleLineCheck endpoint={ep} lineId={item.lineId} title={item.title}
                    editable={!archived && track?.cancelledAt === null} initial={check?.check ?? emptyWholesaleLineCheck}
                    assigned={check?.assigned ?? 0} quantity={item.quantity} legacy={check?.legacy ?? false} fromStock={check?.fromStock ?? false} />
                  {!archived && !check?.legacy && <AdminStockCover endpoint={ep} lineId={item.lineId} title={item.title} room={coverage.get(item.lineId) ?? 0} stock={stockByProduct.get(item.productId) ?? 0} />}
                  {!stockBlock && isStockCover(item.additionId) && item.fulfillment === "stock" && item.delivered === 0 && <AdminStockRelease endpoint={ep} lineId={item.lineId} title={item.title} quantity={item.quantity} />}
                </div>}</td>
              </tr>;
            })}
          </tbody></Sheet>
        </> : <p className="mt-2 text-sm text-ink/75">Este pedido todavía no tiene productos cargados.</p>}
        {!review && track && !archived && !track.cancelledAt && <AdminWholesaleAdditions source="stock" endpoint={ep} version={track.updatedAt} blocked={stockBlock} agreedUsd={track.agreedUsdMinor} agreedArs={track.agreedMinor}
          needsRate={!i.fxRate10k && !(track.agreedMinor !== null && track.agreedUsdMinor)}
          products={storeProducts.filter((p) => !p.retired && (p.stockQuantity ?? 0) > 0 && catalog.products.some((c) => c.id === p.id)).map((p) => ({ id: p.id, title: p.title, sku: p.sku, stock: p.stockQuantity!, storeUsd: p.priceUsdMinor ?? null }))} />}
        {fixLimits && track && <AdminOrderFix endpoint={ep} version={track.updatedAt} currency={fixCurrency} agreed={fixCurrency === "USD" ? track.agreedUsdMinor : track.agreedMinor}
          lines={fixLines} blocked={archived ? "El pedido está en Eliminados. Restauralo antes de corregirlo." : fixBlock}
          products={catalog.products.filter((p) => !p.retired && !p.addonOnly).map((p) => ({ id: p.id, title: p.title, sku: p.sku }))} />}
      </section>}
      {!review && track && kind === "mayorista" && <section id="entrega" className={`${card} scroll-mt-8`} aria-labelledby="entregas-titulo" data-testid="seccion-entregas">
        <h2 id="entregas-titulo" className={h2}>Entregas al cliente</h2>
        <p className="mt-1 text-xs text-ink/75">Registrá qué productos y cuántas unidades entregaste. Varias entregas por pedido; no cambia el saldo ni genera cobros. Con todo entregado, el pedido queda marcado «Entregado».</p>
        <AdminWholesalePartialDelivery endpoint={ep} editable={!archived && track.cancelledAt === null} deliveredAt={track.customerDeliveredAt} history={deliveryHistory}
          lines={items.map((l) => ({ lineId: l.lineId, title: l.title, sku: l.sku, quantity: l.quantity, delivered: l.delivered, lost: l.lost ?? 0 }))} />
      </section>}
      {review && <section className={card} data-testid="revision-solicitud-mayorista">
        <h2 className={h2}>{track?.cancelledAt ? "Solicitud rechazada" : awaitingWhatsapp ? "Esperando WhatsApp" : "Revisar solicitud"}</h2>
        {awaitingWhatsapp && !track?.cancelledAt && <div className="mt-3 space-y-3">
          <p className="text-sm text-ink/75">Buscá este número de pedido en WhatsApp y confirmá la recepción desde acá.</p>
          <AdminButton endpoint={ep} body={{ action: "wholesale_whatsapp_received" }} label="Recibí el pedido por WhatsApp" ok="Recepción confirmada." confirmText="¿Recibiste por WhatsApp el mensaje con esta referencia?" />
        </div>}
        {!track?.cancelledAt && <>
          {!awaitingWhatsapp && <>
          {i.customerId && <Link href={`/admin/clientes/${i.customerId}`} className="mt-2 inline-block text-sm font-semibold underline">Ver perfil del cliente</Link>}
          <p className="mt-2 text-sm text-ink/75">Confirmá el total de los productos. Al aprobar, la solicitud pasa a Pedidos mayoristas y se habilita la seña del 10%.</p>
          {(() => {
            const usdDefault = i.subtotalMinor > 0 && productSubtotal.USD > 0 ? String(Math.round(productSubtotal.USD * quotedArs / i.subtotalMinor) / 100) : "";
            const pesosForm = (testId?: string) => <AdminForm endpoint={ep} compact fixed={{ action: "approve_wholesale_request" }} fields={[{
              name: "agreedMinor", label: "Total acordado de productos en pesos", type: "pesos", required: true,
              defaultValue: quotedArs > 0 ? String(Math.round(quotedArs / 100)) : "",
            }]} submit={testId ? "Aprobar solicitud" : "Aprobar en pesos"} ok="Solicitud aprobada." idempotent={false} testId={testId} />;
            const usdForm = (testId?: string) => <AdminForm endpoint={ep} compact fixed={{ action: "approve_wholesale_request" }} fields={[{
              name: "agreedUsdMinor", label: "Total acordado de productos en USD", type: "usd", required: true, defaultValue: usdDefault,
              help: `Se usa la cotización del pedido de ${formatRate(wholesaleRate!)} por USD${quotedArs > 0 ? ` (pedido ≈ ${formatARS(quotedArs)})` : ""}.`,
            }]} submit={testId ? "Aprobar solicitud" : "Aprobar en USD"} ok="Solicitud aprobada." idempotent={false} testId={testId} />;
            if (usdQuoted && wholesaleRate) return <>
              <p className="mt-3 rounded-md bg-paper-2 px-3 py-2 text-sm tabular-nums" data-testid="total-solicitud-usd">Total pedido: <b>{formatUSD(productSubtotal.USD)}</b>{quotedArs > 0 && <> · ≈ {formatARS(quotedArs)}</>}</p>
              <div className="mt-3">{usdForm("aprobar-solicitud")}</div>
              <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold underline">Aprobar con total en pesos</summary><div className="mt-2">{pesosForm()}</div></details>
            </>;
            return <>
              <div className="mt-3">{pesosForm("aprobar-solicitud")}</div>
              {wholesaleRate && <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold underline">Aprobar con total en USD</summary><div className="mt-2">{usdForm()}</div></details>}
            </>;
          })()}
          </>}
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-semibold text-vermilion underline">Rechazar solicitud</summary>
            <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "reject_wholesale_request" }} fields={[
              { name: "reason", label: "Motivo interno", required: true, maxLength: 300 },
              { name: "publicText", label: "Mensaje para el cliente", optional: true, maxLength: 300 },
            ]} submit="Confirmar rechazo" ok="Solicitud rechazada." confirmText="¿Rechazar definitivamente esta solicitud?" testId="rechazar-solicitud" /></div>
          </details>
        </>}
      </section>}
      {!attribution && i.orderKind !== "mayorista" && <p className="mt-1 text-sm" data-testid="admin-entrega-pago"><b>Entrega:</b> {(() => { try { return deliveryText(i.deliveryJson) || i.deliveryMethod; } catch { return i.deliveryMethod; } })()} · <b>Pago:</b> {paymentLabelOf(i.paymentPreference)}{pendingReceipts.length > 0 && <> · <b className="text-vermilion">{pendingReceipts.length === 1 ? "1 comprobante en revisión" : `${pendingReceipts.length} comprobantes en revisión`}</b></>}</p>}
      {events.filter((e) => e.internalText?.startsWith(WALLET_REVIEW)).map((e) => <p key={e.id} className="mt-2 border-l-4 border-vermilion bg-vermilion/10 p-3 text-sm" data-testid="admin-mercadopago-revisar"><b>Mercado Pago, para revisar.</b> {e.internalText!.slice(e.internalText!.indexOf(": ") + 2)}</p>)}
      {stockState && <p className={`mt-2 border-l-4 p-3 text-sm ${"failed" in stockState || allRejected ? "border-vermilion bg-vermilion/10" : "border-emerald bg-emerald/10"}`} data-testid="admin-stock-comprobante">
        {"failed" in stockState
          ? <><b>Stock sin descontar.</b> {stockState.failed.replace(/^No se pudo descontar el stock al recibir .+? \S+: /, "")} Revisá el stock y, si podés cumplir, registrá la venta desde la consulta.</>
          : allRejected
          ? <><b>Rechazaste el comprobante, pero el stock sigue descontado</b> por la venta <Link href={`/admin/ventas/${stockState.saleId}`} className="font-mono underline">{stockState.saleId}</Link>. Si el pedido no se concreta, anulá esa venta y el stock vuelve.</>
          : <><b>Stock descontado</b> {stockState.wallet ? "al acreditarse el pago de Mercado Pago" : stockState.auto ? "al recibir el comprobante" : ""} · venta <Link href={`/admin/ventas/${stockState.saleId}`} className="font-mono underline">{stockState.saleId}</Link>.{stockState.wallet ? "" : " El pago se confirma aparte, abajo."}</>}
      </p>}
      {attribution && <section className={card} aria-labelledby="origen-pedido" data-testid="admin-origen-directo">
        <h2 id="origen-pedido" className={h2}>Origen: landing mayorista directa</h2>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-ink/75">Tipo</dt><dd className="font-semibold">{attribution.intent === "pedido" ? "Pedido enviado (todavía no es una venta)" : "Consulta"}</dd>
          <dt className="text-ink/75">Campaña</dt><dd className="[overflow-wrap:anywhere]" data-testid="admin-utm">{[attribution.utmSource && `fuente ${attribution.utmSource}`, attribution.utmMedium && `medio ${attribution.utmMedium}`, attribution.utmCampaign && `campaña ${attribution.utmCampaign}`, attribution.utmContent && `contenido ${attribution.utmContent}`, attribution.utmTerm && `término ${attribution.utmTerm}`].filter(Boolean).join(" · ") || "Sin parámetros UTM (entró por el enlace directo)"}</dd>
          {directOrder && <>
            <dt className="text-ink/75">Cliente</dt><dd className="font-semibold" data-testid="admin-directo-nombre">{i.contactName ?? "Sin nombre"}</dd>
            <dt className="text-ink/75">Teléfono</dt><dd data-testid="admin-directo-telefono">{i.contactPhone ?? "Sin teléfono"}</dd>
            <dt className="text-ink/75">Entrega</dt><dd data-testid="admin-directo-entrega"><b>{({ envio: "Envío a domicilio", retiro: "Retirar pedido", encuentro: "Punto de encuentro en CABA" } as Record<string, string>)[directDelivery.method ?? ""] ?? "Entrega"}</b> · {describeDirectDelivery(directDelivery, track?.shippingCostMinor ?? null)}</dd>
            <dt className="text-ink/75">Comprobantes</dt><dd data-testid="admin-directo-comprobantes">{receipts.length === 0 ? "Todavía no subió ninguno" : receipts.map((r) => <span key={r.id} className="mr-3 inline-block"><a href={`/api/comprobantes/${r.id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{r.originalName || r.id}</a> · {r.status === "pendiente_revision" ? <b className="text-vermilion">en revisión</b> : r.status === "aceptado" ? "aceptado" : "rechazado"}</span>)}</dd>
          </>}
        </dl>
        {directOrder && <>
          {!review && directDelivery.method === "envio" && <div className="mt-3"><AdminForm endpoint={ep} compact fixed={{ action: "shipping_cost" }} fields={[{ name: "shippingCostMinor", label: track?.shippingCostMinor == null ? "Costo de envío (pendiente: cotizalo)" : "Costo de envío cotizado", type: "pesos", required: true, defaultValue: track?.shippingCostMinor != null ? String(track.shippingCostMinor / 100) : "" }]} submit="Guardar costo de envío" ok="Costo de envío guardado: el cliente lo ve en su seguimiento." idempotent={false} testId="form-envio-directo" /></div>}

          <div className="mt-3 flex flex-wrap items-center gap-2"><CopyButton text={`${origin}${directTrackingPath(id)}`} label="Copiar enlace del seguimiento privado" className="border border-ink/25" /><span className="text-xs text-ink/70">Es privado: compartilo solo con este cliente (por ejemplo, por WhatsApp).</span></div>
        </>}
      </section>}


      {review ? null : !track ? (
        <section className={card}>
          <h2 className={h2}>Todavía sin seguimiento</h2>
          <p className="mt-1 text-sm text-ink/75">Abrí el seguimiento cuando confirmes el pedido. La cliente lo ve en su cuenta (o por un enlace privado si compró como invitada).</p>
          <div className="mt-3"><AdminButton endpoint={ep} body={{ action: "open" }} label="Abrir seguimiento" ok="Seguimiento abierto." /></div>
        </section>
      ) : (
        <>
          {kind !== "mayorista" && stageSection}
          {kind !== "mayorista" && paymentSection}

          <AdminOrderCustomer inquiry={i} track={track} payments={payments} refunded={paidRefunds} items={items} costs={wholesaleCosts} />


          {kind === "mayorista" && <AdminWholesaleAdditions endpoint={ep} version={track.updatedAt} blocked={additionBlock} agreedUsd={track.agreedUsdMinor} agreedArs={track.agreedMinor}
            needsRate={!i.fxRate10k && !(track.agreedMinor !== null && track.agreedUsdMinor)}
            products={catalog.products.filter((p) => !p.retired && !p.addonOnly).map((p) => ({ id: p.id, title: p.title, sku: p.sku }))} />}

          {additions.length > 0 && <section className={card} data-testid="agregados-mayorista">
            <h2 className={h2}>Ampliaciones del pedido</h2>
            <ul className="mt-2 divide-y divide-ink/10">{additions.map((a) => <li key={a.id} className="py-3 text-sm">
              <p className="font-semibold">Agregado {when(a.occurredAt)} · {formatUSD(a.addedUsdMinor)}</p>
              <p className="text-xs text-ink/70">Registrado {when(a.createdAt)} · {a.createdByEmail}</p>
              <ul className="my-2">{a.items.map((l, index) => <li key={index}>{l.quantity} × {l.title} · {formatUSD(l.unitUsdMinor)} c/u · {formatUSD(l.quantity * l.unitUsdMinor)}</li>)}</ul>
              <p>{a.reason}</p>
              {a.afterAgreedUsdMinor !== null && <p>Total acordado: {formatUSD(a.beforeAgreedUsdMinor ?? 0)} → {formatUSD(a.afterAgreedUsdMinor)}</p>}
            </li>)}</ul>
          </section>}

          <section className={card} id="comprobantes" data-testid="admin-comprobantes">
            <h2 className={h2}>Comprobantes subidos</h2>
            <p className="mt-1 text-xs text-ink/70">Son archivos privados. Subirlos no confirma nada: vos confirmás el ingreso arriba.</p>
            {receipts.length === 0 ? <p className="mt-2 text-sm text-ink/75">Ninguno todavía.</p> : (
              <ul className="mt-2 divide-y divide-ink/10 text-sm">
                {receipts.map((r) => (
                  <li key={r.id} className="py-2" data-testid="comprobante-fila">
                    <p><b className="font-mono">{r.id}</b> · {when(r.createdAt)} · {r.uploaderKind} · {r.status === "pendiente_revision" ? <b className="text-vermilion">Pendiente de revisión</b> : r.status === "aceptado" ? "Aceptado" : `Rechazado (${r.rejectReason})`} · <a href={`/api/comprobantes/${r.id}`} target="_blank" rel="noopener noreferrer" className="underline">Abrir</a></p>
                    {r.declaredAmountMinor && <p className="text-xs text-ink/75">La persona dice haber transferido {formatARS(r.declaredAmountMinor)}{r.note ? ` · «${r.note}»` : ""}</p>}
                    {r.status === "pendiente_revision" && <div className="mt-1"><AdminForm endpoint={ep} compact fixed={{ action: "reject_receipt", receiptId: r.id }} fields={[{ name: "reason", label: "Motivo del rechazo", required: true }]} submit="Rechazar comprobante" ok="Comprobante rechazado." idempotent={false} /></div>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={card} id={kind === "mayorista" ? "articulos" : undefined} data-testid="admin-articulos">
            <h2 className={h2}>{kind === "mayorista" ? "Envíos y costo por artículo" : "Artículos, entregas parciales y costo"}</h2>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr className="text-left text-xs text-ink/70"><th className="py-1 pr-2">Artículo</th><th className="pr-2">Pedido</th><th className="pr-2">Llegó</th><th className="pr-2">En camino</th><th className="pr-2">Sin enviar</th><th className="pr-2">Entregado</th><th>Costo</th></tr></thead>
                <tbody>
                  {items.map((l) => (
                    <tr key={l.lineId} className="border-t border-ink/10" data-testid="admin-articulo">
                      <td className="py-1.5 pr-2">{l.title}{(l.lost ?? 0) > 0 && <span className="block text-xs font-semibold text-vermilion">Perdidas: {l.lost}</span>}{l.additionId && !isStockCover(l.additionId) && <span className="block text-xs font-semibold text-emerald">Agregado posterior · {when(additionsById.get(l.additionId)?.occurredAt ?? i.createdAt)}</span>}<span className="block text-xs text-ink/75">{l.fulfillment === "stock" && kind === "mayorista" ? "de tu stock" : l.fulfillment}{l.shipments.length ? ` · ${l.shipments.map((s) => `${s.quantity} en ${s.label} (${shipmentProgressLabel(s.status)})`).join(", ")}` : ""}</span></td>
                      <td className="pr-2">{l.quantity}</td><td className="pr-2">{l.arrived}</td><td className="pr-2">{l.inTransit}</td><td className="pr-2">{l.notShipped}</td><td className="pr-2">{l.delivered}</td>
                      <td className="text-xs">{avg.has(l.productId) ? `Prom. ${formatARS(avg.get(l.productId)!)}` : <b>Costo pendiente</b>}{kind !== "stock" && avg.has(l.productId) && <span className="ml-1"><AdminButton endpoint={ep} body={{ action: "apply_cost", lineId: l.lineId }} label="Aplicar" ok="Costo aplicado." /></span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {kind !== "mayorista" && !track.cancelledAt && items.some((l) => l.deliverable > 0) && (
              <div className="mt-4 border-t border-ink/10 pt-4">
                <h3 className="text-sm font-semibold">Registrar una entrega (parcial o total)</h3>
                <p className="mb-2 text-xs text-ink/70">Solo se puede entregar lo que ya llegó a Argentina y no se entregó. El pedido figura entregado cuando no queda ninguna unidad por entregar.</p>
                <AdminForm endpoint={ep} fixed={{ action: "delivery" }} fields={[
                  { name: "lineId", label: "Artículo", type: "select", required: true, options: items.filter((l) => l.deliverable > 0).map((l) => ({ value: String(l.lineId), label: `${l.title} (listas: ${l.deliverable})` })) },
                  { name: "quantity", label: "Cantidad entregada", type: "int", required: true },
                  { name: "method", label: "Cómo", type: "select", required: true, options: [{ value: "retiro", label: "Retiró en el local" }, { value: "envio", label: "Se envió" }] },
                  { name: "deliveredAt", label: "Fecha real", type: "date", required: true },
                  { name: "publicNote", label: "Nota para la cliente (opcional)", optional: true },
                ]} submit="Registrar entrega" ok="Entrega registrada." testId="form-entrega" />
              </div>
            )}
            {deliveries.length > 0 && <p className="mt-3 text-xs text-ink/75">{deliveries.length} entrega(s) registrada(s).</p>}
          </section>

          <section className={card} data-testid="admin-incidentes">
            <h2 className={h2}>Incidentes y reintegros</h2>
            <p className="mt-1 text-xs text-ink/70">Cancelar un pedido NO significa que el dinero ya fue reintegrado. El sistema no transfiere nada: registrás el reintegro a devolver y, cuando lo hiciste, lo marcás con fecha y constancia.</p>
            <ul className="mt-2 space-y-2 text-sm">
              {incidents.map((x) => (
                <li key={x.id} className="rounded-lg bg-paper-2 p-3" data-testid="incidente-fila">
                  <b>{INCIDENT_KIND_LABEL[x.kind] ?? x.kind}</b> · {when(x.openedAt)} · {x.status === "abierto" ? <b className="text-vermilion">Abierto</b> : `Resuelto: ${x.resolution}`}
                  {x.internalDetail && <span className="block text-xs text-ink/75">Interno: {x.internalDetail}</span>}
                  {x.status === "abierto" && <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "resolve_incident", incidentId: x.id }} fields={[{ name: "resolution", label: "Cómo se resolvió", required: true }, { name: "resolvedAt", label: "Fecha", type: "date", required: true }]} submit="Marcar resuelto" ok="Incidente resuelto." idempotent={false} /></div>}
                </li>
              ))}
              {refunds.map((r) => (
                <li key={r.id} className="rounded-lg bg-paper-2 p-3" data-testid="reintegro-fila">
                  <b>Reintegro {formatARS(r.amountMinor)}</b> · {r.status === "reintegrado" ? <>Reintegrado el {when(r.refundedAt!)} · constancia: {r.evidence}</> : <b className="text-vermilion">Pendiente de devolución</b>}
                  {r.status === "pendiente" && <div className="mt-2"><AdminForm endpoint={ep} compact fixed={{ action: "mark_refunded", refundId: r.id }} fields={[{ name: "refundedAt", label: "Fecha en que lo devolviste", type: "date", required: true }, { name: "evidence", label: "Constancia (n.º de operación)", required: true }]} submit="Marcar como reintegrado" ok="Reintegro registrado." confirmText="¿Confirmás que ya devolviste este dinero? Queda registrado con fecha y constancia." idempotent={false} /></div>}
                </li>
              ))}
            </ul>
            {totals.confirmedMinor > 0 && <p className="mt-2 text-xs text-ink/75">Pagado y confirmado: {formatARS(totals.confirmedMinor)} · registrado para reintegrar: {formatARS(refunded)}.</p>}
            <div className="mt-4 grid gap-6 border-t border-ink/10 pt-4 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold">Abrir un incidente</h3>
                <AdminForm endpoint={ep} fixed={{ action: "incident" }} fields={[
                  { name: "kind", label: "Tipo", type: "select", required: true, options: Object.entries(INCIDENT_KIND_LABEL).map(([v, l]) => ({ value: v, label: l })) },
                  { name: "openedAt", label: "Fecha", type: "date", required: true },
                  { name: "publicText", label: "Qué ve la cliente (opcional)", optional: true, type: "textarea", maxLength: 300 },
                  { name: "internalDetail", label: "Detalle interno (opcional)", optional: true, type: "textarea" },
                ]} submit="Registrar incidente" ok="Incidente registrado." />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Registrar un reintegro a devolver</h3>
                <AdminForm endpoint={ep} fixed={{ action: "refund" }} fields={[
                  { name: "amountMinor", label: "Importe", type: "pesos", required: true },
                  { name: "incidentId", label: "Incidente relacionado (opcional)", type: "select", optional: true, options: incidents.map((x) => ({ value: x.id, label: `${INCIDENT_KIND_LABEL[x.kind] ?? x.kind} · ${when(x.openedAt)}` })) },
                  { name: "internalNote", label: "Nota interna (opcional)", optional: true },
                ]} submit="Registrar reintegro" ok="Reintegro registrado como pendiente." />
              </div>
            </div>
          </section>

          <section className={card}>
            <h2 className={h2}>Notas, enlace privado y cancelación</h2>
            <div className="mt-3 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="text-sm font-semibold">Agregar una nota</h3>
                <AdminForm endpoint={ep} fixed={{ action: "note" }} fields={[
                  { name: "publicText", label: "Nota PÚBLICA (la ve la cliente)", type: "textarea", optional: true, maxLength: 400 },
                  { name: "internalText", label: "Nota INTERNA (solo vos)", type: "textarea", optional: true },
                ]} submit="Agregar nota" ok="Nota agregada." />
              </div>
              <div className="space-y-4">
                {!i.userId && kind !== "mayorista" && (
                  <div>
                    <h3 className="text-sm font-semibold">Acceso de invitado</h3>
                    <p className="mb-2 text-xs text-ink/70">Esta persona compró sin cuenta. Solo ve su pedido desde el mismo navegador o con un enlace privado que le compartas.</p>
                    <AccessLinkButton inquiryId={id} />
                  </div>
                )}
                {!track.cancelledAt && track.stage !== "entregado" && (
                  <div>
                    <h3 className="text-sm font-semibold">Cancelar el pedido</h3>
                    <p className="mb-2 text-xs text-ink/70">No devuelve dinero: los reintegros se registran arriba. {items.some((l) => l.additionId && l.fulfillment === "stock") ? "Lo que salió de tu stock y no entregaste vuelve al stock." : "No mueve stock."}</p>
                    <AdminForm endpoint={ep} fixed={{ action: "cancel" }} fields={[{ name: "reason", label: "Motivo (interno)", required: true }, { name: "publicText", label: "Mensaje para la cliente (opcional)", optional: true }]} submit="Cancelar pedido" ok="Pedido cancelado." confirmText="¿Cancelar este pedido? No se puede deshacer." />
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className={card} data-testid="admin-avisos">
            <h2 className={h2}>Avisos por correo de este pedido</h2>
            {notices.length === 0 ? <p className="mt-2 text-sm text-ink/75">Ninguno (las compras de invitados no reciben correos: ven el estado en la web).</p> : (
              <ul className="mt-2 divide-y divide-ink/10 text-sm">
                {notices.map((n) => <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span>{n.subject} · {when(n.createdAt)} · <b className={n.status === "enviado" ? "text-emerald" : "text-vermilion"}>{noticeState[n.status] ?? n.status}</b>{n.lastError ? ` (${n.lastError})` : ""}</span>{n.status !== "enviado" && <AdminButton endpoint="/api/admin/avisos" body={{ ids: [n.id] }} label="Reintentar" ok="Reintento hecho." />}</li>)}
              </ul>
            )}
          </section>
        </>
      )}

      <section className={card} data-testid="admin-historial">
        <h2 className={h2}>Historial completo (con notas internas)</h2>
        <ol className="mt-2 space-y-1.5 text-sm">
          {history.map((e) => <li key={e.id}><span className="text-xs text-ink/75">{when(e.occurredAt)}</span> · <b>{e.kind === "products_added" ? "Productos agregados después" : e.kind}</b>{Math.abs(e.createdAt - e.occurredAt) > 60_000 && <span className="text-xs text-ink/70"> · registrado {when(e.createdAt)}</span>}{e.publicText ? ` · ${e.publicText}` : ""}{e.internalText ? <span className="text-vermilion"> · [interno] {e.internalText}</span> : null}{e.actorEmail ? <span className="text-xs text-ink/75"> · {e.actorEmail}</span> : null}</li>)}
        </ol>
      </section>
    </div>
  );
}
