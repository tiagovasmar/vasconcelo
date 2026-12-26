import { isStockCover } from "@/features/pedidos/stock-cover-id";
import { INCIDENT_KIND_LABEL, REFUND_STATUS_LABEL, type CustomerOrderView } from "@/features/pedidos/service";
import { amountWithQuotedShipping, depositPercent, remainingOrderBalance, shipmentProgressLabel, senaFor, transferDue } from "@/features/pedidos/etapas";
import { encargo, mayorista } from "@/content/politicas";
import { transferencia } from "@/content/transferencia";
import { formatARS } from "@/lib/format";
import { formatUSD } from "@/features/fx/convert";
import { ReceiptUpload } from "./receipt-upload";
import { CopyButton } from "./copy-button";
import { bankReady } from "@/features/mayorista/directo-cliente";

/** Importe para pegar en la app del banco: solo números, coma decimal si hay centavos. */
const amountForBank = (minor: number) => minor % 100 === 0 ? String(minor / 100) : (minor / 100).toFixed(2).replace(".", ",");

/** Datos extra del pedido INVITADO de la landing mayorista directa: el total y la seña que vio al enviar (estimados) y cómo lo recibe. */
export type DirectOrderExtras = { estimateTotalMinor: number; estimateDepositMinor: number | null; estimateTotalUsdMinor?: number | null; estimateDepositUsdMinor?: number | null; delivery: string };

const day = (ms: number) => new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));
const kindName = { stock: "Compra", encargo: "Encargo", mayorista: "Pedido mayorista" } as const;
const methodName: Record<string, string> = { transferencia: "Transferencia", efectivo: "Efectivo", mercadopago: "Mercado Pago", otro: "Otro medio", saldo_a_favor: "Saldo a favor aplicado" };
const payKind: Record<string, string> = { sena: "Seña", saldo: "Saldo", pago_total: "Pago total", otro: "Pago" };
const receiptState: Record<string, string> = { pendiente_revision: "En revisión", aceptado: "Aceptado", rechazado: "No pudimos usarlo" };

/**
 * «Mi pedido»: línea de seguimiento con fechas reales, estado del pago aparte de la logística, artículos con su avance (llegó / en camino / entregado), notas públicas,
 * incidentes y reintegros. NO muestra notas internas ni costos. Los datos de transferencia son los del comercio, nunca los de otras personas.
 * La consulta por WhatsApp lleva la referencia del pedido.
 */
export function OrderTracking({ walletReturn, view, whatsappNumber, linkToken, direct }: { walletReturn?: "regreso" | "fallo"; view: CustomerOrderView; whatsappNumber: string | null; linkToken?: string; direct?: DirectOrderExtras }) {
  const wa = whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hola, consulto por mi pedido ${view.reference}.`)}` : null;
  const k = linkToken ? `?k=${encodeURIComponent(linkToken)}` : "";
  const sena = view.kind === "stock" ? null : senaFor(view.agreedMinor, view.kind, view.agreedUsdMinor);
  const confirmedMinor = view.payments.reduce((sum, p) => sum + p.amountMinor, 0);
  // La seña se pide recién cuando la tienda confirmó disponibilidad e importe (mismo circuito que el resto de los pedidos mayoristas).
  const bank = bankReady(transferencia);
  const orderTotal = amountWithQuotedShipping(view.agreedMinor, view.shippingCostMinor);
  const balance = remainingOrderBalance(orderTotal, confirmedMinor);
  // Compra de stock propio por transferencia: el total (calculado por el servidor al pedir) se transfiere enseguida. Mientras hay un comprobante en revisión no se pide otro.
  const stockTransfer = view.kind === "stock" && view.paymentPreference === "transferencia" && view.agreedMinor !== null;
  const due: { kind: "sena" | "resto" | "total"; amountMinor: number } | null = transferDue({ ...view, confirmedMinor })
    ?? (stockTransfer && !view.cancelled && view.stage !== "entregado" && view.pendingReceipts === 0 && balance ? { kind: "total", amountMinor: balance } : null);
  // Hasta que la tienda revisa el pago, la primera etapa no se presenta como «confirmado».
  const awaitingPayment = stockTransfer && confirmedMinor === 0 && view.stage === "confirmado" && !view.cancelled;
  // Landing directa: el comprobante se pide cuando hay un importe (del catálogo publicado o confirmado por la tienda) y datos bancarios; sin eso no hay qué transferir.
  const receiptInReview = view.receipts.some((r) => r.status === "pendiente_revision");
  const showUpload = view.canUploadReceipt && (stockTransfer ? Boolean(due && bank && !receiptInReview) : !direct || (view.agreedMinor !== null && bank && !receiptInReview));
  const awaitingPaymentLabel = receiptInReview ? "Pedido recibido · comprobante en revisión" : "Pedido recibido · pendiente de pago";
  // Compra de stock por transferencia sin pago todavía: primero el total, el alias y el comprobante; las etapas del envío quedan plegadas.
  const payTop = awaitingPayment;
  const stages = (
    <ol className="mt-5 space-y-3" aria-label="Etapas del pedido" data-testid="linea-seguimiento">
      {view.steps.map((s) => (
        <li key={s.stage} className="flex gap-3" aria-current={s.current && !view.cancelled ? "step" : undefined}>
          <span aria-hidden="true" className={`mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[.65rem] font-black ${s.reachedAt ? "border-emerald bg-emerald text-paper" : "border-ink/30 bg-white text-transparent"}`}>✓</span>
          <span className={s.reachedAt ? "text-ink" : "text-ink/75"}>
            <span className={s.current && !view.cancelled ? "font-extrabold" : "font-semibold"}>{awaitingPayment && s.stage === "confirmado" ? awaitingPaymentLabel : s.label}</span>
            <span className="block text-xs">{s.reachedAt ? day(s.reachedAt) : "Pendiente"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
  const pago = (
        <div className="min-w-0" data-testid="bloque-pago">
          <h3 className="text-base font-bold">Pago</h3>
          <dl className="mt-2 space-y-1 text-sm">
            <div className="flex justify-between gap-4"><dt>Importe acordado</dt><dd className="font-extrabold" data-testid="importe-acordado">{view.agreedMinor === null ? "A confirmar por la tienda" : formatARS(view.agreedMinor)}</dd></div>
            {sena !== null && <div className="flex flex-wrap justify-between gap-x-4 gap-y-1"><dt>Seña del {depositPercent(view.kind)}% del total</dt><dd className="text-lg font-extrabold" data-testid="importe-sena">{formatARS(sena)}</dd></div>}
            {view.kind === "mayorista" && !view.cancelled && balance !== null && confirmedMinor > 0 && <>
              <div className="flex flex-wrap justify-between gap-x-4"><dt>Pagado</dt><dd className="font-semibold">{formatARS(confirmedMinor)}</dd></div>
              <div className="flex flex-wrap justify-between gap-x-4 border-t border-ink/15 pt-2"><dt>Queda por pagar</dt><dd className="font-extrabold" data-testid="saldo-pedido">{formatARS(balance)}</dd></div>
            </>}
            <div className="flex justify-between gap-4"><dt>Estado del pago</dt><dd className="font-semibold" data-testid="estado-pago">{view.paymentStatusLabel}</dd></div>
          </dl>
          {view.payments.length > 0 && (
            <ul className="mt-2 divide-y divide-ink/10 text-sm" aria-label="Pagos confirmados">
              {view.payments.map((p) => <li key={p.id} className="flex justify-between gap-3 py-1"><span>{payKind[p.kind] ?? "Pago"} · {methodName[p.method] ?? p.method} · {day(p.paidAt)}</span><b>{p.currency === "USD" && p.amountUsdMinor != null ? formatUSD(p.amountUsdMinor) : formatARS(p.amountMinor)}</b></li>)}
            </ul>
          )}
          {view.action && <p className="mt-3 border-l-4 border-gold bg-gold/15 p-3 text-sm font-semibold" data-testid="accion-pedido">{view.action}</p>}
          {view.kind === "mayorista" && !view.cancelled && view.stage !== "entregado" && <p className="mt-3 rounded-lg bg-emerald/10 p-3 text-sm" data-testid="demora-pedido">Tu pedido tarda de <b>{mayorista.delay.text}</b> desde {mayorista.delay.from}.</p>}
          {view.kind !== "stock" && <p className="mt-2 text-xs text-ink/75">Condiciones: seña del {view.kind === "mayorista" ? mayorista.senaPercent : encargo.senaPercent}% del importe confirmado; el resto se paga cuando el pedido llega a Argentina, antes del despacho o del retiro. Si el paquete se pierde o un problema impide cumplir el pedido, se reintegra la seña.</p>}
        </div>
  );
  const comprobantes = (
        <div className="min-w-0" data-testid="bloque-comprobantes">
          {due && walletReturn && <p role="status" className="mb-4 rounded-lg bg-gold/20 p-3 text-sm font-bold">{walletReturn === "fallo" ? "No pudimos confirmar el paso por Mercado Pago. Revisá tu actividad antes de transferir." : "Tu pago se confirma solo cuando Mercado Pago lo acredita. No vuelvas a pagar. Si ya se debitó y sigue sin confirmarse, subí el comprobante."}</p>}
          {due && !bank && <p className="mb-4 rounded-lg border-l-4 border-gold bg-gold/15 p-3 text-sm font-semibold" data-testid="sin-datos-bancarios">Todavía no cargamos los datos para transferir. Te los pasamos por WhatsApp: no transfieras a otra cuenta.</p>}
          {due && walletReturn !== "regreso" && bank && <div id="datos-transferencia" className="mb-4 min-w-0 scroll-mt-20 rounded-lg border border-emerald/30 bg-emerald/5 p-4" data-testid="datos-transferencia">
            <h3 className="text-base font-bold">{due.kind === "sena" ? "Transferí la seña" : due.kind === "total" ? "Transferí el total de tu pedido" : "Completá el pago de tu pedido"}</h3>
            <p className="mt-2 text-2xl font-extrabold" data-testid="importe-transferir">{formatARS(due.amountMinor)}</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div><dt className="text-ink/75">Alias</dt><dd className="break-all text-base font-extrabold" data-testid="alias-transferencia">{transferencia.alias}</dd></div>
              <div><dt className="text-ink/75">CVU</dt><dd className="break-all font-mono text-base font-semibold tabular-nums" data-testid="cvu-transferencia">{transferencia.cvu}</dd></div>
              <div><dt className="text-ink/75">Titular</dt><dd className="font-semibold">{transferencia.titular}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton text={transferencia.alias} label="Copiar alias" className="bg-ink text-paper" testId="copiar-alias" />
              <CopyButton text={transferencia.cvu} label="Copiar CVU" className="border-2 border-ink text-ink" testId="copiar-cvu" />
              <CopyButton text={amountForBank(due.amountMinor)} label="Copiar importe" className="border-2 border-ink text-ink" testId="copiar-importe" />
            </div>
            {due.kind === "sena" && orderTotal !== null && <p className="mt-3 text-sm" data-testid="saldo-entrega">Después de la seña queda <b>{formatARS(Math.max(0, orderTotal - confirmedMinor - due.amountMinor))}</b> para pagar al recibir.</p>}
            {due.kind === "total" && <p className="mt-3 text-sm" data-testid="envio-aparte">{view.shippingIncludedMinor ? `Incluye ${formatARS(view.shippingIncludedMinor)} de envío por correo: tu mitad. La otra mitad la ponemos nosotros.` : "Este importe corresponde solo a los productos. Si elegiste moto, el envío se cotiza aparte por WhatsApp."}</p>}
            <p className="mt-3 text-sm">Usá el alias o el CVU y verificá el titular antes de transferir. Después subí el comprobante.</p>
          </div>}
          <h3 id="subir-comprobante" className="scroll-mt-20 text-base font-bold">Comprobantes de transferencia</h3>
          <p className="mt-1 text-xs text-ink/70">Subir un comprobante no confirma el pago: la tienda lo revisa y confirma el ingreso.</p>
          {view.receipts.length > 0 && (
            <ul className="mt-2 divide-y divide-ink/10 text-sm" aria-label="Comprobantes subidos">
              {view.receipts.map((r) => (
                <li key={r.id} className="flex flex-wrap justify-between gap-2 py-1">
                  <span>{day(r.createdAt)}{r.declaredAmountMinor ? ` · ${formatARS(r.declaredAmountMinor)} (indicado por vos)` : ""}</span>
                  <span className="font-semibold">{receiptState[r.status] ?? r.status} · <a href={`/api/comprobantes/${r.id}${k}`} target="_blank" rel="noopener noreferrer" className="underline">Ver</a></span>
                  {r.rejectReason && <span className="w-full text-xs text-vermilion">{r.rejectReason}</span>}
                </li>
              ))}
            </ul>
          )}
          {showUpload ? <ReceiptUpload reference={view.reference} linkToken={linkToken} /> : receiptInReview ? <p className="mt-2 text-sm text-ink/70" data-testid="comprobante-despues">Estamos revisando tu comprobante. Te avisamos cuando confirmemos el pago.</p> : !view.canUploadReceipt ? <p className="mt-2 text-sm text-ink/70">Este pedido ya no admite comprobantes.</p> : direct ? <p className="mt-2 text-sm text-ink/70" data-testid="comprobante-despues">Vas a poder cargar el comprobante cuando te confirmemos el monto de la seña.</p> : null}
        </div>
  );
  return (
    <section id="seguimiento" aria-labelledby="seguimiento-title" className="mt-8 scroll-mt-20 border border-ink/25 bg-white/80 p-5" data-testid="seguimiento">
      <p className="eyebrow text-vermilion">{view.preorder ? "Preventa" : kindName[view.kind]} · {view.reference}</p>
      <h2 id="seguimiento-title" className="display mt-1 text-3xl normal-case sm:text-4xl">Seguimiento de tu pedido</h2>
      <p className="mt-2 text-lg font-bold" data-testid="etapa-actual">{view.cancelled ? "Pedido cancelado" : awaitingPayment ? awaitingPaymentLabel : view.stageLabel}</p>
      {direct && view.agreedMinor === null && !view.cancelled && (
        <div className="mt-4 rounded-xl bg-emerald p-4 text-paper" data-testid="estimado-directo">
          <p className="text-sm font-bold uppercase tracking-[.12em] text-gold">Pedido recibido</p>
          <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex items-baseline justify-between gap-3 sm:block"><dt>Total estimado</dt><dd className="text-right sm:text-left"><span className="block text-2xl font-extrabold tabular-nums text-gold" data-testid="total-estimado-seguimiento">{direct.estimateTotalUsdMinor ? formatUSD(direct.estimateTotalUsdMinor) : formatARS(direct.estimateTotalMinor)}</span>{direct.estimateTotalUsdMinor ? <span className="block text-xs text-paper/80">≈ {formatARS(direct.estimateTotalMinor)} (cotización del día del pedido)</span> : null}</dd></div>
            {direct.estimateDepositMinor !== null && <div className="flex items-baseline justify-between gap-3 sm:block"><dt>Seña estimada ({depositPercent(view.kind)}%)</dt><dd className="text-right sm:text-left"><span className="block text-2xl font-extrabold tabular-nums text-gold" data-testid="sena-estimada-seguimiento">{direct.estimateDepositUsdMinor ? formatUSD(direct.estimateDepositUsdMinor) : formatARS(direct.estimateDepositMinor)}</span>{direct.estimateDepositUsdMinor ? <span className="block text-xs text-paper/80">≈ {formatARS(direct.estimateDepositMinor)}</span> : null}</dd></div>}
          </dl>
          <p className="mt-3 rounded-lg bg-paper px-3 py-2 text-sm font-bold text-ink" data-testid="aviso-antes-de-transferir">Te confirmamos disponibilidad y monto antes de transferir.</p>
          <p className="mt-2 text-xs text-paper/85">Todavía no pagás nada. Cuando confirmemos el pedido vas a ver acá la seña exacta en pesos (10% del total, con la cotización de ese día), el alias para transferir y dónde subir el comprobante. La seña se descuenta del total; el resto se paga cuando el pedido llega, antes del envío o al retirar.</p>
          <p className="mt-2 text-xs text-paper/85">{direct.delivery}</p>
        </div>
      )}
      {direct && view.agreedMinor !== null && <p className="mt-2 text-sm text-ink/80">{direct.delivery}</p>}
      {view.cancelled && <p className="mt-1 text-sm">Cancelar un pedido no significa que el dinero ya se haya devuelto: si abonaste algo, el estado del reintegro figura más abajo.</p>}

      {view.preorder && <p className="mt-2 text-sm font-semibold">{view.preorder.status === "confirmada"
        ? "Reserva confirmada"
        : view.preorder.status === "liberada" ? "La retención terminó. Si ya transferiste, contactá a la tienda con esta referencia."
        : view.preorder.status === "cancelada" ? "La solicitud de preventa fue cancelada."
        : view.pendingReceipts ? "Unidades retenidas mientras revisamos tu comprobante."
        : `Unidades retenidas hasta ${new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" }).format(view.preorder.expiresAt)}. Cargá el comprobante dentro de ese plazo.`}</p>}

      {!payTop && stages}
      <div className="mt-6 grid gap-5 md:grid-cols-2">
        {payTop ? <>{comprobantes}{pago}</> : <>{pago}{comprobantes}</>}
      {payTop && <details className="mt-6 border-t border-ink/15 pt-4 md:col-span-2" data-testid="etapas-plegadas"><summary className="cursor-pointer text-base font-bold">Etapas del pedido</summary>{stages}</details>}
      </div>

      <div className="mt-6" data-testid="bloque-articulos">
        <h3 className="text-base font-bold">Tus artículos</h3>
        <ul className="mt-2 divide-y divide-ink/10 text-sm">
          {view.items.map((i) => (
            <li key={i.lineId} className="py-2" data-testid="articulo">
              {i.additionId && !isStockCover(i.additionId) && <p className="text-xs font-semibold text-emerald">Agregado posterior · fecha en el historial</p>}
              <p><b>{i.quantity} × {i.title}</b></p>
              {(i.lost ?? 0) > 0 && <p className="text-sm font-semibold text-vermilion">Unidades perdidas: {i.lost}</p>}
              <p className="mt-0.5 text-xs text-ink/75">
                {i.fulfillment === "stock"
                  ? `Entregadas: ${i.delivered} de ${i.quantity}`
                  : <>Llegaron a Argentina: {i.arrived}{i.inTransit ? ` · En camino: ${i.inTransit}` : ""}{i.notShipped ? ` · Todavía no viajaron: ${i.notShipped}` : ""} · Entregadas: {i.delivered} de {i.quantity}</>}
              </p>
              {i.shipments.length > 0 && <p className="mt-0.5 text-xs text-ink/75">{i.shipments.map((s) => `${s.quantity} en «${s.label}» (${shipmentProgressLabel(s.status)})`).join(" · ")}</p>}
            </li>
          ))}
        </ul>
      </div>

      {(view.incidents.length > 0 || view.refunds.length > 0) && (
        <div className="mt-6 border-l-4 border-vermilion bg-vermilion/10 p-4 text-sm" data-testid="bloque-novedades">
          <h3 className="text-base font-bold">Novedades</h3>
          <ul className="mt-2 space-y-1">
            {view.incidents.map((i) => <li key={i.id}>{INCIDENT_KIND_LABEL[i.kind] ?? "Novedad"} ({day(i.openedAt)}): {i.publicText ?? "Estamos revisándolo."} <b>{i.status === "resuelto" ? "Resuelto." : "En curso."}</b></li>)}
            {view.refunds.map((r) => <li key={r.id}>{REFUND_STATUS_LABEL[r.status] ?? r.status}: {formatARS(r.amountMinor)}{r.refundedAt ? ` (${day(r.refundedAt)})` : ""}.</li>)}
          </ul>
        </div>
      )}

      <div className="mt-6" data-testid="bloque-historial">
        <h3 className="text-base font-bold">Historial</h3>
        <ol className="mt-2 space-y-1.5 text-sm">
          {[...view.timeline].reverse().map((t, i) => <li key={i}><span className="text-xs font-semibold text-ink/75">{day(t.at)}</span> · {t.text}</li>)}
        </ol>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {wa ? <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center bg-emerald px-5 font-bold text-paper hover:bg-ink" data-testid="consultar-whatsapp">Consultar por WhatsApp</a> : <span className="text-sm text-ink/70" data-testid="whatsapp-demo">Modo demostración: todavía no hay un número de WhatsApp configurado.</span>}
        <span className="text-sm">Tu referencia: <b className="font-mono" data-testid="referencia-pedido">{view.reference}</b></span>
      </div>
    </section>
  );
}
