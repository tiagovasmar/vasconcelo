import type { ReactNode } from "react";
import { AdminTabs, type AdminTab } from "@/components/admin-tabs";
import { CarrierUpdate } from "@/components/carrier-update";
import { trackingUrl } from "@/lib/tracking-url";

export const dispatchBox = "mt-4 rounded-xl border border-ink/15 bg-white p-4 sm:p-5";
const carrierOn = () => !!process.env.SHIPPO_API_TOKEN && process.env.SHIPPO_TRACKING_ENABLED === "true";

/**
 * Tarjeta de un despacho (a Miami o a Argentina): estado, recorrido y UN próximo paso a la vista. Productos, costos y seguimiento quedan en «Ver detalle».
 * `done` = cuántos pasos del recorrido ya se cumplieron.
 */
export function DispatchCard({ id, title, status, summary, steps, done, tracking, costPending, action, tabs, testId }: {
  id: string; title: string; status: string; summary: ReactNode; steps: string[]; done: number; costPending: boolean; action?: ReactNode; tabs: AdminTab[]; testId: string;
  tracking: { carrier: string | null; number: string | null; live: boolean };
}) {
  const url = trackingUrl(tracking.carrier, tracking.number);
  return <section id={id} className={`${dispatchBox} scroll-mt-4`} data-testid={testId}>
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
      <h3 className="min-w-0 break-words text-lg font-semibold">{title}</h3>
      <span className="rounded-full bg-gold/30 px-3 py-1 text-sm font-semibold ring-1 ring-gold" data-testid="envio-estado">{status}</span>
    </div>
    <p className="mt-1 text-sm text-ink/75">{summary}
      {tracking.number && <> · {tracking.carrier} {url
        ? <a href={url} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-emerald underline">{tracking.number} ↗</a>
        : <span className="break-all">{tracking.number}</span>}</>}</p>
    {tracking.number && tracking.live && carrierOn() && <CarrierUpdate key={`${tracking.carrier}${tracking.number}`} id={id} guide={tracking.number} fallback="" enabled />}
    <ol className="mt-3 grid grid-flow-col auto-cols-fr gap-1.5 text-xs" aria-label="Recorrido">
      {steps.map((step, i) => <li key={step} aria-current={i === done ? "step" : undefined}
        className={`border-t-4 pt-1 ${i < done ? "border-emerald text-ink/75" : i === done ? "border-gold font-semibold" : "border-ink/15 text-ink/65"}`}>{i < done && <span aria-label="hecho">✓ </span>}{step}</li>)}
    </ol>
    {action && <div className="mt-4 flex flex-wrap items-start gap-x-5 gap-y-1" data-testid="proximo-paso">{action}</div>}
    <details className="mt-3 border-t border-ink/10 pt-1" data-detalle>
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold underline underline-offset-4">Ver detalle
        {costPending && <span className="rounded-full bg-gold/40 px-2 py-0.5 text-xs no-underline">Faltan costos</span>}</summary>
      <AdminTabs label={`Detalle de ${title}`} tabs={tabs} />
    </details>
  </section>;
}

/** Desplegable chico para una acción alternativa (otra fecha, faltantes, etapa en origen). */
export function DispatchOption({ label, primary = false, children, testId }: { label: string; primary?: boolean; children: ReactNode; testId?: string }) {
  return <details className={primary ? "w-full rounded-lg open:bg-emerald/10 open:p-3" : "text-sm open:w-full"} data-testid={testId}>
    <summary className={primary ? "inline-flex min-h-11 cursor-pointer list-none items-center rounded-lg bg-emerald px-5 text-sm font-semibold text-paper [&::-webkit-details-marker]:hidden" : "min-h-11 cursor-pointer content-center font-semibold underline underline-offset-4"}>{label}</summary>
    <div className="mt-3">{children}</div>
  </details>;
}

/** «+ Nuevo despacho»: cerrado para que la página empiece por lo que está en curso. */
export function NewDispatch({ id = "crear-despacho-compras", label, open, children }: { id?: string; label: string; open: boolean; children: ReactNode }) {
  return <details id={id} open={open || undefined} className="mt-5 scroll-mt-4 rounded-xl border border-ink/15 bg-white">
    <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 font-semibold text-emerald [&::-webkit-details-marker]:hidden sm:px-5"><span aria-hidden className="mr-2 text-xl leading-none">+</span>{label}</summary>
    <div className="border-t border-ink/10 p-4 sm:p-5">{children}</div>
  </details>;
}
