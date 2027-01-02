import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { formatRate, formatUSD } from "@/features/fx/convert";
import type { RequestQuote } from "@/features/pedidos/wholesale-line-prices";
import { formatARS } from "@/lib/format";

/**
 * Revisión de un pedido mayorista sin aprobar: recepción por WhatsApp, aprobación con el total acordado o rechazo.
 * La usan la ficha y la lista de pedidos, siempre con las mismas acciones del servidor.
 */
export function AdminWholesaleReview({ id, quote, rate, awaitingWhatsapp, customerId }: {
  id: string; quote: RequestQuote; rate: number | null; awaitingWhatsapp: boolean; customerId: string | null;
}) {
  const endpoint = `/api/admin/pedidos/${id}`;
  const { productsUsd, quotedArs, usdQuoted } = quote;
  const pesosForm = (testId?: string) => <AdminForm endpoint={endpoint} compact fixed={{ action: "approve_wholesale_request" }} fields={[{
    name: "agreedMinor", label: "Total acordado de productos en pesos", type: "pesos", required: true,
    defaultValue: quotedArs > 0 ? String(Math.round(quotedArs / 100)) : "",
  }]} submit={testId ? "Aprobar solicitud" : "Aprobar en pesos"} ok="Solicitud aprobada." idempotent={false} testId={testId} />;
  const usdForm = (savedRate: number, testId?: string) => <AdminForm endpoint={endpoint} compact fixed={{ action: "approve_wholesale_request" }} fields={[{
    name: "agreedUsdMinor", label: "Total acordado de productos en USD", type: "usd", required: true,
    defaultValue: quote.approvalUsdMinor === null ? "" : String(quote.approvalUsdMinor / 100),
    help: `Se usa la cotización del pedido de ${formatRate(savedRate)} por USD${quotedArs > 0 ? ` (pedido ≈ ${formatARS(quotedArs)})` : ""}.`,
  }]} submit={testId ? "Aprobar solicitud" : "Aprobar en USD"} ok="Solicitud aprobada." idempotent={false} testId={testId} />;
  return <>
    {awaitingWhatsapp ? <div className="mt-3 space-y-3">
      <p className="text-sm text-ink/75">Buscá este número de pedido en WhatsApp y confirmá la recepción desde acá. Después lo podés aprobar.</p>
      <AdminButton endpoint={endpoint} body={{ action: "wholesale_whatsapp_received" }} label="Recibí el pedido por WhatsApp" ok="Recepción confirmada." confirmText="¿Recibiste por WhatsApp el mensaje con esta referencia?" />
    </div> : <>
      {customerId && <Link href={`/admin/clientes/${customerId}`} className="mt-2 inline-block text-sm font-semibold underline">Ver perfil del cliente</Link>}
      <p className="mt-2 text-sm text-ink/75">Confirmá el total de los productos. Al aprobar, queda con el resto de los pedidos mayoristas y se habilita la seña del 10%.</p>
      {usdQuoted && rate ? <>
        <p className="mt-3 rounded-md bg-paper-2 px-3 py-2 text-sm tabular-nums" data-testid="total-solicitud-usd">Total pedido: <b>{formatUSD(productsUsd)}</b>{quotedArs > 0 && <> · ≈ {formatARS(quotedArs)}</>}</p>
        <div className="mt-3">{usdForm(rate, "aprobar-solicitud")}</div>
        <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold underline">Aprobar con total en pesos</summary><div className="mt-2">{pesosForm()}</div></details>
      </> : <>
        <div className="mt-3">{pesosForm("aprobar-solicitud")}</div>
        {rate && <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold underline">Aprobar con total en USD</summary><div className="mt-2">{usdForm(rate)}</div></details>}
      </>}
    </>}
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-semibold text-vermilion underline">Rechazar solicitud</summary>
      <div className="mt-2"><AdminForm endpoint={endpoint} compact fixed={{ action: "reject_wholesale_request" }} fields={[
        { name: "reason", label: "Motivo interno", required: true, maxLength: 300 },
        { name: "publicText", label: "Mensaje para el cliente", optional: true, maxLength: 300 },
      ]} submit="Confirmar rechazo" ok="Solicitud rechazada." confirmText="¿Rechazar definitivamente esta solicitud?" testId="rechazar-solicitud" /></div>
    </details>
  </>;
}
