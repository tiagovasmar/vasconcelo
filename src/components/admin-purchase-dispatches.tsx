import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { DispatchLinesBuilder } from "@/components/dispatch-lines-builder";
import { ComprasNav } from "@/components/admin-shopping-list";
import { DispatchReceiveForm } from "@/components/dispatch-receive-form";
import { WholesaleDispatchForm } from "@/components/wholesale-dispatch-form";
import { catalog } from "@/content/catalog";
import { dispatchablePurchases } from "@/features/importaciones/dispatch-lines";
import { getDb } from "@/db/client";
import { when } from "@/features/consultas/ui";
import { expenseShares, itemBaseCostMinor, listPurchases } from "@/features/costos/service";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { listShipments, shippableLines, shipmentPurchaseContents } from "@/features/pedidos/envios";
import { shipmentSplits, summarizeSplit, type ShipmentSplit } from "@/features/importaciones/order-assignments";
import { SHIPMENT_LABEL, SHIPMENT_STATUSES, shipmentRank, type ShipmentStatus } from "@/features/pedidos/etapas";

const card = "mt-6 rounded-xl border border-ink/15 bg-white p-4 sm:p-5";
const dateOf = (s: Awaited<ReturnType<typeof listShipments>>[number], st: ShipmentStatus) => ({ preparando: s.createdAt, enviado_proveedor: s.sentAt, recibido_origen: s.originReceivedAt, en_transito: s.transitAt, recibido_argentina: s.arrivedAt })[st];
const dateInput = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
const detailBox = "mt-3 rounded-lg border border-ink/15 p-3 text-sm";
const amount = (minor: number | null) => minor === null ? "" : String(minor / 100).replace(".", ",");
const DESTINATION: Record<string, string> = { reventa: "Stock libre", encargo: "Encargo de cliente", vendido: "Apartada o vendida a cliente", personal: "Uso personal" };

/** Envíos internacionales agrupados: llevan artículos de varios encargos o pedidos mayoristas. Avanzarlos refleja el viaje SOLO en los artículos (y cantidades) que viajaron en cada uno. */
export async function AdminPurchaseDispatches({ selectedPurchase, showCustomerDispatches }: { selectedPurchase?: string; showCustomerDispatches: boolean }) {
  const db = getDb();
  const [shipments, lines, purchases, records, contents, splits] = await Promise.all([
    listShipments(db), shippableLines(db), dispatchablePurchases(db), listPurchases(db), shipmentPurchaseContents(db), shipmentSplits(db),
  ]);
  const productById = new Map(catalog.products.map((product) => [product.id, product]));
  const costsByItem = new Map(records.flatMap((purchase) => {
    const base = purchase.items.map((item) => itemBaseCostMinor(purchase, item.unitPriceOriginalMinor, item.quantity));
    const expenses = purchase.expenses.map((expense) => expenseShares(purchase.items, base, expense));
    return purchase.items.map((item, index) => [item.id, {
      item, subtotal: base[index], expenses: purchase.expenses.map((expense, i) => ({ ...expense, share: expenses[i][index] })),
    }] as const);
  }));
  const EP = "/api/admin/envios";
  const rowsByShipment = Map.groupBy(contents, (row) => row.shipmentId);
  const pendingReception = (id: string) => (rowsByShipment.get(id) ?? []).some((row) => row.accepted + row.missing + row.damaged < row.quantity);
  const history = shipments.filter((s) => s.status === "recibido_argentina" && !pendingReception(s.id));
  const historyIds = new Set(history.map((s) => s.id));
  const active = shipments.filter((s) => !historyIds.has(s.id));

  function shipmentCard(s: (typeof shipments)[number]) {
    const prep = s.status === "preparando";
    const hasItems = s.items.length > 0 || s.importedUnits > 0;
    const rows = rowsByShipment.get(s.id) ?? [];
    const rowsByPurchase = Map.groupBy(rows, (row) => row.purchaseId);
    const totals = { purchase: 0, freight: 0, customs: 0 };
    for (const row of rows) {
      const detail = costsByItem.get(row.itemId);
      if (!detail) continue;
      const prorate = (minor: number) => minor * row.quantity / detail.item.quantity;
      totals.purchase += prorate(detail.subtotal);
      for (const expense of detail.expenses) {
        if (expense.kind === "envio") totals.freight += prorate(expense.share);
        else if (expense.kind === "impuestos") totals.customs += prorate(expense.share);
        else totals.purchase += prorate(expense.share);
      }
    }
    const freight = s.freightMinor ?? Math.round(totals.freight);
    const customs = s.customsMinor ?? Math.round(totals.customs);
    const totalCost = Math.round(totals.purchase) + freight + customs;
    const costsPending = (s.freightMinor === null && freight === 0) || (s.customsMinor === null && customs === 0);
    const intermediateOptions = (["enviado_proveedor", "recibido_origen"] as const)
      .filter((x) => shipmentRank(x) > shipmentRank(s.status)).map((x) => ({ value: x, label: SHIPMENT_LABEL[x] }));
    const arrived = s.status === "recibido_argentina";
    const nextStatus = s.status === "en_transito" ? "recibido_argentina" : "en_transito";
    const leaving = nextStatus === "en_transito";
    return (
      <section key={s.id} id={s.id} className={card} data-testid="envio">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold">{s.label}</h3>
          <span className="rounded-full bg-gold/30 px-3 py-1 text-sm font-semibold ring-1 ring-gold" data-testid="envio-estado">{SHIPMENT_LABEL[s.status as ShipmentStatus]}</span>
        </div>

        <p className="mt-1 text-sm text-ink/75">
          {s.purchases.length > 0 && <>{s.purchases.length} {s.purchases.length === 1 ? "compra" : "compras"} · </>}
          {s.importedUnits + s.items.reduce((qty, item) => qty + item.quantity, 0)} unidades
          {s.trackingNumber && <> · Seguimiento {s.trackingNumber}</>}
        </p>
        {pendingReception(s.id) && <div className="mt-4 rounded-lg bg-emerald/10 p-3">
          <AdminButton endpoint={EP} body={{ action: "receive_group", shipmentId: s.id }}
            label="Recibir despacho completo"
            ok="Recepción guardada."
            confirmText="¿Llegaron en buen estado todas las unidades pendientes de este despacho? Si hubo faltantes o daños, usá la recepción parcial por producto." />
        </div>}
        {rows.length > 0 && <DispatchReceiveForm shipmentId={s.id} rows={rows.map((row) => {
          const purchase = s.purchases.find((p) => p.purchaseId === row.purchaseId);
          return { parcelId: row.parcelId, revision: row.revision, purchaseId: row.purchaseId, purchaseLabel: `${purchase?.reference ?? row.purchaseId} · ${row.purchaseId}`, title: productById.get(row.productId)?.title ?? row.productId,
            destination: DESTINATION[row.destination] ?? row.destination, quantity: row.quantity, accepted: row.accepted, damaged: row.damaged, missing: row.missing };
        })} />}

        {!arrived && hasItems && <details key={nextStatus} className="mt-4 rounded-lg bg-emerald/10 p-3">
          <summary className="cursor-pointer font-semibold">{leaving ? "Registrar salida a Argentina" : "Registrar llegada a Argentina"}</summary>
          <div className="mt-3">
            <AdminForm endpoint={EP} compact fixed={{ action: "status", shipmentId: s.id, status: nextStatus }}
              fields={[
                { name: "occurredAt", label: leaving ? "Fecha de salida" : "Fecha de llegada", type: "date", required: true },
                { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
              ]}
              submit="Guardar fecha" ok="Envío actualizado." testId="form-envio-estado" />
          </div>
        </details>}
        <details className={detailBox} open={!hasItems ? true : undefined}>
          <summary className="cursor-pointer font-semibold">Compras y productos</summary>
          <ul className="mt-3 divide-y divide-ink/10 text-sm" aria-label="Artículos del envío">
            {s.items.map((it) => (
              <li key={it.lineId} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-testid="envio-item">
                <span>{it.quantity} × {it.title} <Link href={`/admin/pedidos/${it.inquiryId}`} className="font-mono text-xs underline">{it.inquiryId}</Link></span>
                {prep && <AdminButton endpoint={EP} body={{ action: "remove_item", shipmentId: s.id, lineId: it.lineId }} label="Quitar" ok="Quitado." />}
              </li>
            ))}
            {s.purchases.map((p) => <li key={p.purchaseId} className="py-1.5">
              <Link href={`/admin/compras/${p.purchaseId}`} className="font-semibold underline">{p.supplier}{p.reference && ` · ${p.reference}`}</Link> · {dateInput.format(p.date)} · {p.quantity} u. · {p.purchaseId}
              <ul className="mt-1 space-y-1">
                {(rowsByPurchase.get(p.purchaseId) ?? []).map((row) => {
                  const title = productById.get(row.productId)?.title ?? row.productId;
                  const pending = row.quantity - row.accepted - row.missing - row.damaged;
                  const reviewed = row.accepted + row.missing + row.damaged;
                  return <li key={row.allocationId} className="rounded-md bg-paper-2 px-3 py-1.5" data-testid="envio-renglon">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span><b>{row.quantity} × {title}</b> <span className="text-xs text-ink/70">· {DESTINATION[row.destination] ?? row.destination}</span></span>
                      <span className="text-xs tabular-nums">{prep ? "Asignadas, el despacho todavía no salió" : arrived ? `${row.accepted} buenas · ${row.damaged} dañadas · ${row.missing} faltantes · ${pending} pendientes` : `${pending} en tránsito${reviewed ? ` · ${reviewed} revisadas` : ""}`}</span>
                    </div>
                    {prep && <div className="mt-1 flex flex-wrap items-end gap-3">
                      <AdminForm endpoint="/api/admin/compras" compact fixed={{ action: "parcel", shipmentId: s.id, allocationId: row.allocationId }} fields={[
                        { name: "quantity", label: `Corregir cantidad de ${title} en este despacho`, type: "int", required: true, defaultValue: String(row.quantity), help: "Mientras el despacho no salga podés bajar o subir la cantidad; lo que quites vuelve a quedar pendiente en su compra." },
                      ]} submit="Guardar cantidad" ok="Cantidad corregida." />
                      <AdminButton endpoint="/api/admin/compras" body={{ action: "parcel", shipmentId: s.id, allocationId: row.allocationId, quantity: 0 }}
                        label={`Quitar ${title}`} confirmText={`¿Quitar ${row.quantity} unidades de este despacho? Quedarán pendientes en su compra.`} />
                    </div>}
                    {!prep && <p className="mt-0.5 text-xs text-ink/65">{reviewed ? "Las cantidades ya revisadas no se editan desde acá: corregí con una nueva revisión en la compra." : "El despacho ya salió: la asignación queda fija; registrá lo que llegue."}</p>}
                  </li>;
                })}
              </ul>
            </li>)}
            {s.items.length === 0 && !s.importedUnits && <li className="py-1.5 text-ink/75">Sin artículos todavía.</li>}
          </ul>
          {prep && purchases.length > 0 && <DispatchLinesBuilder shipmentId={s.id} purchases={purchases} />}
          {prep && lines.length > 0 && (
            <div className="mt-3 border-t border-ink/10 pt-3">
              <h3 className="text-sm font-semibold">Sumar un producto de un pedido</h3>
              <AdminForm endpoint={EP} compact idempotent={false} fixed={{ action: "item", shipmentId: s.id }} fields={[
                { name: "lineId", label: "Artículo", type: "select", required: true, options: lines.map((l) => ({ value: String(l.lineId), label: `${l.title} · ${l.inquiryId} · sin enviar: ${l.notShipped}` })) },
                { name: "quantity", label: "Cantidad en este envío", type: "int", required: true },
              ]} submit="Sumar al envío" ok="Artículo sumado." />
            </div>
          )}
        </details>
        <details className={detailBox}>
          <summary className="cursor-pointer font-semibold">Envío, impuestos y reparto del despacho</summary>
          <div className="mt-3 space-y-3">
            {splits.get(s.id) && splits.get(s.id)!.units > 0 && <SplitTable split={splits.get(s.id)!} />}
            {rows.length > 0 && <><dl className="grid gap-3 text-sm sm:grid-cols-3">
              {[
                ["Compras y comisiones", formatARS(Math.round(totals.purchase))],
                ["Envío", s.freightUsdMinor !== null ? `${formatUSD(s.freightUsdMinor)} · ${formatARS(freight)}` : s.freightMinor !== null || freight > 0 ? formatARS(freight) : "Pendiente"],
                ["Aduana", s.customsMinor !== null || customs > 0 ? formatARS(customs) : "Pendiente"],
                [costsPending ? "Costo conocido" : "Costo total", formatARS(totalCost)],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
            </dl>
            </>}
            <div className="border-t border-ink/10 pt-3">
              <AdminForm key={`${s.freightUsdMinor}/${s.freightRate10k}/${s.customsMinor}`} endpoint={EP} fixed={{ action: "costs", shipmentId: s.id, keepLegacyFreight: s.freightUsdMinor === null && s.freightMinor !== null }} fields={[
                { name: "freightUsdMinor", label: "Costo de envío (USD)", type: "usd", defaultValue: amount(s.freightUsdMinor), help: s.freightUsdMinor === null && s.freightMinor !== null ? `Envío anterior guardado en pesos: ${formatARS(s.freightMinor)}.` : undefined },
                { name: "freightRateText", label: "Cotización del envío (ARS por USD)", defaultValue: s.freightRate10k === null ? "" : String(s.freightRate10k / 10_000), help: "Si la dejás vacía se usa la cotización vigente de la tienda." },
                { name: "customsMinor", label: "Total de impuestos y aduana (ARS)", type: "pesos", defaultValue: amount(s.customsMinor), help: "Dejalo vacío mientras no tengas el importe: figura Pendiente. Se reparte entre todas las unidades del despacho." },
              ]} submit="Guardar costos del despacho" />
            </div>

          <div className="border-t border-ink/10 pt-3">
            <AdminForm key={s.customsPaidAt ?? "sin-pago"} endpoint={EP} fixed={{ action: "customs_payment", shipmentId: s.id }} fields={[
                { name: "customsPaidAt", label: "Fecha de pago de impuestos de aduana", type: "date", defaultValue: s.customsPaidAt ? dateInput.format(s.customsPaidAt) : "", help: "Dejá la fecha vacía para quitarla. Cargá el importe en los costos del despacho." },
            ]} submit="Guardar fecha de pago" ok="Fecha de pago guardada." />
          </div>
          </div>
        </details>
        <details className={detailBox}>
          <summary className="cursor-pointer font-semibold">Seguimiento y opciones avanzadas</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-ink/75">{s.id}{s.supplier && <> · Proveedor {s.supplier}</>}</p>
            <ul className="space-y-1 text-sm">
              {SHIPMENT_STATUSES.map((status) => {
                const date = dateOf(s, status);
                return date && <li key={status}>{SHIPMENT_LABEL[status]} · {when(date)}</li>;
              })}
            </ul>
            {s.importedUnits > 0 && <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold">Disponible para comprar {s.availableAt ? `desde el ${dateInput.format(s.availableAt)}` : "al confirmar la recepción"}</summary>
              <AdminForm key={s.availableAt ?? "sin-fecha"} endpoint={EP} fixed={{ action: "availability", shipmentId: s.id }} fields={[
                { name: "availableAt", label: "Disponible para comprar desde", type: "date", defaultValue: s.availableAt ? dateInput.format(s.availableAt) : "", help: "Se habilitan las unidades para reventa revisadas en buen estado. Sin fecha, se habilitan al confirmar la recepción." },
              ]} submit="Guardar disponibilidad" />
            </details>}
            <div className="border-t border-ink/10 pt-3">
              {(s.carrier || s.trackingNumber) && <p className="my-2 break-words">{s.carrier} {s.trackingNumber}</p>}
              <AdminForm endpoint={EP} fixed={{ action: "metadata", shipmentId: s.id }} fields={[
                { name: "carrier", label: "Transportista", defaultValue: s.carrier ?? "", maxLength: 80 },
                { name: "trackingNumber", label: "Número de seguimiento", defaultValue: s.trackingNumber ?? "", maxLength: 100 },
                { name: "internalNote", label: "Nota interna", type: "textarea", defaultValue: s.internalNote ?? "", maxLength: 500 },
              ]} submit="Guardar datos del envío" />
            </div>

            {hasItems && intermediateOptions.length > 0 && <div className="border-t border-ink/10 pt-3">
              <AdminForm endpoint={EP} fixed={{ action: "status", shipmentId: s.id }} fields={[
                { name: "status", label: "Etapa en China", type: "select", required: true, options: intermediateOptions },
                { name: "occurredAt", label: "Fecha real", type: "date", required: true },
                { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
              ]} submit="Guardar etapa" ok="Envío actualizado." />
            </div>}
          </div>
        </details>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-[1000px] px-4 py-8 sm:px-8 sm:py-10">
      <p className="eyebrow text-emerald">Panel del dueño</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Compras e importaciones</h1>
      <ComprasNav current="despachos" />

      <section className={card} aria-label="Crear un despacho" id="crear-despacho-compras">
        <h2 className="text-lg font-semibold">Armar un despacho</h2>
        {purchases.length > 0 ? <DispatchLinesBuilder key={selectedPurchase ?? ""} purchases={purchases} initialPurchaseId={selectedPurchase} /> : <p className="text-sm text-ink/75">No hay compras con unidades pendientes de despachar.</p>}
      </section>
      <details className="mt-3 text-sm" id="envios-clientes" open={showCustomerDispatches || undefined}>
        <summary className="cursor-pointer font-semibold">Despachos de pedidos de clientes</summary>
      <WholesaleDispatchForm orders={[...Map.groupBy(lines.filter((line) => line.kind === "mayorista"), (line) => line.inquiryId)]
        .map(([id, items]) => ({ id, name: items[0].name, quantity: items.reduce((sum, line) => sum + line.notShipped, 0) }))} />
        <AdminForm endpoint={EP} fixed={{ action: "create" }} fields={[
          { name: "label", label: "Nombre del envío", required: true, placeholder: "Ej.: Lote noviembre" },
          { name: "supplier", label: "Proveedor (opcional)", optional: true },
          { name: "carrier", label: "Transportista", optional: true },
          { name: "trackingNumber", label: "Número de seguimiento", optional: true },
          { name: "internalNote", label: "Nota interna (opcional)", optional: true },
        ]} submit="Crear envío" ok="Envío creado." testId="form-envio-nuevo" />
      </details>

      <section className="mt-6" aria-labelledby="despachos-activos">
        <h2 id="despachos-activos" className="text-lg font-semibold">Despachos activos</h2>
        {active.length ? active.map(shipmentCard) : <p className="mt-2 text-sm text-ink/75">No hay despachos activos.</p>}
      </section>
      {history.length > 0 && <details className={card}>
        <summary className="cursor-pointer font-semibold">Historial de despachos ({history.length})</summary>
        {history.map(shipmentCard)}
      </details>}
    </div>
  );
}

/** Reparto del envío y de los impuestos entre las unidades que viajan: por producto y por destino (pedidos, stock propio, ventas), con la verificación de la suma. */
function SplitTable({ split }: { split: ShipmentSplit }) {
  const { byProduct, byOwner } = summarizeSplit(split);
  const cell = (minor: number | null) => minor === null ? "Pendiente" : formatARS(minor);
  const table = (title: string, rows: Array<{ label: string; units: number; freight: number | null; customs: number | null; href?: string | null }>, testId: string) => <div>
    <h4 className="font-semibold">{title}</h4>
    <table className="mt-1 w-full text-sm" data-testid={testId}>
      <thead><tr className="text-left text-xs text-ink/70"><th className="py-1">{title.startsWith("Por producto") ? "Producto" : "Destino"}</th><th className="text-right">Unidades</th><th className="text-right">Envío</th><th className="text-right">Impuestos</th></tr></thead>
      <tbody className="divide-y divide-ink/10">{rows.map((r) => <tr key={r.label}>
        <td className="py-1">{r.href ? <Link href={r.href} className="underline">{r.label}</Link> : r.label}</td>
        <td className="text-right tabular-nums">{r.units} <span className="text-xs text-ink/60">({r.units}/{split.units})</span></td>
        <td className="text-right tabular-nums">{cell(r.freight)}</td><td className="text-right tabular-nums">{cell(r.customs)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
  return <div className="space-y-3" data-testid="reparto-despacho">
    <p className="text-xs text-ink/75">Cada gasto se reparte entre las {split.units} unidades que viajan en este despacho (stock propio y unidades de pedidos). Cada pedido toma la parte de sus unidades.</p>
    {table("Por destino", byOwner, "reparto-por-destino")}
    {table("Por producto", byProduct, "reparto-por-producto")}
    <p className="text-xs" data-testid="reparto-verificacion">
      Verificación: envío {split.freightMinor === null ? "pendiente" : `${formatARS(split.freightCheck ?? 0)} repartidos de ${formatARS(split.freightMinor)} cargados ${split.freightCheck === split.freightMinor ? "✓" : "✗"}`}
      {" · "}impuestos {split.customsMinor === null ? "pendientes" : `${formatARS(split.customsCheck ?? 0)} repartidos de ${formatARS(split.customsMinor)} cargados ${split.customsCheck === split.customsMinor ? "✓" : "✗"}`}
      {split.freightUsdMinor !== null && ` · envío original ${formatUSD(split.freightUsdMinor)}`}
    </p>
  </div>;
}
