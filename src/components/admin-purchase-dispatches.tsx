import { isSamurai } from "@/features/costos/samurai";
import { DispatchBasisEditor } from "./dispatch-basis-editor";
import { groupedUnits } from "@/features/costos/dispatch-basis";
import { loadSizes, sizeInfo, type SizeMap } from "@/features/costos/product-size";
import { ProductSizeInput } from "@/components/product-size-input";
import { DispatchTracking } from "@/components/admin-dispatch-tracking";
import { hiddenDispatches } from "@/features/importaciones/dispatch-visibility";
import { DispatchMethod } from "./dispatch-method";
import { weightRates } from "@/features/importaciones/weight-rates";
import Link from "next/link";
import { AdminButton, AdminForm } from "@/components/admin-form";
import { DispatchLinesBuilder } from "@/components/dispatch-lines-builder";
import { DispatchCard, DispatchOption, dispatchBox as card, NewDispatch } from "@/components/dispatch-card";
import { legCostText, ShipmentCostForm, toStockField } from "@/components/shipment-cost-form";
import { DispatchQuantity } from "@/components/dispatch-quantity";
import { DispatchFixForm } from "@/components/dispatch-fix-form";
import { dispatchExtras } from "@/features/importaciones/ingreso-stock";
import { catalog } from "@/content/catalog";
import { DispatchReceiveForm } from "@/components/dispatch-receive-form";
import { WholesaleDispatchForm } from "@/components/wholesale-dispatch-form";
import { productTitles } from "@/features/importaciones/internal-articles";
import { dispatchablePurchases } from "@/features/importaciones/dispatch-lines";
import { getDb } from "@/db/client";
import { when } from "@/features/consultas/ui";
import { expenseShares, itemBaseCostMinor, listPurchases } from "@/features/costos/service";
import { formatUSD } from "@/features/fx/convert";
import { formatARS } from "@/lib/format";
import { listShipments, shippableLines, shipmentPurchaseContents } from "@/features/pedidos/envios";
import { shipmentSplits, summarizeSplit, type ShipmentSplit } from "@/features/importaciones/order-assignments";
import { SHIPMENT_LABEL, SHIPMENT_STATUSES, shipmentRank, type ShipmentStatus } from "@/features/pedidos/etapas";

const dateOf = (s: Awaited<ReturnType<typeof listShipments>>[number], st: ShipmentStatus) => ({ preparando: s.createdAt, enviado_proveedor: s.sentAt, recibido_origen: s.originReceivedAt, en_transito: s.transitAt, recibido_argentina: s.arrivedAt })[st];
const dateInput = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
const STEPS = ["Preparado", "En viaje", "Llegó", "Recibido"];
const DESTINATION: Record<string, string> = { reventa: "Stock libre", encargo: "Encargo de cliente", vendido: "Apartada o vendida a cliente", personal: "Uso personal" };

/** Envíos internacionales agrupados: llevan artículos de varios encargos o pedidos mayoristas. Avanzarlos refleja el viaje SOLO en los artículos (y cantidades) que viajaron en cada uno. */
export async function argentinaDispatches({ selectedPurchase, showCustomerDispatches, creating = false }: { selectedPurchase?: string; showCustomerDispatches: boolean; creating?: boolean }) {
  const db = getDb();
  const [shipments, lines, purchases, records, contents, splits, titles] = await Promise.all([
    listShipments(db).then((all) => all.filter((x) => x.leg !== "miami")), shippableLines(db), dispatchablePurchases(db), listPurchases(db), shipmentPurchaseContents(db), shipmentSplits(db), productTitles(db),
  ]);
  const sizes = await loadSizes(db);
  const extras = await dispatchExtras(db, shipments.filter((s) => s.status === "recibido_argentina").map((s) => s.id));
  const storeProducts = catalog.products.filter((p) => !p.retired).map((p) => ({ id: p.id, title: p.title }));
  const weights = await weightRates(db, shipments.map((s) => s.id));
  const costsByItem = new Map(records.flatMap((purchase) => {
    const base = purchase.items.map((item) => itemBaseCostMinor(purchase, item.unitPriceOriginalMinor, item.quantity));
    const expenses = purchase.expenses.map((expense) => expenseShares(purchase.items, base, expense, sizes));
    return purchase.items.map((item, index) => [item.id, {
      item, subtotal: base[index], expenses: purchase.expenses.map((expense, i) => ({ ...expense, share: expenses[i][index] })),
    }] as const);
  }));
  const EP = "/api/admin/envios";
  const rowsByShipment = Map.groupBy(contents, (row) => row.shipmentId);
  const pendingReception = (id: string) => (rowsByShipment.get(id) ?? []).some((row) => row.accepted + row.missing + row.damaged < row.quantity);
  const history = shipments.filter((s) => s.status === "recibido_argentina" && !pendingReception(s.id));
  const historyIds = new Set(history.map((s) => s.id));
  const current = shipments.filter((s) => !historyIds.has(s.id));
  const hiddenIds = await hiddenDispatches(db, current.map((s) => s.id));
  // Primero lo que pide una acción: llegó y falta revisar, después lo que viaja y al final lo que se está preparando.
  const active = current.filter((s) => !hiddenIds.has(s.id)).sort((a, b) => shipmentRank(b.status) - shipmentRank(a.status));
  const hidden = current.filter((s) => hiddenIds.has(s.id));

  function shipmentCard(s: (typeof shipments)[number]) {
    const weight = weights.get(s.id);
    const prep = s.status === "preparando";
    const hasItems = s.items.length > 0 || s.importedUnits > 0;
    const rows = rowsByShipment.get(s.id) ?? [];
    const rowsByPurchase = Map.groupBy(rows, (row) => row.purchaseId);
    const totals = { purchase: 0, freight: 0, customs: 0 };
    const samuraiIds = new Set(s.purchases.filter((p) => isSamurai(p.supplier)).map((p) => p.purchaseId));
    /** Todo de Samurai: no hay impuestos aparte para cargar. */
    const onlySamurai = rows.length > 0 && s.items.length === 0 && rows.every((row) => samuraiIds.has(row.purchaseId));
    const customsMissing = s.customsMinor === null && !onlySamurai;
    for (const row of rows) {
      const detail = costsByItem.get(row.itemId);
      if (!detail) continue;
      const prorate = (minor: number) => minor * row.quantity / detail.item.quantity;
      totals.purchase += prorate(detail.subtotal);
      for (const expense of detail.expenses) {
        if (samuraiIds.has(row.purchaseId)) totals.purchase += prorate(expense.share); // la factura llega hasta EE. UU.: no es el envío a Argentina
        else if (expense.kind === "envio") totals.freight += prorate(expense.share);
        else if (expense.kind === "impuestos") totals.customs += prorate(expense.share);
        else totals.purchase += prorate(expense.share);
      }
    }
    const freight = s.freightMinor ?? Math.round(totals.freight);
    const customs = s.customsMinor ?? Math.round(totals.customs);
    const totalCost = Math.round(totals.purchase) + freight + customs;
    const costsPending = (s.freightMinor === null && (freight === 0 || samuraiIds.size > 0)) || (customsMissing && customs === 0);
    const intermediateOptions = (["enviado_proveedor", "recibido_origen"] as const)
      .filter((x) => shipmentRank(x) > shipmentRank(s.status)).map((x) => ({ value: x, label: SHIPMENT_LABEL[x] }));
    const arrived = s.status === "recibido_argentina";
    const travelling = s.status === "en_transito";
    const toReview = pendingReception(s.id);
    const units = s.importedUnits + s.items.reduce((qty, item) => qty + item.quantity, 0);
    const received = historyIds.has(s.id);
    const pendingCount = rows.reduce((n, row) => n + row.quantity - row.accepted - row.damaged - row.missing, 0);
    const receiveRow = (row: (typeof rows)[number]) => {
      const purchase = s.purchases.find((p) => p.purchaseId === row.purchaseId);
      return { parcelId: row.parcelId, productId: row.productId, revision: row.revision, purchaseId: row.purchaseId, purchaseLabel: `${purchase?.reference ?? row.purchaseId} · ${row.purchaseId}`, title: titles.get(row.productId) ?? row.productId,
        destination: DESTINATION[row.destination] ?? row.destination, quantity: row.quantity, accepted: row.accepted, damaged: row.damaged, missing: row.missing };
    };
    const reviewed = arrived ? rows.filter((row) => row.quantity > 0 && row.accepted + row.damaged + row.missing === row.quantity).map(receiveRow) : [];
    const fix = reviewed.length > 0 && <DispatchFixForm shipmentId={s.id} rows={reviewed} products={storeProducts}
      extras={[...(extras.get(s.id) ?? [])].filter(([, quantity]) => quantity > 0).map(([productId, quantity]) => ({ productId, quantity, title: titles.get(productId) ?? catalog.products.find((p) => p.id === productId)?.title ?? productId }))} />;
    const moveForm = (status: "en_transito" | "recibido_argentina") => <AdminForm key={status} endpoint={EP} compact fixed={{ action: "status", shipmentId: s.id, status }}
      fields={[
        { name: "occurredAt", label: status === "en_transito" ? "Fecha de salida" : "Fecha de llegada", type: "date", required: true },
        { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
      ]}
      submit="Guardar" ok="Despacho actualizado." testId="form-envio-estado" />;
    const receive = toReview && <>
      <AdminButton primary endpoint={EP} body={{ action: "receive_group", shipmentId: s.id }} label="Llegó todo bien" ok="Recepción guardada."
        confirmText="¿Llegaron en buen estado todas las unidades pendientes de este despacho? Si hubo faltantes o daños, usá «Llegó una parte, o hay faltantes o daños»." />
      <DispatchReceiveForm shipmentId={s.id} rows={rows.map(receiveRow)} />
    </>;
    // Un solo próximo paso según la etapa. Recibir sin haber cargado la salida sigue siendo posible desde «Fechas y seguimiento».
    const action = !hasItems ? <p className="text-sm text-ink/75">Sumale productos desde «Ver detalle».</p>
      : arrived ? (receive || fix ? <>{receive}{fix}</> : undefined)
      : travelling ? (toReview ? <>{receive}<DispatchOption label="Llegó, lo reviso después">{moveForm("recibido_argentina")}</DispatchOption></> : <DispatchOption primary label="Registrar llegada a Argentina">{moveForm("recibido_argentina")}</DispatchOption>)
      : <DispatchOption key={s.status} primary label="Registrar salida a Argentina">{moveForm("en_transito")}</DispatchOption>;
    return (
      <DispatchCard key={s.id} id={s.id} testId="envio" title={s.label} status={received ? "Recibido" : arrived && toReview ? "Llegó · falta revisar" : SHIPMENT_LABEL[s.status as ShipmentStatus] ?? s.status}
        summary={<>{units} unidades{s.purchases.length > 0 && <> · {s.purchases.length} {s.purchases.length === 1 ? "compra" : "compras"}</>}{weight && <> · {weight.grams / 1000} kg, todo incluido</>}</>}
        steps={STEPS} done={received ? 4 : arrived ? 2 : travelling ? 1 : 0} costPending={hasItems && (s.freightMinor === null || customsMissing)}
        tracking={{ carrier: s.carrier, number: s.trackingNumber, live: !arrived }} action={action} tabs={[
          { id: "contenido", label: "Productos", badge: String(units), content: <div>
          <ul className="divide-y divide-ink/10 text-sm" aria-label="Artículos del envío">
            {s.items.map((it) => (
              <li key={it.lineId} className="flex flex-wrap items-center justify-between gap-2 py-1.5" data-testid="envio-item">
                <span>{it.quantity} × {it.title} <Link href={`/admin/pedidos/${it.inquiryId}`} className="font-mono text-xs underline">{it.inquiryId}</Link></span>
                {prep && <AdminButton endpoint={EP} body={{ action: "remove_item", shipmentId: s.id, lineId: it.lineId }} label="Quitar" ok="Quitado." />}
              </li>
            ))}
            {s.purchases.map((p) => <li key={p.purchaseId} className="py-2">
              <p className="text-xs text-ink/75"><Link href={`/admin/compras/${p.purchaseId}`} className="font-semibold text-emerald underline">Compra #{p.number} · {p.supplier}{p.reference && ` · ${p.reference}`}</Link> · {p.quantity} u.</p>
              <ul className="divide-y divide-ink/10">
                {(rowsByPurchase.get(p.purchaseId) ?? []).map((row) => {
                  const title = titles.get(row.productId) ?? row.productId;
                  const pending = row.quantity - row.accepted - row.missing - row.damaged;
                  return <li key={row.allocationId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5" data-testid="envio-renglon">
                    <span className="min-w-0 flex-1"><span className="block font-semibold leading-snug">{!prep && `${row.quantity} × `}{title}</span><span className="text-xs text-ink/70">{DESTINATION[row.destination] ?? row.destination}</span></span>
                    {prep ? <DispatchQuantity key={row.quantity} endpoint="/api/admin/compras" body={{ action: "parcel", shipmentId: s.id, allocationId: row.allocationId }} title={title} quantity={row.quantity} />
                      : <span className="text-xs tabular-nums">{[[row.accepted, "recibidas"], [row.damaged, "dañadas"], [row.missing, "faltantes"], [pending, arrived ? "por revisar" : "en camino"]].filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(" · ")}</span>}
                  </li>;
                })}
              </ul>
            </li>)}
            {s.items.length === 0 && !s.importedUnits && <li className="py-1.5 text-ink/75">Sin artículos todavía.</li>}
          </ul>
          {prep && purchases.length > 0 && <DispatchLinesBuilder shipmentId={s.id} purchases={purchases} />}
          {prep && lines.length > 0 && (
            <div className="mt-3 border-t border-ink/10 pt-3">
              <DispatchOption label="Sumar un producto de un pedido">
              <AdminForm endpoint={EP} compact idempotent={false} fixed={{ action: "item", shipmentId: s.id }} fields={[
                { name: "lineId", label: "Artículo", type: "select", required: true, options: lines.map((l) => ({ value: String(l.lineId), label: `${l.title} · ${l.inquiryId} · sin enviar: ${l.notShipped}` })) },
                { name: "quantity", label: "Cantidad en este envío", type: "int", required: true },
              ]} submit="Sumar al envío" ok="Artículo sumado." />
              </DispatchOption>
            </div>
          )}
          </div> },
          { id: "costos", label: "Costos", badge: s.freightMinor === null || customsMissing ? "Pendiente" : undefined, content: <div>
          <div className="space-y-4">
            {rows.length > 0 && <><dl className="grid gap-3 text-sm sm:grid-cols-3">
              {[
                [samuraiIds.size ? "Compras (Samurai: hasta EE. UU.)" : "Compras y comisiones", formatARS(Math.round(totals.purchase))],
                ["Envío", s.freightMinor !== null ? legCostText(s.freightCurrency ?? (s.freightUsdMinor !== null ? "USD" : null), s.freightOriginalMinor ?? s.freightUsdMinor, s.freightMinor) : freight > 0 && !samuraiIds.size ? formatARS(freight) : "Pendiente"],
                ["Impuestos y aduana", s.customsMinor !== null ? legCostText(s.customsCurrency, s.customsOriginalMinor, s.customsMinor) : customs > 0 ? formatARS(customs) : onlySamurai ? "Incluidos en Samurai" : "Pendiente"],
                [costsPending ? "Costo conocido" : "Costo total", formatARS(totalCost)],
              ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
            </dl>
            </>}
          <DispatchMethod id={s.id} weight={weight} rate={s.freightUsdMinor !== null ? s.freightRate10k : null}>
            <div className="border-t border-ink/10 pt-3">
              <ShipmentCostForm shipment={s} leg="argentina" pending={pendingCount} />
            </div>

          <div className="border-t border-ink/10 pt-3">
            <AdminForm key={s.customsPaidAt ?? "sin-pago"} endpoint={EP} fixed={{ action: "customs_payment", shipmentId: s.id }} fields={[
                { name: "customsPaidAt", label: "Fecha de pago de impuestos de aduana", type: "date", defaultValue: s.customsPaidAt ? dateInput.format(s.customsPaidAt) : "", help: "Dejá la fecha vacía para quitarla. Cargá el importe en los costos del despacho." },
                ...(s.customsMinor ? toStockField(pendingCount) : []),
            ]} submit="Guardar fecha de pago" ok="Fecha de pago guardada." />
          </div>
          </DispatchMethod>
          {splits.get(s.id) && splits.get(s.id)!.units > 0 && <DispatchOption label="Ver cómo se reparte entre las unidades"><SplitTable split={splits.get(s.id)!} titles={titles} sizes={sizes} /></DispatchOption>}
          </div>
          </div> },
          { id: "seguimiento", label: "Fechas y seguimiento", content: <div>
          <div className="space-y-4">
            <ul className="space-y-1 text-sm">
              {SHIPMENT_STATUSES.map((status) => {
                const date = dateOf(s, status);
                return date && <li key={status}>{SHIPMENT_LABEL[status]} · {when(date)}</li>;
              })}
            </ul>
            <DispatchTracking weight={weight} shipment={s} hidden={received ? undefined : hiddenIds.has(s.id)} />
            {!arrived && !travelling && toReview && <DispatchOption label="Ya llegó y no cargué la salida">{receive}</DispatchOption>}
            {s.importedUnits > 0 && <details className="text-sm">
              <summary className="cursor-pointer font-semibold">Disponible para comprar {s.availableAt ? `desde el ${dateInput.format(s.availableAt)}` : "al confirmar la recepción"}</summary>
              <AdminForm key={s.availableAt ?? "sin-fecha"} endpoint={EP} fixed={{ action: "availability", shipmentId: s.id }} fields={[
                { name: "availableAt", label: "Disponible para comprar desde", type: "date", defaultValue: s.availableAt ? dateInput.format(s.availableAt) : "", help: "Se habilitan las unidades para reventa revisadas en buen estado. Sin fecha, se habilitan al confirmar la recepción." },
              ]} submit="Guardar disponibilidad" />
            </details>}


            {hasItems && !travelling && intermediateOptions.length > 0 && <DispatchOption label="Registrar una etapa en origen">
              <AdminForm endpoint={EP} fixed={{ action: "status", shipmentId: s.id }} fields={[
                { name: "status", label: "Etapa en origen", type: "select", required: true, options: intermediateOptions },
                { name: "occurredAt", label: "Fecha real", type: "date", required: true },
                { name: "publicNote", label: "Nota para el cliente (opcional)", optional: true },
              ]} submit="Guardar etapa" ok="Envío actualizado." />
            </DispatchOption>}
            <p className="text-xs text-ink/70">Código interno {s.id}{s.supplier && <> · Proveedor {s.supplier}</>}</p>
          </div>
          </div> },
        ]} />
    );
  }

  return { travelling: current.filter((s) => s.status === "en_transito").length, toReview: current.filter((s) => s.status === "recibido_argentina").length, node: (
    <>
      <NewDispatch label="Nuevo despacho a Argentina" open={Boolean(selectedPurchase) || showCustomerDispatches || creating}>
        {purchases.length > 0 ? <DispatchLinesBuilder key={selectedPurchase ?? ""} purchases={purchases} initialPurchaseId={selectedPurchase} /> : <p className="text-sm text-ink/75">No hay compras con unidades pendientes de despachar.</p>}
      <details className="mt-5 border-t border-ink/10 pt-3 text-sm" id="envios-clientes" open={showCustomerDispatches || undefined}>
        <summary className="cursor-pointer font-semibold">Otra forma: agrupar pedidos de clientes</summary>
      <WholesaleDispatchForm orders={[...Map.groupBy(lines.filter((line) => line.kind === "mayorista"), (line) => line.inquiryId)]
        .map(([id, items]) => ({ id, name: items[0].name, quantity: items.reduce((sum, line) => sum + line.notShipped, 0) }))} />
        <DispatchOption label="Crear un envío vacío"><AdminForm endpoint={EP} fixed={{ action: "create" }} fields={[
          { name: "label", label: "Nombre del envío", required: true, placeholder: "Ej.: Lote noviembre" },
          { name: "supplier", label: "Proveedor (opcional)", optional: true },
          { name: "carrier", label: "Transportista", optional: true },
          { name: "trackingNumber", label: "Número de seguimiento", optional: true },
          { name: "internalNote", label: "Nota interna (opcional)", optional: true },
        ]} submit="Crear envío" ok="Envío creado." testId="form-envio-nuevo" /></DispatchOption>
      </details>
      </NewDispatch>

      <section className="mt-4" aria-labelledby="despachos-activos">
        <h3 id="despachos-activos" className="font-semibold">En curso{active.length > 0 && ` (${active.length})`}</h3>
        {active.length ? active.map(shipmentCard) : <p className="mt-2 text-sm text-ink/75">No hay despachos en curso.</p>}
      </section>
      {hidden.length > 0 && <details className={card}>
        <summary className="cursor-pointer font-semibold">Ocultos ({hidden.length})</summary>
        <p className="mt-2 text-sm">Siguen activos y conservan el seguimiento de cada pedido.</p>
        {hidden.map(shipmentCard)}
      </details>}
      {history.length > 0 && <details className={card}>
        <summary className="cursor-pointer font-semibold">Ya recibidos ({history.length})</summary>
        {history.map(shipmentCard)}
      </details>}
    </>
  ) };
}

/** Reparto del envío y de los impuestos entre las unidades que viajan: por producto y por destino (pedidos, stock propio, ventas), con la verificación de la suma. */
export function SplitTable({ split, titles, sizes }: { split: ShipmentSplit; titles?: Map<string, string>; sizes?: SizeMap }) {
  const saved = new Map(split.basis?.items.map(i=>[i.productId,i]));
  const items = Array.from(groupedUnits(split.rows),([productId,units])=>({
    productId,units,dims:saved.get(productId)?.dims??null,declared:saved.get(productId)?.declared??null
  }));
  const volume = !split.invalidBasis && !!items[0]?.dims;
  const { byProduct, byOwner } = summarizeSplit(split, titles);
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
    <p className="text-xs text-ink/75">Envío por {volume?"volumen exterior":"tamaño estimado en cartas"} · Impuestos por {split.basis?.total&&!split.invalidBasis?"valor declarado":"costo de compra o unidades si falta costo"}.</p>
    {split.invalidBasis && <p role="alert">Cambió el contenido. Se usa el reparto anterior por estimación hasta que revises y guardes las medidas y la declaración.</p>}
    {!split.locked&&!volume&&split.suggestion&&<p className="rounded bg-gold/20 p-2 text-sm">{split.suggestion.items.filter(i=>!i.dims).length
      ? "Faltan medidas de "+split.suggestion.items.filter(i=>!i.dims).length+" productos. Traé las medidas de la biblioteca y completá las restantes para repartir por volumen."
      : "Ya hay medidas para todos los productos. Podés traerlas de la biblioteca y guardar este reparto."}</p>}
    {split.automatic&&<p className="text-xs">Estimado con la biblioteca. Verificá las medidas y los valores con la declaración antes de cerrar.</p>}
    <DispatchBasisEditor key={JSON.stringify([split.shipmentId,split.basisVersion,items])} id={split.shipmentId} suggestion={split.suggestion} automatic={split.automatic} initial={{items,total:split.basis?.total??null}} labels={items.map(i=>titles?.get(i.productId)??i.productId)} version={split.basisVersion??0} locked={!!split.locked} freight={split.freightMinor} usd={split.freightUsdMinor}/>
    {table("Por destino", byOwner, "reparto-por-destino")}
    {table("Por producto", byProduct, "reparto-por-producto")}
    {!volume && !split.locked && <DispatchOption label="Tamaño estimado en cartas" testId="tamanos">
      <p className="mb-2 text-xs text-ink/75">Se mide en cartas: una caja de 30 sobres de 5 cartas vale 150. Los «estimados» conviene corregirlos: poné a cuántas cartas equivale. Vale para todos los despachos abiertos.</p>
      <ul className="divide-y divide-ink/10">{[...new Set(split.rows.map((r) => r.productId))].map((id) => <li key={id} className="py-2">
        <ProductSizeInput productId={id} title={titles?.get(id) ?? id} {...sizeInfo(id, sizes)} /></li>)}</ul>
    </DispatchOption>}
    <p className="text-xs" data-testid="reparto-verificacion">
      Verificación: envío {split.freightMinor === null ? "pendiente" : `${formatARS(split.freightCheck ?? 0)} repartidos de ${formatARS(split.freightMinor)} cargados ${split.freightCheck === split.freightMinor ? "✓" : "✗"}`}
      {" · "}impuestos {split.customsMinor === null ? "pendientes" : `${formatARS(split.customsCheck ?? 0)} repartidos de ${formatARS(split.customsMinor)} cargados ${split.customsCheck === split.customsMinor ? "✓" : "✗"}`}
      {split.freightUsdMinor !== null && ` · envío original ${formatUSD(split.freightUsdMinor)}`}
    </p>
  </div>;
}
