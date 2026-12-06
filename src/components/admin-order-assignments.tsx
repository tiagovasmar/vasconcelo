import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin-form";
import type { orderAssignmentView } from "@/features/importaciones/order-assignments";
import { SHIPMENT_LABEL, type ShipmentStatus } from "@/features/pedidos/etapas";
import { MIAMI_LABEL } from "@/features/importaciones/tracking";
import { formatARS } from "@/lib/format";

type View = NonNullable<Awaited<ReturnType<typeof orderAssignmentView>>>;
type Progress = { lineId: number; title: string; quantity: number; inTransit: number; arrived: number; notShipped: number; delivered: number };
const money = (minor: number | null) => minor === null ? "Pendiente" : formatARS(minor);
type Allocation = View["lines"][number]["allocations"][number];
/** Con unidades sin despachar el envío del renglón queda «Pendiente», pero se muestra lo ya repartido por las que viajaron. */
function soFar(a: Allocation, field: "freightMinor" | "customsMinor") {
  const known = a.travel.filter((t) => t[field] !== null);
  if (!known.length) return null;
  const units = known.reduce((n, t) => n + t.quantity, 0);
  return <span className="block text-xs text-ink/70">{formatARS(known.reduce((n, t) => n + t[field]!, 0))} por {units} u. que viajaron</span>;
}
function totalSoFar(rows: Allocation[], field: "freightMinor" | "customsMinor") {
  const known = rows.flatMap((r) => r.travel).filter((t) => t[field] !== null);
  if (!known.length) return null;
  return <span className="block text-xs font-normal text-ink/70">{formatARS(known.reduce((n, t) => n + t[field]!, 0))} por {known.reduce((n, t) => n + t.quantity, 0)} u. que viajaron</span>;
}
const CATEGORY_LABEL: Record<string, string> = { mercaderia: "Producto", envio: "Envío", aduana: "Aduana" };

/** Estado logístico del pedido según las unidades: «En camino parcial» cuando viajó solo una parte. */
export function travelState(progress: Progress[]) {
  const sum = (f: (p: Progress) => number) => progress.reduce((n, p) => n + f(p), 0);
  const traveling = sum((p) => p.inTransit);
  const arrived = sum((p) => p.arrived);
  const notShipped = sum((p) => p.notShipped);
  if (!traveling && !arrived) return null;
  if (traveling && (notShipped || arrived)) return { label: "En camino parcial", traveling, arrived, notShipped };
  if (traveling) return { label: "En camino", traveling, arrived, notShipped };
  if (notShipped) return { label: "Llegó una parte", traveling, arrived, notShipped };
  return null;
}

/**
 * Compras asignadas al pedido: desde acá se elige la compra, el renglón y cuántas unidades le corresponden a esta línea (también parciales y de varias compras).
 * Muestra la referencia de la compra, la cantidad y el costo real por unidad asignada, con el envío y los impuestos del despacho por las unidades que viajaron.
 */
export function AdminOrderAssignments({ id, view, progress, conflicts, replaced, manualCategories, chargedShippingMinor }: {
  id: string; view: View; progress: Progress[]; conflicts: string[]; replaced: string[]; manualCategories: string[]; chargedShippingMinor: number | null;
}) {
  const ep = `/api/admin/pedidos/${id}`;
  const { costs } = view;
  const travel = travelState(progress);
  const hasManualProduct = manualCategories.includes("mercaderia") && !replaced.includes("mercaderia");
  return (
    <section className="mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5" id="compras-asignadas" aria-labelledby="compras-asignadas-titulo" data-testid="compras-asignadas">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="compras-asignadas-titulo" className="text-base font-semibold">Compras asignadas y costo de mercadería</h2>
        <Link href={`/admin/compras?vista=lista&pedido=${encodeURIComponent(id)}`} className="text-sm font-semibold underline">Armar lista de compra con este pedido</Link>
      </div>
      {travel && <p className="mt-2 rounded-lg bg-gold/20 p-2.5 text-sm" data-testid="estado-viaje"><b>{travel.label}</b>
        {travel.traveling > 0 && ` · ${travel.traveling} u. en camino`}{travel.arrived > 0 && ` · ${travel.arrived} u. llegaron`}{travel.notShipped > 0 && ` · quedan ${travel.notShipped} u. sin despachar`}
        {travel.notShipped > 0 && <span className="block text-xs">Pendiente: {progress.filter((p) => p.notShipped > 0).map((p) => `${p.notShipped} × ${p.title}`).join(", ")}</span>}
      </p>}
      <dl className="mt-3 grid gap-2 rounded-lg bg-paper-2 p-3 text-sm sm:grid-cols-4" data-testid="costo-compras">
        <div><dt className="text-xs text-ink/75">Unidades asignadas</dt><dd className="font-bold tabular-nums">{costs.units} / {costs.orderUnits}</dd></div>
        <div><dt className="text-xs text-ink/75">Mercadería (costo real)</dt><dd className="font-bold">{money(costs.merchMinor)}</dd></div>
        <div><dt className="text-xs text-ink/75">Envío internacional (parte)</dt><dd className="font-bold">{money(costs.freightMinor)}{costs.freightMinor === null && totalSoFar(costs.rows, "freightMinor")}</dd></div>
        <div><dt className="text-xs text-ink/75">Impuestos (parte)</dt><dd className="font-bold">{money(costs.customsMinor)}{costs.customsMinor === null && totalSoFar(costs.rows, "customsMinor")}</dd></div>
      </dl>
      <p className="mt-1 text-xs text-ink/70">Costo interno de la tienda. {chargedShippingMinor !== null ? `Lo que se le cobra al cliente por el envío es aparte: ${formatARS(chargedShippingMinor)}.` : "Lo que se le cobra al cliente se registra aparte en el importe acordado."}
        {costs.units < costs.orderUnits && ` Faltan asignar ${costs.orderUnits - costs.units} u.: hasta entonces el costo del pedido queda pendiente.`}</p>
      {conflicts.map((category) => <div key={category} className="mt-3 rounded-lg border border-vermilion/40 bg-vermilion/5 p-3 text-sm" data-testid={`conflicto-${category}`}>
        <p><b>Hay un costo manual de {CATEGORY_LABEL[category]} y también el costo real de las compras.</b> No se suman: hoy el margen usa el manual. Si el de las compras es el correcto, reconcilialo. El costo manual sigue en el historial y en Contabilidad.</p>
        <div className="mt-2"><AdminButton endpoint={ep} body={{ action: "reconcile_costs", categories: [category] }} label={`Usar el costo de las compras para ${CATEGORY_LABEL[category]}`}
          confirmText={`El margen dejará de sumar el costo manual de ${CATEGORY_LABEL[category]} y usará el de las compras asignadas. ¿Reconciliar?`} ok="Costo reconciliado." /></div>
      </div>)}
      {replaced.length > 0 && <p className="mt-2 text-xs text-ink/75">Reconciliado: {replaced.map((c) => CATEGORY_LABEL[c]).join(", ")} usan el costo de las compras; los costos manuales quedan solo como registro.</p>}

      <div className="mt-4 space-y-4">
        {view.lines.map((line) => {
          const room = line.quantity - line.covered;
          return <article key={line.lineId} className="rounded-lg border border-ink/15 p-3" data-testid="linea-asignacion">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold">{line.title} <span className="font-mono text-xs font-normal text-ink/70">{line.sku}</span></h3>
              <span className="text-sm">Pidió {line.quantity} · asignadas {line.covered}{room > 0 ? ` · faltan ${room}` : " · completa"}</span>
            </div>
            {line.manualCost !== null && <p className="mt-1 text-xs text-vermilion">Esta línea tiene un costo manual aplicado ({formatARS(line.manualCost)} por unidad): se conserva y no se suma al de las compras.</p>}
            {line.allocations.length > 0 && <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[760px] text-sm [&_td]:px-1.5 [&_th]:px-1.5">
              <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">Compra</th><th className="text-right">Cant.</th><th className="text-right">Mercadería</th><th className="text-right">Envío</th><th className="text-right">Impuestos</th><th className="pl-3">Viaje</th><th /></tr></thead>
              <tbody className="divide-y divide-ink/10">{line.allocations.map((a) => <tr key={a.allocationId} className="align-top" data-testid="asignacion">
                <td className="py-1.5"><Link href={`/admin/compras/${a.purchaseId}`} className="font-semibold underline">{a.purchaseLabel}</Link><span className="block font-mono text-xs text-ink/70">{a.purchaseId}</span></td>
                <td className="text-right tabular-nums">{a.quantity}</td>
                <td className="text-right tabular-nums">{money(a.merchMinor)}{a.merchMinor !== null && <span className="block text-xs text-ink/70">{formatARS(Math.round(a.merchMinor / a.quantity))} c/u</span>}</td>
                <td className="text-right tabular-nums">{money(a.freightMinor)}{a.freightMinor === null && soFar(a, "freightMinor")}</td>
                <td className="text-right tabular-nums">{money(a.customsMinor)}{a.customsMinor === null && soFar(a, "customsMinor")}</td>
                <td className="pl-3 text-xs">{a.travel.map((t) => <span key={t.shipmentId} className="block"><Link href={`/admin/compras?vista=${t.miami ? "miami" : "despachos"}#${t.shipmentId}`} className="underline">{t.label}</Link> · {t.quantity} u. · {(t.miami ? MIAMI_LABEL[t.status] : SHIPMENT_LABEL[t.status as ShipmentStatus]) ?? t.status}</span>)}{a.unshipped > 0 && <span className="block">{a.unshipped} u. sin despachar</span>}</td>
                <td className="pl-2"><details><summary className="cursor-pointer text-xs underline">Quitar</summary>
                  <AdminForm endpoint={ep} compact fixed={{ action: "unassign_purchase", allocationId: a.allocationId }} fields={[{ name: "quantity", label: "Unidades a devolver a la compra", type: "int", required: true, defaultValue: String(a.quantity) }]}
                    submit="Quitar asignación" ok="Las unidades volvieron a la compra." confirmText="Las unidades vuelven a la compra como stock propio o sin destino. ¿Continuar?" />
                </details></td>
              </tr>)}</tbody>
            </table></div>}
            {line.suggestions.map((s) => <div key={s.id} className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-emerald/10 p-2.5 text-sm" data-testid="sugerencia">
              <span>Desde la lista de compra: <b>{s.quantity} u.</b> de <Link href={`/admin/compras/${s.purchaseId}`} className="underline">{s.purchaseLabel}</Link>. Revisala y confirmala.</span>
              {room > 0 && <AdminButton endpoint={ep} body={{ action: "assign_purchase", orderLineId: line.lineId, itemId: s.itemId, quantity: Math.min(s.quantity, room) }} label={`Confirmar ${Math.min(s.quantity, room)} u.`} ok="Asignación confirmada."
                confirmText={hasManualProduct ? "Este pedido tiene un costo manual de Producto. Se va a asignar la compra pero no se suman los dos: el margen sigue usando el manual hasta que reconcilies. ¿Asignar?" : undefined} />}
              <AdminButton endpoint={ep} body={{ action: "dismiss_suggestion", suggestionId: s.id }} label="Descartar sugerencia" ok="Sugerencia descartada." />
            </div>)}
            {room > 0 && (line.candidates.length > 0 ? <details className="mt-2" open={line.allocations.length === 0 && line.suggestions.length === 0 || undefined}>
              <summary className="cursor-pointer text-sm font-semibold">Asignar unidades de una compra</summary>
              <AdminForm endpoint={ep} compact fixed={{ action: "assign_purchase", orderLineId: line.lineId }} fields={[
                { name: "itemId", label: "Compra y renglón", type: "select", required: true, options: line.candidates.map((c) => ({ value: String(c.itemId), label: `${c.label} · ${c.free} libres de ${c.quantity}` })) },
                { name: "quantity", label: `Unidades para este cliente (faltan ${room})`, type: "int", required: true, defaultValue: String(Math.min(room, line.candidates[0].free)) },
              ]} submit="Asignar" ok="Unidades asignadas."
                confirmText={hasManualProduct ? "Este pedido tiene un costo manual de Producto. Se va a asignar la compra pero no se suman los dos: el margen sigue usando el manual hasta que reconcilies. ¿Asignar?" : undefined} />
            </details> : <p className="mt-2 text-xs text-ink/75">No hay compras con unidades libres de este producto. <Link href={`/admin/compras?vista=lista&pedido=${encodeURIComponent(id)}`} className="underline">Armá la lista de compra</Link>.</p>)}
          </article>;
        })}
      </div>
      <p className="mt-3 text-xs text-ink/70">Cálculo: mercadería = precio de compra × cotización de esa compra + su parte de los gastos de la compra, por cada unidad asignada. Envío e impuestos = la parte de cada despacho según las unidades que efectivamente viajaron (si falta el importe, figura Pendiente). Los costos manuales anteriores siguen consultables en «Costos y resultado del pedido».</p>
    </section>
  );
}
