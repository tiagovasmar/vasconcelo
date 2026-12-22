import Link from "next/link";
import { WalletRefresh } from "@/components/wallet-refresh";
import { ConsultaActions } from "@/components/consulta-actions";
import { getWhatsappNumber } from "@/features/inquiries/config";
import { streetAddress } from "@/features/inquiries/envio";
import { describeDelivery } from "@/features/inquiries/message";
import { launchFor, type InquiryView } from "@/features/inquiries/service";
import { languageLabel } from "@/content/labels";
import { formatARS } from "@/lib/format";
import { formatRate, formatUSD } from "@/features/fx/convert";
import { encargo } from "@/content/politicas";
import type { StockTransferPhase } from "@/features/pedidos/service";

const fmt = (ms: number) =>
  new Intl.DateTimeFormat("es-AR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date(ms));

/** Detalle de una consulta (invitado o cuenta). Siempre «consulta preparada»: nunca una compra ni un pago. */
export async function ConsultaDetail({ inquiry, autoOpen, links, tracking, payFirst = null, walletReturn, paidWithWallet = false }: { /** Hay un pago de Mercado Pago confirmado. */ paidWithWallet?: boolean; /** Vuelta desde Mercado Pago: nunca prueba el pago, solo cambia las indicaciones. */ walletReturn?: "regreso" | "fallo"; inquiry: InquiryView; autoOpen: boolean; links: Array<{ href: string; label: string }>; tracking?: React.ReactNode; /** Compra de stock por transferencia: el pago y el comprobante van arriba, con el encabezado de la etapa del pago. */ payFirst?: StockTransferPhase | null }) {
  const number = await getWhatsappNumber();
  const launch = launchFor(inquiry, number);
  const summary = launch.mode === "summary";
  const hasEncargo = inquiry.lines.some((l) => l.fulfillment === "encargo");
  const hasStock = inquiry.lines.some((l) => l.fulfillment === "stock");

  return (
    <div className="paper-texture">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
        {payFirst ? <StorePurchaseHeader inquiry={inquiry} phase={payFirst} paidWithWallet={paidWithWallet} walletReturn={walletReturn} tracking={tracking} whatsapp={<ConsultaActions waUrl={launch.url} text={launch.text} fullText={inquiry.message} summaryMode={summary} autoOpen={false} />} /> : <>
        <p className="eyebrow text-vermilion">Consulta preparada · {inquiry.reference}</p>
        <h1 className="display mt-3 text-[clamp(2.4rem,7vw,4.6rem)] normal-case leading-[.95]">Tu pedido está listo para enviar.</h1>
        <p className="mt-4 max-w-2xl text-lg">
          <b>Todavía no enviaste nada.</b> Abrir WhatsApp no confirma pago, reserva ni venta: la disponibilidad y el importe final se acuerdan en el chat con la tienda.
        </p>

        {!number && (
          <div role="note" className="mt-6 border-l-4 border-vermilion bg-vermilion/10 p-4 text-sm" data-testid="modo-demo">
            <b>Modo demostración.</b> Todavía no hay un número de WhatsApp configurado, así que no se abre ningún chat. Podés revisar la vista previa y copiar el mensaje.
          </div>
        )}
        {summary && (
          <div role="note" className="mt-6 border-l-4 border-emerald bg-emerald/10 p-4 text-sm" data-testid="modo-resumen">
            <b>Es un pedido grande.</b> {number ? "Se abre el chat con un resumen y tu referencia; " : "Para evitar enlaces demasiado largos, el chat se abriría con un resumen y tu referencia; "}
            copiá el detalle completo y pegalo a continuación. No se omite ningún producto ni precio.
          </div>
        )}

        <div className="mt-6">
          <ConsultaActions waUrl={launch.url} text={launch.text} fullText={inquiry.message} summaryMode={summary} autoOpen={autoOpen && Boolean(launch.url)} />
        </div>

        </>}

        {!payFirst && <section aria-labelledby="mensaje-title" className="mt-8 border border-ink/25 bg-white/70 p-5">
          <h2 id="mensaje-title" className="display text-2xl normal-case">{summary ? "Detalle completo del pedido" : "Mensaje preparado"}</h2>
          <pre className="mt-3 whitespace-pre-wrap break-words border border-ink/15 bg-paper-2 p-3 font-mono text-xs leading-relaxed sm:text-sm" data-testid="mensaje">{inquiry.message}</pre>
          {summary && (
            <>
              <h3 className="mt-4 text-sm font-bold">Resumen que se abre en el chat</h3>
              <pre className="mt-2 whitespace-pre-wrap border border-ink/15 bg-paper-2 p-3 font-mono text-xs" data-testid="mensaje-resumen">{launch.text}</pre>
            </>
          )}
        </section>}

        <section aria-labelledby="detalle-title" className="mt-6 border border-ink/25 bg-white/70 p-5">
          <h2 id="detalle-title" className="display text-2xl normal-case">{payFirst ? "Resumen de tu compra" : "Resumen guardado"}</h2>
          {inquiry.hasAdditions && <p className="mt-2 text-sm">Esta es la cotización inicial. Los productos agregados después y el total actualizado figuran en el seguimiento del pedido.</p>}
          <ul className="mt-3 divide-y divide-ink/10 text-sm">
            {inquiry.lines.map((l) => (
              <li key={l.productId} className="flex justify-between gap-4 py-2">
                <span>{l.quantity} × {l.title}{l.packSize && !/pack de/i.test(l.title) ? ` (pack de ${l.packSize})` : ""} <span className="text-ink/60">{l.language === "na" ? "" : `[${languageLabel[l.language]}] · `}SKU {l.sku}</span>
                  {l.comboDiscountMinor > 0 && <span className="block text-xs font-semibold text-emerald">Combo caja + sobres: 10% OFF en {l.comboUnits} {l.comboUnits === 1 ? "sobre" : "sobres"} (−{formatARS(l.comboDiscountMinor)})</span>}
                  {l.transferDiscountMinor > 0 && <span className="block text-xs font-semibold text-emerald">Transferencia: −{formatARS(l.transferDiscountMinor)}</span>}
                </span>
                <span className="shrink-0 font-semibold">{l.lineSubtotalMinor === null ? "Por encargo · sin cotizar" : formatARS(l.lineSubtotalMinor)}{l.unitPriceUsdMinor ? <span className="block text-xs font-normal text-ink/60">{formatUSD(l.unitPriceUsdMinor)} c/u</span> : null}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-1 border-t border-ink/15 pt-3 text-sm">
            {hasStock && <div className="flex justify-between"><dt>Subtotal de productos{hasEncargo ? " (sin los por encargo)" : ""}</dt><dd className="font-extrabold">{formatARS(inquiry.subtotalMinor)}</dd></div>}
            {inquiry.comboDiscountMinor > 0 && <div className="flex justify-between"><dt>Descuento combo caja + sobres</dt><dd className="font-semibold" data-testid="detalle-descuento-combo">−{formatARS(inquiry.comboDiscountMinor)}</dd></div>}
            {inquiry.discountMinor > 0 && <div className="flex justify-between"><dt>Descuento por transferencia</dt><dd className="font-semibold">−{formatARS(inquiry.discountMinor)}</dd></div>}
            {(inquiry.promotionDiscountMinor ?? 0) > 0 && <div className="flex justify-between"><dt>Cupones y promociones{inquiry.promotions?.length ? ` (${inquiry.promotions.map((p) => p.code || p.name).join(", ")})` : ""}</dt><dd>−{formatARS(inquiry.promotionDiscountMinor!)}</dd></div>}
            {(inquiry.discountMinor > 0 || inquiry.comboDiscountMinor > 0 || (inquiry.promotionDiscountMinor ?? 0) > 0) && <div className="flex justify-between"><dt>Productos con descuento</dt><dd className="font-extrabold">{formatARS(inquiry.subtotalMinor - inquiry.discountMinor - inquiry.comboDiscountMinor - (inquiry.promotionDiscountMinor ?? 0))}</dd></div>}
            <div className="flex justify-between"><dt>Envío</dt><dd className="font-semibold" data-testid="detalle-envio">{inquiry.delivery.method === "retiro" ? "No aplica: retiro" : inquiry.shippingMinor ? formatARS(inquiry.shippingMinor) : "A coordinar"}</dd></div>
            {inquiry.shippingMinor > 0 && <div className="flex justify-between"><dt>Total con envío</dt><dd className="font-extrabold" data-testid="detalle-total">{formatARS(inquiry.subtotalMinor - inquiry.discountMinor - inquiry.comboDiscountMinor - (inquiry.promotionDiscountMinor ?? 0) + inquiry.shippingMinor)}</dd></div>}
            <div className="flex justify-between gap-4"><dt>Entrega</dt><dd className="text-right">{describeDelivery(inquiry.delivery)}{streetAddress(inquiry.delivery) && <span className="block">{streetAddress(inquiry.delivery)}</span>}</dd></div>
            <div className="flex justify-between"><dt>Preferencia de pago</dt><dd>{inquiry.paymentLabel}</dd></div>
            <div className="flex justify-between"><dt>Preparada el</dt><dd>{fmt(inquiry.createdAt)}</dd></div>
          </dl>
          {hasEncargo && <p className="mt-3 border-l-4 border-emerald bg-emerald/10 p-3 text-sm" data-testid="nota-encargo"><b>Por encargo:</b> sin precio ni cotización todavía. Si se confirman la disponibilidad y la cotización, la seña es del {encargo.senaPercent}% de lo cotizado y el saldo del {100 - encargo.senaPercent}%; pago y entrega se coordinan con la tienda. Consultar no reserva mercadería.</p>}
          {inquiry.fx && <p className="mt-3 text-xs text-ink/70" data-testid="fx-snapshot">Cotización usada: {inquiry.fx.mode === "manual" ? "valor fijado por la tienda" : "dólar blue (venta)"} {formatRate(inquiry.fx.rate10k)} por dólar, redondeado a múltiplos de $100. Queda guardada con esta consulta: si el dólar cambia, esta consulta no se modifica.</p>}
          <p className="mt-3 text-xs text-ink/60">{payFirst ? inquiry.shippingMinor ? "Los precios son los vigentes al finalizar la compra. El envío ya está incluido: pagás la mitad y la otra mitad la pone la tienda." : inquiry.delivery.method === "retiro" ? "Los precios son los vigentes al finalizar la compra." : "Los precios son los vigentes al finalizar la compra. El envío no está incluido: se coordina aparte." : "Los precios son los vigentes al preparar la consulta. Estado: consulta preparada (no implica envío, pago ni reserva)."}</p>
        </section>

        {!payFirst && tracking}

        <div className="mt-8 flex flex-wrap gap-4 text-sm font-semibold">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="underline hover:text-emerald">{l.label}</Link>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Una sola acción destacada por estado del pago: ver los datos para transferir (falta), ver el seguimiento (comprobante en revisión o pago
 * confirmado). En «falta» se ofrece además, como enlace secundario, ir directo a subir el comprobante para quien ya transfirió.
 */
function PrimaryAction({ phase, walletReturn }: { phase: StockTransferPhase; walletReturn?: "regreso" | "fallo" }) {
  const back = phase === "falta" && walletReturn === "regreso";
  const main = back ? { href: "?mp=regreso", label: "Actualizar estado", hint: "Consultamos el pago en Mercado Pago." }
    : phase === "falta" ? { href: "#datos-transferencia", label: "Ver datos para transferir", hint: "Total, alias y CVU de la tienda." }
    : phase === "revision" ? { href: "#seguimiento", label: "Ver el seguimiento", hint: "Tu comprobante está en revisión: no hace falta subir otro." }
    : { href: "#seguimiento", label: "Ver el seguimiento", hint: "Las etapas de tu pedido y la entrega." };
  return (
    <div className="mt-5 flex flex-col gap-2 border-2 border-emerald bg-emerald/10 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="accion-principal">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[.12em] text-emerald">Próximo paso</p>
        <p className="text-sm text-ink/80">{main.hint}</p>
      </div>
      <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
        <a href={main.href} className="inline-flex min-h-12 items-center justify-center bg-emerald px-6 text-base font-bold text-paper hover:bg-ink" data-testid={`accion-${phase}`}>{main.label}{back ? "" : " ↓"}</a>
        {phase === "falta" && <a href="#subir-comprobante" className="text-center text-sm font-semibold underline hover:text-emerald" data-testid="ir-subir-comprobante">{back ? "¿No se confirma? Subir comprobante" : walletReturn === "fallo" ? "Ya pagué: subir comprobante" : "Ya transferí: subir comprobante"}</a>}
      </div>
    </div>
  );
}

/** Encabezado tipo tienda para una compra de stock propio por transferencia: gracias, pasos del pago, seguimiento (total, alias y comprobante) y WhatsApp solo para dudas. */
function StorePurchaseHeader({ inquiry, phase, paidWithWallet, walletReturn, tracking, whatsapp }: { paidWithWallet: boolean; walletReturn?: "regreso" | "fallo"; inquiry: InquiryView; phase: StockTransferPhase; tracking?: React.ReactNode; whatsapp: React.ReactNode }) {
  const first = (inquiry.contactName ?? "").trim().split(/\s+/)[0];
  const done = phase === "falta" ? 0 : phase === "revision" || paidWithWallet ? 2 : 3;
  const back = phase === "falta" ? walletReturn : undefined;
  const steps = back === "regreso" || paidWithWallet ? ["Pagá con Mercado Pago", "Se confirma la acreditación", "Preparamos tu pedido"] : [back === "fallo" ? "Pagá el total" : "Transferí el total", "Subí el comprobante", "Confirmamos el pago y preparamos tu pedido"];
  return (
    <>
      <p className="eyebrow text-emerald">Compra registrada · <span className="font-mono">{inquiry.reference}</span></p>
      <h1 className="display mt-3 text-[clamp(2.2rem,6.5vw,4.2rem)] normal-case leading-[.95]" data-testid={`pago-${phase}`}>
        {back === "regreso" ? "Estamos verificando tu pago." : back === "fallo" ? "Tu pago quedó pendiente." : phase === "falta" ? <>¡Gracias{first ? `, ${first}` : ""}! Falta tu transferencia.</> : phase === "revision" ? "Estamos revisando tu pago." : "Tu pago está confirmado."}
      </h1>
      <p className="mt-4 max-w-2xl text-lg">
        {back === "regreso"
          ? <><WalletRefresh />Tu pedido quedó registrado. <b>Si ya pagaste, no vuelvas a pagar:</b> el pago se confirma solo cuando Mercado Pago lo acredita.</>
          : back === "fallo"
          ? <>Tu pedido quedó registrado, pero no pudimos confirmar el paso por Mercado Pago. <b>Revisá tu actividad: si no se hizo el pago, podés transferir el total.</b> Si ya pagaste, subí el comprobante.</>
          : phase === "falta"
          ? <>Tu compra quedó registrada. <b>Transferí el importe indicado y subí el comprobante acá abajo</b>, ahora o más tarde. El pago queda confirmado cuando verificamos el ingreso.</>
          : phase === "revision"
          ? <><b>Recibimos tu comprobante.</b> Estamos verificando el ingreso. Podés consultar el estado en el seguimiento.</>
          : <><b>Confirmamos tu pago.</b> Seguí las etapas de tu pedido acá abajo; la entrega se coordina por WhatsApp.</>}
      </p>
      <ol className="mt-6 grid gap-2 sm:grid-cols-3" aria-label="Pasos del pago" data-testid="pasos-pago">
        {steps.map((label, idx) => {
          const ok = idx < done;
          const current = idx === done;
          return (
            <li key={label} className={`flex items-center gap-3 border p-3 text-sm ${ok ? "border-emerald bg-emerald/10" : current ? "border-ink bg-gold/30 font-semibold" : "border-ink/20 bg-white/60 text-ink/70"}`} aria-current={current ? "step" : undefined}>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${ok ? "bg-emerald text-paper" : current ? "bg-ink text-paper" : "border border-ink/30"}`} aria-hidden="true">{ok ? "✓" : idx + 1}</span>
              <span>{label}{ok ? <span className="sr-only"> (listo)</span> : null}</span>
            </li>
          );
        })}
      </ol>
      <PrimaryAction phase={phase} walletReturn={walletReturn} />
      {tracking}
      <section aria-labelledby="dudas-title" className="mt-6 border border-ink/20 bg-white/60 p-4 sm:p-5" data-testid="dudas-whatsapp">
        <h2 id="dudas-title" className="text-base font-bold">¿Dudas con tu compra o la entrega?</h2>
        <p className="mt-1 text-sm text-ink/75">Escribinos por WhatsApp con tu referencia <b className="font-mono">{inquiry.reference}</b>. No hace falta para que registremos tu pago.</p>
        <div className="mt-3">{whatsapp}</div>
      </section>
    </>
  );
}
