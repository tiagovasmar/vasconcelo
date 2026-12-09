import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import type { DispatchLink } from "@/features/importaciones/order-dispatches";

const date = (ms: number) => new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "short" }).format(ms);
const tone = (d: DispatchLink) => d.status === "recibido_argentina" || (d.leg === "miami" && d.status === "recibido_origen") ? "bg-emerald/15 text-emerald"
  : d.status === "preparando" ? "bg-paper-2 text-ink/80" : "bg-gold/40 text-ink";

function Tracking({ d, compact }: { d: DispatchLink; compact: boolean }) {
  if (!d.trackingNumber) return <span className="text-ink/70">Sin número de seguimiento</span>;
  return <span className="inline-flex flex-wrap items-center gap-x-1">
    <span>Tracking <span className="break-all font-mono">{d.trackingNumber}</span></span>
    <CopyButton text={d.trackingNumber} label="Copiar" className={compact ? "min-h-8 px-1.5 text-xs underline" : "min-h-9 px-2 text-xs underline"} testId="copiar-tracking" />
    {d.trackingUrl && <a href={d.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline">Seguir envío ↗</a>}
  </span>;
}

function Card({ d, compact, showLines }: { d: DispatchLink; compact: boolean; showLines: boolean }) {
  return <li className={compact ? "py-1" : "rounded-lg border border-ink/15 p-3"} data-testid="despacho-vinculado" data-tramo={d.leg}>
    <p className="font-semibold">{d.origin} → {d.destination}
      <span className={`ml-1.5 inline-block rounded-full px-1.5 py-0.5 text-[0.7rem] font-semibold ${tone(d)}`}>{d.statusLabel}</span></p>
    <p className="text-ink/80">{d.carrier ?? "Empresa sin cargar"} · {d.units} {d.units === 1 ? "unidad" : "unidades"} · {d.sentAt ? date(d.sentAt) : "sin salir todavía"}
      {!compact && <> · <Link href={`/admin/compras?vista=${d.leg === "miami" ? "miami" : "despachos"}#${d.shipmentId}`} className="underline">{d.label}</Link></>}</p>
    <p className="text-ink/80"><Tracking d={d} compact={compact} /></p>
    {showLines && <ul className="mt-1 list-disc pl-5 text-ink/80">{d.lines.map((l) => <li key={l.lineId}>{l.quantity} × {l.title}</li>)}</ul>}
  </li>;
}

/**
 * Despachos de importación donde viajan unidades de este pedido (información interna). En la lista se ven los dos primeros y el resto en un desplegable;
 * en el pedido, todos con el detalle de qué productos y cantidades viajan en cada uno. Empresa, número y estado se leen del despacho en cada visita.
 */
export function AdminDispatchLinks({ links, compact = false }: { links: DispatchLink[]; compact?: boolean }) {
  if (!links.length) return compact ? <span className="text-xs text-ink/70">Sin despachos vinculados</span> : <p className="mt-2 text-sm text-ink/75">Todavía no hay unidades de este pedido en un despacho. Aparecen solas cuando sumás a un despacho las compras asignadas al pedido.</p>;
  const first = compact ? links.slice(0, 2) : links;
  const rest = compact ? links.slice(2) : [];
  return <div className={compact ? "text-xs" : "mt-3 text-sm"} data-testid="despachos-vinculados">
    <ul className={compact ? "divide-y divide-ink/10" : "grid gap-2"}>{first.map((d) => <Card key={d.shipmentId} d={d} compact={compact} showLines={!compact} />)}</ul>
    {rest.length > 0 && <details className="mt-1"><summary className="cursor-pointer font-semibold underline">+{rest.length} {rest.length === 1 ? "despacho más" : "despachos más"}</summary>
      <ul className="divide-y divide-ink/10">{rest.map((d) => <Card key={d.shipmentId} d={d} compact={compact} showLines={false} />)}</ul>
    </details>}
  </div>;
}
